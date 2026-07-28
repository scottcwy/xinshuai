// Tiptap editor for assignment/feedback rich text documents.
// Storage format is the restricted Tiptap JSON doc defined by
// src/modules/assignments/policy.ts (frozen spec §4): no images, no
// horizontal rules, no underline; link marks carry only an https href.
// Media never lives inside the document — it belongs to version attachments.

import { useEffect, useRef } from 'react';
import { Placeholder } from '@tiptap/extension-placeholder';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Redo,
  SquareCode,
  Strikethrough,
  Undo,
  Unlink,
} from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { markdownStyles } from '@/components/markdown-content';
import { Button } from '@/components/ui/button';

// Mirrors the server-side whitelist in src/modules/assignments/policy.ts.
const DOC_NODE_TYPES = new Set([
  'doc',
  'paragraph',
  'heading',
  'text',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
  'hardBreak',
]);
const DOC_MARK_TYPES = new Set(['bold', 'italic', 'strike', 'code', 'link']);
const HTTPS_LINK_PATTERN = /^https:\/\/\S+$/i;

type DocNode = {
  type: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: DocNode[];
  text?: string;
};

export function emptyAssignmentDoc(): DocNode {
  return { type: 'doc', content: [{ type: 'paragraph' }] };
}

function sanitizeAttrs(node: DocNode): Record<string, unknown> | undefined {
  const attrs = node.attrs ?? {};
  if (node.type === 'heading') {
    const level = attrs.level;
    if (
      Number.isInteger(level) &&
      (level as number) >= 1 &&
      (level as number) <= 6
    ) {
      return { level };
    }
    return { level: 2 };
  }
  if (node.type === 'codeBlock') {
    return typeof attrs.language === 'string' && attrs.language
      ? { language: attrs.language }
      : undefined;
  }
  if (node.type === 'orderedList') {
    return Number.isInteger(attrs.start) && (attrs.start as number) !== 1
      ? { start: attrs.start }
      : undefined;
  }
  return undefined;
}

function sanitizeMarks(node: DocNode, allowStrike: boolean) {
  if (!Array.isArray(node.marks)) return undefined;
  const marks: Array<{ type: string; attrs?: Record<string, unknown> }> = [];
  for (const mark of node.marks) {
    if (!mark || typeof mark.type !== 'string') continue;
    if (!DOC_MARK_TYPES.has(mark.type)) continue;
    if (mark.type === 'strike' && !allowStrike) continue;
    if (mark.type === 'link') {
      const href = mark.attrs?.href;
      if (typeof href !== 'string' || !HTTPS_LINK_PATTERN.test(href)) continue;
      marks.push({ type: 'link', attrs: { href } });
      continue;
    }
    marks.push({ type: mark.type });
  }
  return marks.length ? marks : undefined;
}

function sanitizeNode(input: unknown, allowStrike: boolean): DocNode | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const node = input as DocNode;
  if (typeof node.type !== 'string' || !DOC_NODE_TYPES.has(node.type)) {
    return null;
  }
  if (node.type === 'text') {
    if (typeof node.text !== 'string' || node.text.length === 0) return null;
    const marks = sanitizeMarks(node, allowStrike);
    return { type: 'text', text: node.text, ...(marks ? { marks } : {}) };
  }
  const attrs = sanitizeAttrs(node);
  const content = Array.isArray(node.content)
    ? node.content
        .map((child) => sanitizeNode(child, allowStrike))
        .filter((child): child is DocNode => child !== null)
    : undefined;
  return {
    type: node.type,
    ...(attrs ? { attrs } : {}),
    ...(content ? { content } : {}),
  };
}

/**
 * Strips editor output down to the server whitelist: extra attrs added by
 * Tiptap defaults (link target/rel/class, orderedList type, ...) never reach
 * the API. Fail-open on structure: unknown nodes/marks are dropped.
 */
export function sanitizeAssignmentDoc(
  input: unknown,
  options?: { allowStrike?: boolean }
): DocNode {
  const allowStrike = options?.allowStrike ?? true;
  const doc = sanitizeNode(input, allowStrike);
  if (!doc || doc.type !== 'doc') return emptyAssignmentDoc();
  if (!doc.content || doc.content.length === 0) return emptyAssignmentDoc();
  return doc;
}

export function assignmentDocHasText(input: unknown): boolean {
  const parts: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const typed = node as DocNode;
    if (typeof typed.text === 'string') parts.push(typed.text);
    if (Array.isArray(typed.content)) typed.content.forEach(walk);
  };
  walk(input);
  return parts.join('').trim().length > 0;
}

function ToolbarButton({
  onClick,
  active,
  disabled,
  label,
  children,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="icon"
      className="size-8"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {children}
    </Button>
  );
}

function Toolbar({
  editor,
  allowStrike,
  disabled,
}: {
  editor: Editor;
  allowStrike: boolean;
  disabled: boolean;
}) {
  const chain = () => editor.chain().focus();

  function setLink() {
    const previous = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt(
      '链接地址（仅支持 https://）',
      previous || 'https://'
    );
    if (url === null) return;
    if (url === '') {
      chain().extendMarkRange('link').unsetLink().run();
      return;
    }
    if (!HTTPS_LINK_PATTERN.test(url)) {
      toast.error('链接必须是 https:// 开头的地址');
      return;
    }
    chain().extendMarkRange('link').setLink({ href: url }).run();
  }

  return (
    <div className="border-border bg-muted/30 flex flex-wrap items-center gap-0.5 border-b p-1">
      <ToolbarButton
        label="加粗"
        active={editor.isActive('bold')}
        disabled={disabled}
        onClick={() => chain().toggleBold().run()}
      >
        <Bold className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label="斜体"
        active={editor.isActive('italic')}
        disabled={disabled}
        onClick={() => chain().toggleItalic().run()}
      >
        <Italic className="size-4" />
      </ToolbarButton>
      {allowStrike && (
        <ToolbarButton
          label="删除线"
          active={editor.isActive('strike')}
          disabled={disabled}
          onClick={() => chain().toggleStrike().run()}
        >
          <Strikethrough className="size-4" />
        </ToolbarButton>
      )}
      <ToolbarButton
        label="行内代码"
        active={editor.isActive('code')}
        disabled={disabled}
        onClick={() => chain().toggleCode().run()}
      >
        <Code className="size-4" />
      </ToolbarButton>
      <span className="bg-border mx-1 h-5 w-px" />
      <ToolbarButton
        label="二级标题"
        active={editor.isActive('heading', { level: 2 })}
        disabled={disabled}
        onClick={() => chain().toggleHeading({ level: 2 }).run()}
      >
        <Heading2 className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label="三级标题"
        active={editor.isActive('heading', { level: 3 })}
        disabled={disabled}
        onClick={() => chain().toggleHeading({ level: 3 }).run()}
      >
        <Heading3 className="size-4" />
      </ToolbarButton>
      <span className="bg-border mx-1 h-5 w-px" />
      <ToolbarButton
        label="无序列表"
        active={editor.isActive('bulletList')}
        disabled={disabled}
        onClick={() => chain().toggleBulletList().run()}
      >
        <List className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label="有序列表"
        active={editor.isActive('orderedList')}
        disabled={disabled}
        onClick={() => chain().toggleOrderedList().run()}
      >
        <ListOrdered className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label="引用"
        active={editor.isActive('blockquote')}
        disabled={disabled}
        onClick={() => chain().toggleBlockquote().run()}
      >
        <Quote className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label="代码块"
        active={editor.isActive('codeBlock')}
        disabled={disabled}
        onClick={() => chain().toggleCodeBlock().run()}
      >
        <SquareCode className="size-4" />
      </ToolbarButton>
      <span className="bg-border mx-1 h-5 w-px" />
      <ToolbarButton
        label="插入链接"
        active={editor.isActive('link')}
        disabled={disabled}
        onClick={setLink}
      >
        <LinkIcon className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label="移除链接"
        disabled={disabled || !editor.isActive('link')}
        onClick={() => chain().unsetLink().run()}
      >
        <Unlink className="size-4" />
      </ToolbarButton>
      <span className="bg-border mx-1 h-5 w-px" />
      <ToolbarButton
        label="撤销"
        disabled={disabled || !editor.can().undo()}
        onClick={() => chain().undo().run()}
      >
        <Undo className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label="重做"
        disabled={disabled || !editor.can().redo()}
        onClick={() => chain().redo().run()}
      >
        <Redo className="size-4" />
      </ToolbarButton>
    </div>
  );
}

export function AssignmentDocEditor({
  value,
  onChange,
  placeholder,
  disabled = false,
  allowStrike = true,
  className,
}: {
  /** Restricted Tiptap JSON doc in; null/undefined starts empty. */
  value: unknown;
  /** Sanitized doc out on every edit. */
  onChange: (doc: Record<string, unknown>) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Review feedback docs disallow strikethrough (spec §4). */
  allowStrike?: boolean;
  className?: string;
}) {
  // Tracks the doc this editor last emitted so external value updates (e.g.
  // dialog reopened with another assignment) reset content without clobbering
  // in-progress edits on every keystroke round-trip.
  const lastEmitted = useRef(JSON.stringify(value ?? emptyAssignmentDoc()));

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false },
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        horizontalRule: false,
        underline: false,
        ...(allowStrike ? {} : { strike: false }),
      }),
      Placeholder.configure({ placeholder: placeholder || '' }),
    ],
    content: (value as any) ?? emptyAssignmentDoc(),
    editable: !disabled,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn(
          markdownStyles,
          'min-h-[220px] max-w-none p-4 focus:outline-none'
        ),
      },
    },
    onUpdate: ({ editor }) => {
      const doc = sanitizeAssignmentDoc(editor.getJSON(), { allowStrike });
      lastEmitted.current = JSON.stringify(doc);
      onChange(doc as unknown as Record<string, unknown>);
    },
  });

  useEffect(() => {
    if (!editor) return;
    const incoming = JSON.stringify(value ?? emptyAssignmentDoc());
    if (incoming === lastEmitted.current) return;
    lastEmitted.current = incoming;
    editor.commands.setContent((value as any) ?? emptyAssignmentDoc());
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  if (!editor) {
    return (
      <div
        className={cn(
          'border-input min-h-[270px] rounded-md border bg-transparent',
          className
        )}
      />
    );
  }

  return (
    <div
      className={cn(
        'border-input focus-within:border-ring focus-within:ring-ring/50 overflow-hidden rounded-md border bg-transparent focus-within:ring-[3px]',
        className
      )}
    >
      <Toolbar editor={editor} allowStrike={allowStrike} disabled={disabled} />
      <div className="max-h-[40vh] overflow-y-auto">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
