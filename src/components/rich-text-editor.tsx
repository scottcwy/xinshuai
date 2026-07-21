// Tiptap-based rich text editor for database posts.
// Storage format stays markdown: value in → markdown-it → HTML for editing;
// edits out → turndown → markdown. The public rendering chain
// (MarkdownContent) is untouched.

import { useEffect, useRef } from 'react';
import { Image as TiptapImage } from '@tiptap/extension-image';
import { Placeholder } from '@tiptap/extension-placeholder';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Loader2,
  Minus,
  Quote,
  Redo,
  SquareCode,
  Strikethrough,
  Undo,
  Unlink,
} from 'lucide-react';
import MarkdownIt from 'markdown-it';
import { toast } from 'sonner';
import TurndownService from 'turndown';

import { cn } from '@/lib/utils';
import { markdownStyles } from '@/components/markdown-content';
import { Button } from '@/components/ui/button';

export interface RichTextEditorLabels {
  bold: string;
  italic: string;
  strikethrough: string;
  inlineCode: string;
  heading2: string;
  heading3: string;
  bulletList: string;
  orderedList: string;
  blockquote: string;
  codeBlock: string;
  link: string;
  removeLink: string;
  insertImage: string;
  horizontalRule: string;
  undo: string;
  redo: string;
  urlPrompt: string;
  uploadFailed: string;
}

const defaultLabels: RichTextEditorLabels = {
  bold: '加粗',
  italic: '斜体',
  strikethrough: '删除线',
  inlineCode: '行内代码',
  heading2: '二级标题',
  heading3: '三级标题',
  bulletList: '无序列表',
  orderedList: '有序列表',
  blockquote: '引用',
  codeBlock: '代码块',
  link: '插入链接',
  removeLink: '移除链接',
  insertImage: '插入图片',
  horizontalRule: '分隔线',
  undo: '撤销',
  redo: '重做',
  urlPrompt: '链接地址',
  uploadFailed: '上传失败',
};

function localizeUploadMessage(message: string, uploadFailed: string) {
  if (message === 'Unauthorized') return '登录状态已失效';
  if (
    message === 'No files provided' ||
    message === 'Upload failed' ||
    message === 'upload image failed'
  ) {
    return uploadFailed;
  }

  const notImage = message.match(/^File (.+) is not an image$/);
  if (notImage) return `"${notImage[1]}" 不是图片文件`;

  const tooLarge = message.match(
    /^Image too large \((.+)\)\. Configure storage or use a smaller image\.$/
  );
  if (tooLarge) {
    return `图片过大（${tooLarge[1]}）。请配置存储或使用更小的图片。`;
  }

  return message;
}

const md = new MarkdownIt({ html: false, linkify: true });

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  emDelimiter: '*',
});
turndown.addRule('strikethrough', {
  filter: ['del', 's'],
  replacement: (content) => `~~${content}~~`,
});
// keep empty paragraphs from collapsing list/paragraph spacing
turndown.keep(['figure']);

function mdToHtml(markdown: string): string {
  return markdown ? md.render(markdown) : '';
}

function htmlToMd(html: string): string {
  return turndown.turndown(html);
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
  uploading,
  onPickImage,
  labels,
}: {
  editor: Editor;
  uploading: boolean;
  onPickImage: () => void;
  labels: RichTextEditorLabels;
}) {
  const chain = () => editor.chain().focus();

  function setLink() {
    const previous = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt(labels.urlPrompt, previous || 'https://');
    if (url === null) return;
    if (url === '') {
      chain().extendMarkRange('link').unsetLink().run();
      return;
    }
    chain().extendMarkRange('link').setLink({ href: url }).run();
  }

  return (
    <div className="border-border bg-muted/30 flex flex-wrap items-center gap-0.5 border-b p-1">
      <ToolbarButton
        label={labels.bold}
        active={editor.isActive('bold')}
        onClick={() => chain().toggleBold().run()}
      >
        <Bold className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.italic}
        active={editor.isActive('italic')}
        onClick={() => chain().toggleItalic().run()}
      >
        <Italic className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.strikethrough}
        active={editor.isActive('strike')}
        onClick={() => chain().toggleStrike().run()}
      >
        <Strikethrough className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.inlineCode}
        active={editor.isActive('code')}
        onClick={() => chain().toggleCode().run()}
      >
        <Code className="size-4" />
      </ToolbarButton>
      <span className="bg-border mx-1 h-5 w-px" />
      <ToolbarButton
        label={labels.heading2}
        active={editor.isActive('heading', { level: 2 })}
        onClick={() => chain().toggleHeading({ level: 2 }).run()}
      >
        <Heading2 className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.heading3}
        active={editor.isActive('heading', { level: 3 })}
        onClick={() => chain().toggleHeading({ level: 3 }).run()}
      >
        <Heading3 className="size-4" />
      </ToolbarButton>
      <span className="bg-border mx-1 h-5 w-px" />
      <ToolbarButton
        label={labels.bulletList}
        active={editor.isActive('bulletList')}
        onClick={() => chain().toggleBulletList().run()}
      >
        <List className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.orderedList}
        active={editor.isActive('orderedList')}
        onClick={() => chain().toggleOrderedList().run()}
      >
        <ListOrdered className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.blockquote}
        active={editor.isActive('blockquote')}
        onClick={() => chain().toggleBlockquote().run()}
      >
        <Quote className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.codeBlock}
        active={editor.isActive('codeBlock')}
        onClick={() => chain().toggleCodeBlock().run()}
      >
        <SquareCode className="size-4" />
      </ToolbarButton>
      <span className="bg-border mx-1 h-5 w-px" />
      <ToolbarButton
        label={labels.link}
        active={editor.isActive('link')}
        onClick={setLink}
      >
        <LinkIcon className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.removeLink}
        disabled={!editor.isActive('link')}
        onClick={() => chain().unsetLink().run()}
      >
        <Unlink className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.insertImage}
        disabled={uploading}
        onClick={onPickImage}
      >
        {uploading ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <ImageIcon className="size-4" />
        )}
      </ToolbarButton>
      <ToolbarButton
        label={labels.horizontalRule}
        onClick={() => chain().setHorizontalRule().run()}
      >
        <Minus className="size-4" />
      </ToolbarButton>
      <span className="bg-border mx-1 h-5 w-px" />
      <ToolbarButton
        label={labels.undo}
        disabled={!editor.can().undo()}
        onClick={() => chain().undo().run()}
      >
        <Undo className="size-4" />
      </ToolbarButton>
      <ToolbarButton
        label={labels.redo}
        disabled={!editor.can().redo()}
        onClick={() => chain().redo().run()}
      >
        <Redo className="size-4" />
      </ToolbarButton>
    </div>
  );
}

export function RichTextEditor({
  value,
  onChange,
  placeholder,
  className,
  labels,
}: {
  /** markdown in */
  value: string;
  /** markdown out */
  onChange: (markdown: string) => void;
  placeholder?: string;
  className?: string;
  labels?: Partial<RichTextEditorLabels>;
}) {
  const resolvedLabels = { ...defaultLabels, ...labels };
  // Tracks the markdown this editor last emitted, so external value updates
  // (e.g. dialog reopened with another post) reset content without clobbering
  // in-progress edits on every keystroke round-trip.
  const lastEmitted = useRef(value);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadingRef = useRef(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false },
        heading: { levels: [1, 2, 3] },
      }),
      TiptapImage,
      Placeholder.configure({ placeholder: placeholder || '' }),
    ],
    content: mdToHtml(value),
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn(
          markdownStyles,
          'min-h-[280px] max-w-none p-4 focus:outline-none'
        ),
      },
    },
    onUpdate: ({ editor }) => {
      const markdown = editor.isEmpty ? '' : htmlToMd(editor.getHTML());
      lastEmitted.current = markdown;
      onChange(markdown);
    },
  });

  useEffect(() => {
    if (!editor || value === lastEmitted.current) return;
    lastEmitted.current = value;
    editor.commands.setContent(mdToHtml(value));
  }, [editor, value]);

  async function handleFiles(files: FileList | null) {
    if (!editor || !files?.length || uploadingRef.current) return;
    uploadingRef.current = true;
    try {
      const formData = new FormData();
      formData.append('files', files[0]);
      const res = await fetch('/api/storage/upload-image', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      const url = data?.data?.urls?.[0];
      if (data.code === 0 && url) {
        editor.chain().focus().setImage({ src: url }).run();
      } else {
        toast.error(
          localizeUploadMessage(
            data.message || resolvedLabels.uploadFailed,
            resolvedLabels.uploadFailed
          )
        );
      }
    } catch {
      toast.error(resolvedLabels.uploadFailed);
    } finally {
      uploadingRef.current = false;
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  if (!editor) {
    return (
      <div
        className={cn(
          'border-input min-h-[330px] rounded-md border bg-transparent',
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
      <Toolbar
        editor={editor}
        uploading={uploadingRef.current}
        onPickImage={() => fileInputRef.current?.click()}
        labels={resolvedLabels}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      <div className="max-h-[50vh] overflow-y-auto">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
