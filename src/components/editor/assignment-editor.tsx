import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { mergeAttributes, Node } from '@tiptap/core';
import { Placeholder } from '@tiptap/extension-placeholder';
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from '@tiptap/extension-table';
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type NodeViewProps,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  Download,
  File,
  FileImage,
  FileText,
  Heading,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  LoaderCircle,
  Quote,
  Redo,
  RotateCw,
  SquareCode,
  Strikethrough,
  Table as TableIcon,
  Undo,
  Unlink,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiPost } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { markdownStyles } from '@/components/markdown-content';
import { Button } from '@/components/ui/button';

import {
  useAssignmentMediaUpload,
  type UploadItem,
  type UploadScope,
} from './media-upload';

export type AssignmentEditorScene =
  | 'publisher'
  | 'learner-submission'
  | 'review-feedback';

export type AssignmentEditorMediaContext = {
  scope: UploadScope;
  assignmentId: string;
  getMediaUrl: (
    assetId: string,
    disposition?: 'inline' | 'download'
  ) => Promise<string>;
};

type EditorMediaContextValue = AssignmentEditorMediaContext | null;

export const EditorMediaContext = createContext<EditorMediaContextValue>(null);

export function buildDefaultMediaContext(
  scope: UploadScope,
  assignmentId: string
): AssignmentEditorMediaContext {
  return {
    scope,
    assignmentId,
    getMediaUrl: async (assetId, disposition = 'inline') => {
      const base =
        scope.scope === 'admin'
          ? `/api/admin/courses/${scope.courseId}/assignments/${assignmentId}/media/${assetId}/access`
          : `/api/me/assignments/${assignmentId}/media/${assetId}/access`;
      const result = await apiPost<{ url: string }>(base, { disposition });
      return result.url;
    },
  };
}

// ─── Asset nodes (frozen spec §6): only assetId + display attrs persist. ────

function AssetNodeView(props: NodeViewProps) {
  const { node, deleteNode, editor } = props;
  const type = node.type.name as 'assetImage' | 'assetVideo' | 'assetFile';
  const assetId = (node.attrs.assetId as string) || '';
  const label =
    node.attrs.label ||
    node.attrs.caption ||
    node.attrs.alt ||
    assetId.slice(0, 12);
  const Icon =
    type === 'assetImage'
      ? FileImage
      : type === 'assetVideo'
        ? Video
        : FileText;
  return (
    <NodeViewWrapper
      as="div"
      data-asset-type={type.replace('asset', '').toLowerCase()}
      contentEditable={false}
      className="border-border bg-muted/40 my-2 flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
    >
      <Icon className="text-muted-foreground size-4" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {editor.isEditable ? (
        <button
          type="button"
          aria-label="移除媒体"
          className="text-muted-foreground hover:text-destructive"
          onClick={() => deleteNode()}
        >
          <X className="size-4" />
        </button>
      ) : null}
    </NodeViewWrapper>
  );
}

function assetNodeSpec(type: 'assetImage' | 'assetVideo' | 'assetFile') {
  const attrs =
    type === 'assetImage'
      ? {
          assetId: { default: '' },
          alt: { default: '' },
          caption: { default: '' },
          align: { default: 'center' },
          width: { default: null },
        }
      : type === 'assetVideo'
        ? { assetId: { default: '' }, caption: { default: '' } }
        : {
            assetId: { default: '' },
            label: { default: '' },
            displayMode: { default: 'attachment' },
          };
  return Node.create({
    name: type,
    group: 'block',
    atom: true,
    addAttributes() {
      return attrs;
    },
    parseHTML() {
      return [
        {
          tag: `[data-asset-type="${type.replace('asset', '').toLowerCase()}"]`,
        },
      ];
    },
    renderHTML({ node, HTMLAttributes }) {
      return [
        'div',
        mergeAttributes(HTMLAttributes, {
          'data-asset-type': type.replace('asset', '').toLowerCase(),
        }),
      ];
    },
    addNodeView() {
      return ReactNodeViewRenderer(AssetNodeView);
    },
  });
}

function buildExtensions(input: { allowStrike: boolean; placeholder: string }) {
  const base = [
    StarterKit.configure({
      link: {
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
      },
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      horizontalRule: false,
      underline: false,
      ...(input.allowStrike ? {} : { strike: false }),
    }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    Placeholder.configure({ placeholder: input.placeholder }),
  ];
  return [
    ...base,
    assetNodeSpec('assetImage'),
    assetNodeSpec('assetVideo'),
    assetNodeSpec('assetFile'),
  ];
}

// ─── Toolbar ────────────────────────────────────────────────────────────────

function ToolbarButton(props: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className={cn(
        'text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-8 items-center justify-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-40',
        props.active && 'bg-primary/10 text-primary'
      )}
    >
      {props.children}
    </button>
  );
}

const hiddenInputStyle: CSSProperties = { display: 'none' };

export function AssignmentEditor({
  scene,
  value,
  onChange,
  placeholder = '请输入内容…',
  disabled = false,
  allowStrike = true,
  media,
  className,
  onBusyChange,
  onUploadError,
}: {
  scene: AssignmentEditorScene;
  value: unknown;
  onChange: (doc: Record<string, unknown>) => void;
  placeholder?: string;
  disabled?: boolean;
  allowStrike?: boolean;
  /** Enables media nodes + uploads (publisher and learner scenes). */
  media?: AssignmentEditorMediaContext;
  className?: string;
  onBusyChange?: (busy: boolean) => void;
  onUploadError?: (message: string) => void;
}) {
  const uploadsApi = useAssignmentMediaUpload(
    media?.scope ?? {
      scope: 'learner',
      assignmentId: media?.assignmentId || '',
    }
  );
  const lastEmitted = useRef(JSON.stringify(value ?? emptyDoc()));
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState('');

  const editor = useEditor({
    extensions: buildExtensions({ allowStrike, placeholder }),
    content: (value as any) ?? emptyDoc(),
    editable: !disabled,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn(
          markdownStyles,
          'min-h-[220px] max-w-none p-4 focus:outline-none'
        ),
      },
      // Frozen spec §5: paste/drop of local files enters the business upload
      // flow; remote URLs are never fetched or embedded.
      handlePaste: (view, event) => {
        const files = event.clipboardData?.files;
        if (files && files.length > 0) {
          event.preventDefault();
          handleFilesRef.current(Array.from(files));
          return true;
        }
        return false;
      },
      handleDrop: (view, event) => {
        const files = event.dataTransfer?.files;
        if (files && files.length > 0) {
          event.preventDefault();
          handleFilesRef.current(Array.from(files));
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      const doc = sanitizeEditorDoc(editor.getJSON(), { allowStrike });
      lastEmitted.current = JSON.stringify(doc);
      onChange(doc as unknown as Record<string, unknown>);
    },
  });

  useEffect(() => {
    if (!editor) return;
    const incoming = JSON.stringify(value ?? emptyDoc());
    if (incoming === lastEmitted.current) return;
    lastEmitted.current = incoming;
    editor.commands.setContent((value as any) ?? emptyDoc());
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    onBusyChange?.(uploadsApi.hasPendingUploads);
  }, [uploadsApi.hasPendingUploads, onBusyChange]);

  const reportError = useCallback(
    (message: string) => {
      setUploadError(message);
      onUploadError?.(message);
    },
    [onUploadError]
  );

  // Latest media handler kept in a ref so paste/drop editorProps never read
  // a stale closure.
  const handleFilesRef = useRef<(files: File[]) => void>(() => undefined);

  /**
   * Uploads local files (toolbar, paste or drop) and inserts the matching
   * asset node per file. Remote URLs are never fetched; paste of a URL falls
   * through to the normal text/link handling.
   */
  const uploadAndInsert = useCallback(
    async (files: File[]) => {
      if (!editor || !media || files.length === 0) return;
      setUploadError('');
      for (const file of files) {
        const kind = file.type.startsWith('video/')
          ? ('video' as const)
          : file.type.startsWith('image/')
            ? ('image' as const)
            : ('file' as const);
        try {
          const ready = await uploadsApi.addFiles([file]);
          if (ready.length === 0) continue;
          const assetId = ready[0];
          if (kind === 'image') {
            editor
              .chain()
              .focus()
              .insertContent({
                type: 'assetImage',
                attrs: {
                  assetId,
                  alt: '',
                  caption: '',
                  align: 'center',
                  width: null,
                },
              })
              .run();
          } else if (kind === 'video') {
            editor
              .chain()
              .focus()
              .insertContent({
                type: 'assetVideo',
                attrs: { assetId, caption: '' },
              })
              .run();
          } else {
            editor
              .chain()
              .focus()
              .insertContent({
                type: 'assetFile',
                attrs: { assetId, label: file.name, displayMode: 'attachment' },
              })
              .run();
          }
        } catch (error) {
          reportError((error as { message?: string }).message || '上传失败');
        }
      }
    },
    [editor, media, uploadsApi, reportError]
  );

  useEffect(() => {
    handleFilesRef.current = (files) => {
      void uploadAndInsert(files);
    };
  }, [uploadAndInsert]);

  const insertMedia = useCallback(
    (type: 'image' | 'video' | 'file', files: FileList | null) => {
      if (!files || files.length === 0) return;
      void uploadAndInsert(Array.from(files));
    },
    [uploadAndInsert]
  );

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

  const chain = editor.chain().focus();
  const tableCommands = [
    {
      label: '插入表格',
      icon: TableIcon,
      run: () =>
        chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      active: editor.isActive('table'),
    },
    { label: '上方加行', icon: null, run: () => chain.addRowBefore().run() },
    { label: '下方加行', icon: null, run: () => chain.addRowAfter().run() },
    { label: '删除行', icon: null, run: () => chain.deleteRow().run() },
    { label: '左加列', icon: null, run: () => chain.addColumnBefore().run() },
    { label: '右加列', icon: null, run: () => chain.addColumnAfter().run() },
    { label: '删除列', icon: null, run: () => chain.deleteColumn().run() },
    { label: '合并单元格', icon: null, run: () => chain.mergeCells().run() },
    { label: '拆分单元格', icon: null, run: () => chain.splitCell().run() },
    { label: '切换表头', icon: null, run: () => chain.toggleHeaderRow().run() },
    { label: '删除表格', icon: null, run: () => chain.deleteTable().run() },
  ];

  return (
    <div
      className={cn(
        'border-input focus-within:border-ring focus-within:ring-ring/50 overflow-hidden rounded-md border bg-transparent focus-within:ring-[3px]',
        className
      )}
    >
      <div className="border-border flex flex-wrap items-center gap-0.5 border-b px-1.5 py-1">
        <ToolbarButton
          label="粗体"
          active={editor.isActive('bold')}
          disabled={disabled}
          onClick={() => chain.toggleBold().run()}
        >
          <Bold className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          label="斜体"
          active={editor.isActive('italic')}
          disabled={disabled}
          onClick={() => chain.toggleItalic().run()}
        >
          <Italic className="size-4" />
        </ToolbarButton>
        {allowStrike ? (
          <ToolbarButton
            label="删除线"
            active={editor.isActive('strike')}
            disabled={disabled}
            onClick={() => chain.toggleStrike().run()}
          >
            <Strikethrough className="size-4" />
          </ToolbarButton>
        ) : null}
        <ToolbarButton
          label="行内代码"
          active={editor.isActive('code')}
          disabled={disabled}
          onClick={() => chain.toggleCode().run()}
        >
          <Code className="size-4" />
        </ToolbarButton>
        <span className="bg-border mx-1 h-5 w-px" />
        <select
          aria-label="标题级别"
          disabled={disabled}
          className="border-input bg-background text-muted-foreground h-8 rounded-md border px-1 text-xs"
          value={
            editor.isActive('heading')
              ? `h${editor.getAttributes('heading').level}`
              : 'p'
          }
          onChange={(event) => {
            const level = Number(event.target.value.slice(1));
            if (Number.isInteger(level) && level >= 1 && level <= 6) {
              editor
                .chain()
                .focus()
                .setHeading({ level: level as 1 | 2 | 3 | 4 | 5 | 6 })
                .run();
            } else {
              editor.chain().focus().setParagraph().run();
            }
          }}
        >
          <option value="p">正文</option>
          {[1, 2, 3, 4, 5, 6].map((level) => (
            <option key={level} value={`h${level}`}>
              {`标题 ${level}`}
            </option>
          ))}
        </select>
        <span className="bg-border mx-1 h-5 w-px" />
        <ToolbarButton
          label="无序列表"
          active={editor.isActive('bulletList')}
          disabled={disabled}
          onClick={() => chain.toggleBulletList().run()}
        >
          <List className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          label="有序列表"
          active={editor.isActive('orderedList')}
          disabled={disabled}
          onClick={() => chain.toggleOrderedList().run()}
        >
          <ListOrdered className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          label="引用"
          active={editor.isActive('blockquote')}
          disabled={disabled}
          onClick={() => chain.toggleBlockquote().run()}
        >
          <Quote className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          label="代码块"
          active={editor.isActive('codeBlock')}
          disabled={disabled}
          onClick={() => chain.toggleCodeBlock().run()}
        >
          <SquareCode className="size-4" />
        </ToolbarButton>
        <span className="bg-border mx-1 h-5 w-px" />
        <ToolbarButton
          label="表格"
          active={editor.isActive('table')}
          disabled={disabled}
          onClick={() =>
            chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          }
        >
          <TableIcon className="size-4" />
        </ToolbarButton>
        {editor.isActive('table') ? (
          <div className="flex items-center gap-0.5">
            <ToolbarButton
              label="上方加行"
              disabled={disabled}
              onClick={() => chain.addRowBefore().run()}
            >
              +行
            </ToolbarButton>
            <ToolbarButton
              label="下方加行"
              disabled={disabled}
              onClick={() => chain.addRowAfter().run()}
            >
              行+
            </ToolbarButton>
            <ToolbarButton
              label="删除行"
              disabled={disabled}
              onClick={() => chain.deleteRow().run()}
            >
              -行
            </ToolbarButton>
            <ToolbarButton
              label="左加列"
              disabled={disabled}
              onClick={() => chain.addColumnBefore().run()}
            >
              +列
            </ToolbarButton>
            <ToolbarButton
              label="右加列"
              disabled={disabled}
              onClick={() => chain.addColumnAfter().run()}
            >
              列+
            </ToolbarButton>
            <ToolbarButton
              label="删除列"
              disabled={disabled}
              onClick={() => chain.deleteColumn().run()}
            >
              -列
            </ToolbarButton>
            <ToolbarButton
              label="合并单元格"
              disabled={disabled}
              onClick={() => chain.mergeCells().run()}
            >
              合并
            </ToolbarButton>
            <ToolbarButton
              label="拆分单元格"
              disabled={disabled}
              onClick={() => chain.splitCell().run()}
            >
              拆分
            </ToolbarButton>
            <ToolbarButton
              label="切换表头"
              disabled={disabled}
              onClick={() => chain.toggleHeaderRow().run()}
            >
              表头
            </ToolbarButton>
            <ToolbarButton
              label="删除表格"
              disabled={disabled}
              onClick={() => chain.deleteTable().run()}
            >
              删表
            </ToolbarButton>
          </div>
        ) : null}
        <span className="bg-border mx-1 h-5 w-px" />
        <ToolbarButton
          label="插入链接"
          active={editor.isActive('link')}
          disabled={disabled}
          onClick={() => setLink(editor, chain)}
        >
          <LinkIcon className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          label="移除链接"
          disabled={disabled || !editor.isActive('link')}
          onClick={() => chain.unsetLink().run()}
        >
          <Unlink className="size-4" />
        </ToolbarButton>
        <span className="bg-border mx-1 h-5 w-px" />
        {media ? (
          <>
            <ToolbarButton
              label="上传图片"
              disabled={disabled}
              onClick={() => imageInput.current?.click()}
            >
              <FileImage className="size-4" />
            </ToolbarButton>
            <ToolbarButton
              label="上传视频"
              disabled={disabled}
              onClick={() => videoInput.current?.click()}
            >
              <Video className="size-4" />
            </ToolbarButton>
            <ToolbarButton
              label="上传附件"
              disabled={disabled}
              onClick={() => fileInput.current?.click()}
            >
              <File className="size-4" />
            </ToolbarButton>
          </>
        ) : null}
        <span className="bg-border mx-1 h-5 w-px" />
        <ToolbarButton
          label="撤销"
          disabled={disabled || !editor.can().undo()}
          onClick={() => chain.undo().run()}
        >
          <Undo className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          label="重做"
          disabled={disabled || !editor.can().redo()}
          onClick={() => chain.redo().run()}
        >
          <Redo className="size-4" />
        </ToolbarButton>
      </div>

      {uploadError ? (
        <div
          className="border-destructive/30 bg-destructive/5 text-destructive border-b px-3 py-1.5 text-xs"
          role="alert"
        >
          {uploadError}
        </div>
      ) : null}

      {uploadsApi.uploads.length > 0 ? (
        <div className="border-border space-y-1 border-b px-3 py-2">
          {uploadsApi.uploads.map((item) => (
            <UploadRow
              key={item.localId}
              item={item}
              onRemove={() => uploadsApi.removeUpload(item.localId)}
              onRetry={() => uploadsApi.retryUpload(item.localId)}
            />
          ))}
        </div>
      ) : null}

      <input
        ref={imageInput}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp"
        style={hiddenInputStyle}
        onChange={(event) => insertMedia('image', event.target.files)}
      />
      <input
        ref={videoInput}
        type="file"
        accept="video/mp4,video/webm"
        style={hiddenInputStyle}
        onChange={(event) => insertMedia('video', event.target.files)}
      />
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/csv"
        style={hiddenInputStyle}
        onChange={(event) => insertMedia('file', event.target.files)}
      />

      <div className="max-h-[45vh] overflow-y-auto">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

function UploadRow({
  item,
  onRemove,
  onRetry,
}: {
  item: UploadItem;
  onRemove: () => void;
  onRetry: () => void;
}) {
  return (
    <div className="flex items-center gap-2 text-xs">
      {item.status === 'uploading' ? (
        <LoaderCircle className="size-3 animate-spin" />
      ) : item.status === 'ready' ? (
        <FileText className="size-3 text-emerald-500" />
      ) : item.status === 'error' ? (
        <FileText className="text-destructive size-3" />
      ) : (
        <FileText className="text-muted-foreground size-3" />
      )}
      <span className="min-w-0 flex-1 truncate">{item.file.name}</span>
      {item.status === 'uploading' ? (
        <span className="text-muted-foreground w-10 text-right">
          {item.progress}%
        </span>
      ) : null}
      {item.status === 'ready' ? (
        <span className="text-emerald-600">就绪</span>
      ) : item.status === 'error' ? (
        <>
          <span className="text-destructive max-w-40 truncate">
            {item.message}
          </span>
          <button
            type="button"
            aria-label="重试"
            onClick={onRetry}
            className="text-muted-foreground hover:text-foreground"
          >
            <RotateCw className="size-3" />
          </button>
        </>
      ) : null}
      {item.status === 'uploading' ||
      item.status === 'error' ||
      item.status === 'ready' ? (
        <button
          type="button"
          aria-label="移除"
          onClick={onRemove}
          className="text-muted-foreground hover:text-destructive"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

function setLink(editor: any, chain: any) {
  const previous = editor.getAttributes('link').href as string | undefined;
  const href = window.prompt('链接地址（https）', previous || 'https://');
  if (href === null) return;
  if (!/^https:\/\/\S+$/i.test(href)) {
    toast.error('仅支持 https 链接');
    return;
  }
  if (href.trim() === '') {
    chain.unsetLink().run();
  } else {
    chain.extendMarkRange('link').setLink({ href: href.trim() }).run();
  }
}

export function emptyDoc() {
  return { type: 'doc', content: [{ type: 'paragraph' }] };
}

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
  'table',
  'tableRow',
  'tableHeader',
  'tableCell',
  'assetImage',
  'assetVideo',
  'assetFile',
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
  if (node.type === 'tableHeader' || node.type === 'tableCell') {
    const result: Record<string, unknown> = {};
    if (Number.isInteger(attrs.colspan) && (attrs.colspan as number) > 1)
      result.colspan = attrs.colspan;
    if (Number.isInteger(attrs.rowspan) && (attrs.rowspan as number) > 1)
      result.rowspan = attrs.rowspan;
    if (typeof attrs.align === 'string') result.align = attrs.align;
    return Object.keys(result).length ? result : undefined;
  }
  if (node.type === 'assetImage') {
    const result: Record<string, unknown> = {
      assetId: String(attrs.assetId || ''),
    };
    if (typeof attrs.alt === 'string' && attrs.alt.trim()) {
      result.alt = attrs.alt;
    }
    if (typeof attrs.caption === 'string' && attrs.caption.trim()) {
      result.caption = attrs.caption;
    }
    if (typeof attrs.align === 'string') result.align = attrs.align;
    if (Number.isInteger(attrs.width)) result.width = attrs.width;
    return result;
  }
  if (node.type === 'assetVideo') {
    const result: Record<string, unknown> = {
      assetId: String(attrs.assetId || ''),
    };
    if (typeof attrs.caption === 'string' && attrs.caption.trim()) {
      result.caption = attrs.caption;
    }
    return result;
  }
  if (node.type === 'assetFile') {
    const result: Record<string, unknown> = {
      assetId: String(attrs.assetId || ''),
    };
    if (typeof attrs.label === 'string' && attrs.label.trim()) {
      result.label = attrs.label;
    }
    if (attrs.displayMode === 'pdf' || attrs.displayMode === 'attachment') {
      result.displayMode = attrs.displayMode;
    }
    return result;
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
  if (typeof node.type !== 'string' || !DOC_NODE_TYPES.has(node.type))
    return null;
  if (node.type === 'text') {
    if (typeof node.text !== 'string' || node.text.length === 0) return null;
    const marks = sanitizeMarks(node, allowStrike);
    return { type: 'text', text: node.text, ...(marks ? { marks } : {}) };
  }
  if (
    node.type === 'hardBreak' ||
    node.type === 'assetImage' ||
    node.type === 'assetVideo' ||
    node.type === 'assetFile'
  ) {
    const attrs = sanitizeAttrs(node);
    return { type: node.type, ...(attrs ? { attrs } : {}) };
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

export function sanitizeEditorDoc(
  input: unknown,
  options?: { allowStrike?: boolean }
): DocNode {
  const allowStrike = options?.allowStrike ?? true;
  const doc = sanitizeNode(input, allowStrike);
  if (!doc || doc.type !== 'doc') return emptyDoc();
  if (!doc.content || doc.content.length === 0) return emptyDoc();
  return doc;
}

export function editorDocHasText(input: unknown): boolean {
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
