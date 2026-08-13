import {
  createContext,
  useCallback,
  useContext,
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
  NodeSelection,
  Selection,
  type SelectionBookmark,
} from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import {
  EditorContent,
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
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
  Images,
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

import { ApiError, apiPost } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { markdownStyles } from '@/components/markdown-content';
import { Button } from '@/components/ui/button';

import {
  ASSIGNMENT_MEDIA_MAX_COUNT,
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
  getPreviewUrl?: (assetId: string) => string | undefined;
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
  const normalizedAssignmentId = assignmentId.trim();
  if (
    !normalizedAssignmentId ||
    (scope.scope === 'admin' && !scope.courseId.trim())
  ) {
    throw new Error('媒体上下文需要有效的作业 ID');
  }
  return {
    scope: {
      ...scope,
      assignmentId: normalizedAssignmentId,
    },
    assignmentId: normalizedAssignmentId,
    getMediaUrl: async (assetId, disposition = 'inline') => {
      const base =
        scope.scope === 'admin'
          ? `/api/admin/courses/${scope.courseId}/assignments/${normalizedAssignmentId}/media/${assetId}/access`
          : `/api/me/assignments/${normalizedAssignmentId}/media/${assetId}/access`;
      const result = await apiPost<{ url: string }>(base, { disposition });
      return result.url;
    },
  };
}

// ─── Asset nodes (frozen spec §6): only assetId + display attrs persist. ────

type AssetNodeType = 'assetImage' | 'assetVideo' | 'assetFile';

function assetKind(type: AssetNodeType) {
  return type.replace('asset', '').toLowerCase();
}

function persistedAttr<T>(defaultValue: T) {
  return { default: defaultValue, rendered: false };
}

function readDataAttr(element: Element, name: string) {
  const value = element.getAttribute(name);
  return value === null ? undefined : value;
}

function parseAssetAttrs(type: AssetNodeType, element: Element) {
  const assetId = readDataAttr(element, 'data-asset-id')?.trim();
  if (!assetId) return false;

  if (type === 'assetImage') {
    const attrs: Record<string, unknown> = { assetId };
    const alt = readDataAttr(element, 'data-asset-alt');
    const caption = readDataAttr(element, 'data-asset-caption');
    const align = readDataAttr(element, 'data-asset-align');
    const width = readDataAttr(element, 'data-asset-width');
    if (alt) attrs.alt = alt;
    if (caption) attrs.caption = caption;
    if (align === 'left' || align === 'center' || align === 'right') {
      attrs.align = align;
    }
    if (width !== undefined && width !== null && width !== '') {
      const parsedWidth = Number(width);
      if (!Number.isInteger(parsedWidth) || parsedWidth < 1) return false;
      attrs.width = parsedWidth;
    }
    return attrs;
  }

  if (type === 'assetVideo') {
    const attrs: Record<string, unknown> = { assetId };
    const caption = readDataAttr(element, 'data-asset-caption');
    if (caption) attrs.caption = caption;
    return attrs;
  }

  const attrs: Record<string, unknown> = { assetId };
  const label = readDataAttr(element, 'data-asset-label');
  const displayMode = readDataAttr(element, 'data-asset-display-mode');
  if (label) attrs.label = label;
  if (displayMode === 'pdf' || displayMode === 'attachment') {
    attrs.displayMode = displayMode;
  }
  return attrs;
}

function assetHTMLAttributes(
  type: AssetNodeType,
  node: { attrs: Record<string, unknown> }
) {
  const attrs = node.attrs;
  const result: Record<string, string> = {
    'data-asset-type': assetKind(type),
    'data-asset-id': String(attrs.assetId || ''),
  };
  if (type === 'assetImage') {
    if (typeof attrs.alt === 'string' && attrs.alt) {
      result['data-asset-alt'] = attrs.alt;
    }
    if (typeof attrs.caption === 'string' && attrs.caption) {
      result['data-asset-caption'] = attrs.caption;
    }
    if (
      attrs.align === 'left' ||
      attrs.align === 'center' ||
      attrs.align === 'right'
    ) {
      result['data-asset-align'] = attrs.align;
    }
    if (Number.isInteger(attrs.width) && (attrs.width as number) > 0) {
      result['data-asset-width'] = String(attrs.width);
    }
  } else if (type === 'assetVideo') {
    if (typeof attrs.caption === 'string' && attrs.caption) {
      result['data-asset-caption'] = attrs.caption;
    }
  } else {
    if (typeof attrs.label === 'string' && attrs.label) {
      result['data-asset-label'] = attrs.label;
    }
    if (attrs.displayMode === 'pdf' || attrs.displayMode === 'attachment') {
      result['data-asset-display-mode'] = attrs.displayMode;
    }
  }
  return result;
}

function AssetNodeView(props: NodeViewProps) {
  const { node, editor, getPos } = props;
  const media = useContext(EditorMediaContext);
  const type = node.type.name as AssetNodeType;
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
  const localPreviewUrl = media?.getPreviewUrl?.(assetId);
  const [preview, setPreview] = useState<{
    status: 'loading' | 'ready' | 'error' | 'unavailable';
    url?: string;
  }>({ status: media && assetId ? 'loading' : 'unavailable' });

  useEffect(() => {
    let active = true;
    if (!media || !assetId) {
      setPreview({ status: 'unavailable' });
      return () => {
        active = false;
      };
    }
    if (localPreviewUrl) {
      setPreview({ status: 'ready', url: localPreviewUrl });
      return () => {
        active = false;
      };
    }
    setPreview({ status: 'loading' });
    media
      .getMediaUrl(assetId, 'inline')
      .then((url) => {
        if (active) setPreview({ status: 'ready', url });
      })
      .catch(() => {
        if (active) setPreview({ status: 'error' });
      });
    return () => {
      active = false;
    };
  }, [assetId, localPreviewUrl, media]);

  const previewUrl = preview.status === 'ready' ? preview.url : undefined;
  const [downloadHint, setDownloadHint] = useState('');
  const downloadVideo = useCallback(() => {
    if (!media || !assetId) return;
    setDownloadHint('');
    media
      .getMediaUrl(assetId, 'download')
      .then((url) => window.open(url, '_blank', 'noopener,noreferrer'))
      .catch(() => setDownloadHint('视频暂不可下载，请先保存作业'));
  }, [media, assetId]);
  return (
    <NodeViewWrapper
      as="div"
      contentEditable={false}
      data-asset-type={assetKind(type)}
      data-asset-id={assetId}
      className={cn(
        'border-border bg-muted/40 my-2 flex items-center gap-2 rounded-md border px-3 py-2 text-sm',
        type !== 'assetFile' && 'block p-2'
      )}
    >
      {type === 'assetImage' && previewUrl ? (
        <img
          src={previewUrl}
          alt={String(node.attrs.alt || node.attrs.caption || '图片')}
          data-asset-preview="image"
          className="max-h-[360px] max-w-full rounded object-contain"
        />
      ) : type === 'assetVideo' && previewUrl ? (
        <>
          <button
            type="button"
            aria-label="下载视频"
            title="下载视频"
            className="block w-full cursor-pointer overflow-hidden rounded bg-black"
            onClick={() => downloadVideo()}
          >
            <video
              src={previewUrl}
              muted
              playsInline
              preload="metadata"
              data-asset-preview="video"
              className="max-h-[360px] w-full object-contain"
              onLoadedMetadata={(event) => {
                event.currentTarget.currentTime = 0;
              }}
            />
          </button>
          {downloadHint ? (
            <span className="text-destructive mt-1 block text-xs">
              {downloadHint}
            </span>
          ) : null}
        </>
      ) : type === 'assetFile' ? (
        <>
          <Icon className="text-muted-foreground size-4" />
          <span className="min-w-0 flex-1 truncate">{label}</span>
        </>
      ) : (
        <>
          <Icon className="text-muted-foreground size-4" />
          <span className="min-w-0 flex-1 truncate">
            {preview.status === 'loading' ? '媒体加载中…' : '媒体预览不可用'}
          </span>
        </>
      )}
      {editor.isEditable ? (
        <button
          type="button"
          aria-label="从正文移除"
          title="仅从正文移除，不影响已保存的历史版本"
          className="text-muted-foreground hover:text-destructive"
          onClick={() => removeAssetNodeFromDoc(editor, getPos())}
        >
          <X className="size-4" />
        </button>
      ) : null}
    </NodeViewWrapper>
  );
}

function assetNodeSpec(type: AssetNodeType) {
  const attrs =
    type === 'assetImage'
      ? {
          assetId: persistedAttr(''),
          alt: persistedAttr(''),
          caption: persistedAttr(''),
          align: persistedAttr('center'),
          width: persistedAttr<number | null>(null),
        }
      : type === 'assetVideo'
        ? { assetId: persistedAttr(''), caption: persistedAttr('') }
        : {
            assetId: persistedAttr(''),
            label: persistedAttr(''),
            displayMode: persistedAttr('attachment'),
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
          tag: `div[data-asset-type="${assetKind(type)}"]`,
          getAttrs: (element) => parseAssetAttrs(type, element),
        },
        {
          tag: `figure[data-asset-type="${assetKind(type)}"]`,
          getAttrs: (element) => parseAssetAttrs(type, element),
        },
      ];
    },
    renderHTML({ node, HTMLAttributes }) {
      return [
        'div',
        mergeAttributes(HTMLAttributes, assetHTMLAttributes(type, node)),
      ];
    },
    addNodeView() {
      return ReactNodeViewRenderer(AssetNodeView);
    },
  });
}

function chunkItems<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

function imageBlockContent(assetId: string) {
  return {
    type: 'assetImage',
    attrs: { assetId, alt: '', caption: '', align: 'center', width: null },
  };
}

/** 把当前选区内的 2–4 张图片合并为一个并排行（未命中则不动文档）。 */
function wrapSelectedImagesInRow(editor: any): boolean {
  const { from, to } = editor.state.selection;
  if (from === to) return false;
  const images: Array<{ pos: number; node: any }> = [];
  let hasOtherContent = false;
  // 只允许“纯图片”选区：除 assetImage 与空段落外存在任何其它节点（视频/附件/
  // 表格/列表/带文本段落等）都拒绝并排，避免整段替换静默删除内容。
  editor.state.doc.nodesBetween(from, to, (node: any, pos: number) => {
    if (node.type.name === 'assetImage') {
      images.push({ pos, node });
      return false;
    }
    if (node.type.name === 'doc') return true;
    if (node.type.name === 'paragraph' && node.childCount === 0) return false;
    hasOtherContent = true;
    return false;
  });
  if (images.length < 2 || images.length > 4 || hasOtherContent) return false;
  images.sort((a, b) => a.pos - b.pos);
  const row = editor.schema.nodes.assetImageRow.create(
    { align: 'center' },
    images.map((item) => item.node)
  );
  editor.chain().focus().insertContentAt({ from, to }, row).run();
  return true;
}

/**
 * 把指定位置的图片行拆回独立块级图片。用 NodeView 的 getPos 定位，不依赖选区
 * （点击行内按钮时选区可能不在行内）。
 */
function unwrapAssetImageRowAt(editor: any, pos: number | undefined): void {
  if (typeof pos !== 'number' || !Number.isFinite(pos)) return;
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'assetImageRow') return;
  editor
    .chain()
    .focus()
    .command(({ tr }: { tr: any }) => {
      tr.replaceWith(pos, pos + node.nodeSize, node.content);
      return true;
    })
    .run();
}

function AssetImageRowView(props: NodeViewProps) {
  const { editor, getPos } = props;
  return (
    <NodeViewWrapper
      as="div"
      data-asset-row="image"
      className="asset-image-row border-border bg-muted/20 relative my-2 rounded-md border p-1"
    >
      <NodeViewContent className="asset-image-row__content" />
      {editor.isEditable ? (
        <button
          type="button"
          aria-label="取消并排"
          title="拆分为独立图片"
          className="text-muted-foreground hover:text-destructive absolute top-2 right-2"
          onClick={() => unwrapAssetImageRowAt(editor, getPos())}
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </NodeViewWrapper>
  );
}

function assetRowSpec() {
  return Node.create({
    name: 'assetImageRow',
    group: 'block',
    content: 'assetImage{1,4}',
    addAttributes() {
      return { align: persistedAttr('center') };
    },
    parseHTML() {
      return [
        {
          tag: 'div[data-asset-row="image"]',
          getAttrs: (element) => {
            const align = element.getAttribute('data-row-align');
            return align === 'left' || align === 'right' ? { align } : {};
          },
        },
      ];
    },
    renderHTML({ node, HTMLAttributes }) {
      return [
        'div',
        mergeAttributes(HTMLAttributes, {
          'data-asset-row': 'image',
          'data-row-align': node.attrs.align,
        }),
      ];
    },
    addNodeView() {
      return ReactNodeViewRenderer(AssetImageRowView);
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
    assetNodeSpec('assetImage'),
    assetNodeSpec('assetVideo'),
    assetNodeSpec('assetFile'),
    assetRowSpec(),
    Placeholder.configure({ placeholder: input.placeholder }),
  ];
  return base;
}

type ClipboardNode = {
  type?: { name?: string };
  attrs?: Record<string, unknown>;
  content?: { forEach: (callback: (node: ClipboardNode) => void) => void };
};

type ClipboardSlice = {
  content?: { forEach: (callback: (node: ClipboardNode) => void) => void };
};

function clipboardContains(
  slice: ClipboardSlice | null | undefined,
  predicate: (node: ClipboardNode) => boolean
) {
  let found = false;
  const visit = (node: ClipboardNode) => {
    if (found) return;
    if (predicate(node)) {
      found = true;
      return;
    }
    node.content?.forEach(visit);
  };
  slice?.content?.forEach(visit);
  return found;
}

function clipboardStructureError(
  data: DataTransfer | null,
  slice: ClipboardSlice | null | undefined
) {
  const html = data?.getData('text/html') || '';
  const hasTable = /<table(?:\s|>)/i.test(html);
  const hasAsset = /data-asset-type\s*=/i.test(html);
  if (!hasTable && !hasAsset) return null;

  if (
    hasAsset &&
    !clipboardContains(
      slice,
      (node) =>
        (node.type?.name === 'assetImage' ||
          node.type?.name === 'assetVideo' ||
          node.type?.name === 'assetFile') &&
        typeof node.attrs?.assetId === 'string' &&
        node.attrs.assetId.trim().length > 0
    )
  ) {
    return '无法粘贴媒体节点：当前编辑器不支持该剪贴板协议，媒体引用未保留。';
  }
  if (
    hasTable &&
    !clipboardContains(slice, (node) => node.type?.name === 'table')
  ) {
    return '无法粘贴表格：当前编辑器不支持该剪贴板协议，表格结构未保留。';
  }
  return null;
}

function tableCellInsertionPosition(selection: Selection | CellSelection) {
  const resolved =
    selection instanceof CellSelection
      ? selection.$anchorCell
      : selection.$from;
  for (let depth = resolved.depth; depth > 0; depth -= 1) {
    const cellNode = resolved.node(depth);
    if (
      cellNode.type.name === 'tableCell' ||
      cellNode.type.name === 'tableHeader'
    ) {
      const cellStart = resolved.start(depth);
      const targetPosition =
        selection instanceof CellSelection ? null : resolved.pos;
      let insertionPosition = cellStart + cellNode.content.size;
      if (targetPosition !== null) {
        cellNode.forEach((child, offset) => {
          if (insertionPosition !== cellStart + cellNode.content.size) return;
          const childStart = cellStart + offset;
          const childEnd = childStart + child.nodeSize;
          if (targetPosition <= childStart) {
            insertionPosition = childStart;
          } else if (targetPosition < childEnd) {
            insertionPosition =
              targetPosition - childStart <= child.nodeSize / 2
                ? childStart
                : childEnd;
          }
        });
      }
      return insertionPosition;
    }
  }
  return null;
}

const MEDIA_NODE_NAMES = new Set([
  'assetImage',
  'assetVideo',
  'assetFile',
  'assetImageRow',
]);

/**
 * R1：媒体插入不得静默替换既有媒体节点。
 * 若保存的选区落在媒体节点上，返回该节点之后的插入位置（追加语义）；
 * 否则返回 null，走既有光标/表格插入逻辑。
 */
function mediaAppendPosition(
  editor: any,
  bookmark: SelectionBookmark | null
): number | null {
  if (!bookmark) return null;
  try {
    const resolved = bookmark.resolve(editor.state.doc) as Selection;
    if (resolved instanceof NodeSelection && resolved.node) {
      if (MEDIA_NODE_NAMES.has(resolved.node.type.name)) {
        return resolved.to;
      }
    }
  } catch {
    // 插入位置恢复失败时交给既有错误提示路径处理。
  }
  return null;
}

/** R1：媒体插入完成后把光标移到新节点之后，避免下一次上传替换它。 */
function deselectMediaNode(editor: any): void {
  const { selection } = editor.state;
  if (selection instanceof NodeSelection) {
    editor.commands.setTextSelection(selection.to);
  }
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
      onMouseDown={(event) => event.preventDefault()}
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
  onEnsureMedia,
  className,
  onBusyChange,
  onMediaSummaryChange,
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
  /** Creates a real assignment draft before the first create-mode upload. */
  onEnsureMedia?: () => Promise<AssignmentEditorMediaContext | undefined>;
  className?: string;
  onBusyChange?: (busy: boolean) => void;
  /** R2-a：向提交区上报上传项摘要（进行中/失败数量）。 */
  onMediaSummaryChange?: (summary: { pending: number; failed: number }) => void;
  onUploadError?: (message: string) => void;
}) {
  const [ensuredMedia, setEnsuredMedia] =
    useState<AssignmentEditorMediaContext>();
  const [isEnsuringMedia, setIsEnsuringMedia] = useState(false);
  const activeMedia = media ?? ensuredMedia;
  const uploadsApi = useAssignmentMediaUpload(activeMedia?.scope ?? null);
  const lastEmitted = useRef(JSON.stringify(value ?? emptyDoc()));
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState('');
  const contentErrorRef = useRef(false);
  const handleFilesRef = useRef<(files: File[]) => void>(() => undefined);
  const uploadSelectionRef = useRef<SelectionBookmark | null>(null);
  const previewUrlsRef = useRef(new Map<string, string>());
  const [previewRevision, setPreviewRevision] = useState(0);

  useEffect(() => {
    if (media) setEnsuredMedia(media);
  }, [media]);

  useEffect(
    () => () => {
      for (const url of previewUrlsRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      previewUrlsRef.current.clear();
    },
    []
  );

  const registerPreview = useCallback((assetId: string, file: File) => {
    const previous = previewUrlsRef.current.get(assetId);
    if (previous) URL.revokeObjectURL(previous);
    previewUrlsRef.current.set(assetId, URL.createObjectURL(file));
    setPreviewRevision((current) => current + 1);
  }, []);

  const nodeViewMedia = useMemo<EditorMediaContextValue>(() => {
    if (!activeMedia) return null;
    return {
      ...activeMedia,
      getPreviewUrl: (assetId) => previewUrlsRef.current.get(assetId),
    };
  }, [activeMedia, previewRevision]);

  const reportError = useCallback(
    (message: string) => {
      setUploadError(message);
      onUploadError?.(message);
    },
    [onUploadError]
  );

  const unsupportedInitialNode = findUnsupportedNodeType(value);

  const editor = useEditor({
    extensions: buildExtensions({ allowStrike, placeholder }),
    content: unsupportedInitialNode
      ? emptyDoc()
      : ((value as any) ?? emptyDoc()),
    editable: !disabled,
    immediatelyRender: false,
    enableContentCheck: true,
    onContentError: ({ error }) => {
      contentErrorRef.current = true;
      reportError(formatEditorContentError(error));
    },
    editorProps: {
      attributes: {
        class: cn(
          markdownStyles,
          'min-h-[220px] max-w-none p-4 focus:outline-none'
        ),
      },
      // Frozen spec §5: paste/drop of local files enters the business upload
      // flow; remote URLs are never fetched or embedded.
      handlePaste: (view, event, slice) => {
        const files = event.clipboardData?.files;
        if (files && files.length > 0) {
          event.preventDefault();
          uploadSelectionRef.current = view.state.selection.getBookmark();
          handleFilesRef.current(Array.from(files));
          return true;
        }
        const structureError = clipboardStructureError(
          event.clipboardData,
          slice
        );
        if (structureError) {
          event.preventDefault();
          reportError(structureError);
          return true;
        }
        return false;
      },
      handleDrop: (view, event) => {
        const files = event.dataTransfer?.files;
        if (files && files.length > 0) {
          event.preventDefault();
          uploadSelectionRef.current = null;
          const coords = view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          });
          if (coords) {
            try {
              uploadSelectionRef.current = Selection.near(
                view.state.doc.resolve(coords.pos),
                -1
              ).getBookmark();
            } catch {
              uploadSelectionRef.current = view.state.selection.getBookmark();
            }
          } else {
            uploadSelectionRef.current = view.state.selection.getBookmark();
          }
          handleFilesRef.current(Array.from(files));
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      if (contentErrorRef.current) return;
      const doc = sanitizeEditorDoc(editor.getJSON(), { allowStrike });
      lastEmitted.current = JSON.stringify(doc);
      onChange(doc as unknown as Record<string, unknown>);
    },
  });

  useEditorState({
    editor,
    selector: ({ transactionNumber }) => transactionNumber,
  });

  useEffect(() => {
    if (!editor) return;
    if (unsupportedInitialNode) {
      contentErrorRef.current = true;
      reportError(formatUnsupportedNodeError(unsupportedInitialNode));
      return;
    }
    contentErrorRef.current = false;
    const incoming = JSON.stringify(value ?? emptyDoc());
    if (incoming === lastEmitted.current) return;
    lastEmitted.current = incoming;
    editor.commands.setContent((value as any) ?? emptyDoc());
  }, [editor, value, unsupportedInitialNode, reportError]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    onBusyChange?.(isEnsuringMedia || uploadsApi.hasPendingUploads);
  }, [isEnsuringMedia, uploadsApi.hasPendingUploads, onBusyChange]);

  const mediaSummary = useMemo(() => {
    let pending = 0;
    let failed = 0;
    for (const item of uploadsApi.uploads) {
      if (item.status === 'uploading' || item.status === 'processing') {
        pending += 1;
      } else if (item.status === 'error') {
        failed += 1;
      }
    }
    return { pending, failed };
  }, [uploadsApi.uploads]);

  useEffect(() => {
    onMediaSummaryChange?.(mediaSummary);
  }, [mediaSummary, onMediaSummaryChange]);

  /**
   * Uploads local files (toolbar, paste or drop) and inserts the matching
   * asset node per file. Remote URLs are never fetched; paste of a URL falls
   * through to the normal text/link handling.
   */
  const uploadAndInsert = useCallback(
    async (files: File[]) => {
      if (!editor || files.length === 0) return;
      setUploadError('');
      let uploadMedia = activeMedia;
      if (!uploadMedia && onEnsureMedia) {
        setIsEnsuringMedia(true);
        try {
          uploadMedia = await onEnsureMedia();
          if (uploadMedia) setEnsuredMedia(uploadMedia);
        } catch (error) {
          reportError(
            (error as { message?: string }).message || '无法创建草稿'
          );
          return;
        } finally {
          setIsEnsuringMedia(false);
        }
      }
      if (!uploadMedia) return;
      const allImagesBatch =
        files.length > 1 &&
        files.every((file) => file.type.startsWith('image/'));
      let pendingSelection = uploadSelectionRef.current;
      uploadSelectionRef.current = null;
      const readyImages: Array<{ assetId: string; file: File }> = [];
      for (const file of files) {
        const kind = file.type.startsWith('video/')
          ? ('video' as const)
          : file.type.startsWith('image/')
            ? ('image' as const)
            : ('file' as const);
        try {
          const ready = await uploadsApi.addFiles([file], uploadMedia.scope);
          if (ready.length === 0) continue;
          const assetId = ready[0];
          if (kind === 'image' || kind === 'video') {
            registerPreview(assetId, file);
          }
          // 一次选中/粘贴多张图片 → 上传完统一按行插入（lifecycle-fix-v1 §4.4）。
          if (allImagesBatch && kind === 'image') {
            readyImages.push({ assetId, file });
            continue;
          }
          const savedSelection = pendingSelection;
          pendingSelection = null;
          let insertionPosition: number | null = null;
          let appendPosition: number | null = null;
          if (savedSelection) {
            appendPosition = mediaAppendPosition(editor, savedSelection);
            try {
              const resolved = savedSelection.resolve(editor.state.doc);
              insertionPosition = tableCellInsertionPosition(resolved);
              if (insertionPosition === null) {
                const insertionSelection =
                  resolved instanceof CellSelection
                    ? Selection.near(
                        editor.state.doc.resolve(resolved.$anchorCell.pos + 1),
                        1
                      )
                    : resolved;
                editor.view.dispatch(
                  editor.state.tr.setSelection(insertionSelection)
                );
              }
            } catch {
              reportError('无法恢复编辑器插入位置，媒体未插入。');
              continue;
            }
          }
          const chain = editor.chain().focus();
          if (kind === 'image') {
            const content = imageBlockContent(assetId);
            if (appendPosition !== null) {
              chain.insertContentAt(appendPosition, content).run();
            } else if (insertionPosition !== null) {
              chain.insertContentAt(insertionPosition, content).run();
            } else {
              chain.insertContent(content).run();
            }
          } else if (kind === 'video') {
            const content = {
              type: 'assetVideo',
              attrs: { assetId, caption: '' },
            };
            if (appendPosition !== null) {
              chain.insertContentAt(appendPosition, content).run();
            } else if (insertionPosition !== null) {
              chain.insertContentAt(insertionPosition, content).run();
            } else {
              chain.insertContent(content).run();
            }
          } else {
            const content = {
              type: 'assetFile',
              attrs: { assetId, label: file.name, displayMode: 'attachment' },
            };
            if (appendPosition !== null) {
              chain.insertContentAt(appendPosition, content).run();
            } else if (insertionPosition !== null) {
              chain.insertContentAt(insertionPosition, content).run();
            } else {
              chain.insertContent(content).run();
            }
          }
          deselectMediaNode(editor);
        } catch (error) {
          reportError((error as { message?: string }).message || '上传失败');
        }
      }
      if (allImagesBatch && readyImages.length > 0) {
        const savedSelection = pendingSelection;
        let insertionPosition: number | null = null;
        if (savedSelection) {
          try {
            const resolved = savedSelection.resolve(editor.state.doc);
            insertionPosition = tableCellInsertionPosition(resolved);
            if (insertionPosition === null) {
              const insertionSelection =
                resolved instanceof CellSelection
                  ? Selection.near(
                      editor.state.doc.resolve(resolved.$anchorCell.pos + 1),
                      1
                    )
                  : resolved;
              editor.view.dispatch(
                editor.state.tr.setSelection(insertionSelection)
              );
            }
          } catch {
            reportError('无法恢复编辑器插入位置，图片未插入。');
          }
        }
        const chain = editor.chain().focus();
        const appendPosition = savedSelection
          ? mediaAppendPosition(editor, savedSelection)
          : null;
        if (readyImages.length === 1) {
          const content = imageBlockContent(readyImages[0].assetId);
          if (appendPosition !== null) {
            chain.insertContentAt(appendPosition, content).run();
          } else if (insertionPosition !== null) {
            chain.insertContentAt(insertionPosition, content).run();
          } else {
            chain.insertContent(content).run();
          }
        } else {
          const rows = chunkItems(readyImages, 4).map((chunk) => ({
            type: 'assetImageRow',
            attrs: { align: 'center' },
            content: chunk.map((item) => imageBlockContent(item.assetId)),
          }));
          if (appendPosition !== null) {
            chain.insertContentAt(appendPosition, rows).run();
          } else if (insertionPosition !== null) {
            chain.insertContentAt(insertionPosition, rows).run();
          } else {
            chain.insertContent(rows).run();
          }
        }
        deselectMediaNode(editor);
      }
    },
    [
      activeMedia,
      editor,
      onEnsureMedia,
      registerPreview,
      reportError,
      uploadsApi,
    ]
  );

  useEffect(() => {
    handleFilesRef.current = (files) => {
      void uploadAndInsert(files);
    };
  }, [uploadAndInsert]);

  const insertMedia = useCallback(
    (type: 'image' | 'video' | 'file', files: FileList | null) => {
      if (!files || files.length === 0) return;
      if (!uploadSelectionRef.current && editor) {
        uploadSelectionRef.current = editor.state.selection.getBookmark();
      }
      void uploadAndInsert(Array.from(files));
    },
    [editor, uploadAndInsert]
  );

  const removeUploadItem = useCallback(
    async (localId: string) => {
      try {
        const removed = await uploadsApi.removeUpload(localId);
        if (removed?.assetId && editor) {
          removeAssetNodesFromDoc(editor, removed.assetId);
        }
      } catch (error) {
        if (error instanceof ApiError && error.code === 'MEDIA_ASSET_BUSY') {
          toast.error('媒体正在处理中，请先取消后再移除。');
        } else {
          toast.error((error as { message?: string }).message || '删除失败');
        }
      }
    },
    [uploadsApi, editor]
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

  const mediaControlsEnabled = Boolean(activeMedia || onEnsureMedia);

  const chain = () => editor.chain().focus();
  const tableChain = () => editor.chain();
  // A text selection inside a cell is active in the cell paragraph, not in
  // the table node. The table command availability is the reliable context
  // check for showing row and column controls.
  const tableContextActive =
    editor.state.selection instanceof CellSelection ||
    editor.can().addRowBefore();
  const tableCommands = [
    {
      label: '插入表格',
      icon: TableIcon,
      run: () =>
        tableChain()
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run(),
      active: editor.isActive('table'),
    },
    {
      label: '上方加行',
      icon: null,
      run: () => tableChain().addRowBefore().run(),
    },
    {
      label: '下方加行',
      icon: null,
      run: () => tableChain().addRowAfter().run(),
    },
    { label: '删除行', icon: null, run: () => tableChain().deleteRow().run() },
    {
      label: '左加列',
      icon: null,
      run: () => tableChain().addColumnBefore().run(),
    },
    {
      label: '右加列',
      icon: null,
      run: () => tableChain().addColumnAfter().run(),
    },
    {
      label: '删除列',
      icon: null,
      run: () => tableChain().deleteColumn().run(),
    },
    {
      label: '合并单元格',
      icon: null,
      run: () => tableChain().mergeCells().run(),
    },
    {
      label: '拆分单元格',
      icon: null,
      run: () => tableChain().splitCell().run(),
    },
    {
      label: '切换表头',
      icon: null,
      run: () => tableChain().toggleHeaderRow().run(),
    },
    {
      label: '删除表格',
      icon: null,
      run: () => tableChain().deleteTable().run(),
    },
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
        {allowStrike ? (
          <ToolbarButton
            label="删除线"
            active={editor.isActive('strike')}
            disabled={disabled}
            onClick={() => chain().toggleStrike().run()}
          >
            <Strikethrough className="size-4" />
          </ToolbarButton>
        ) : null}
        <ToolbarButton
          label="行内代码"
          active={editor.isActive('code')}
          disabled={disabled}
          onClick={() => chain().toggleCode().run()}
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
          label="表格"
          active={tableContextActive}
          disabled={disabled}
          onClick={() =>
            tableChain()
              .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
              .run()
          }
        >
          <TableIcon className="size-4" />
        </ToolbarButton>
        {tableContextActive ? (
          <div className="flex items-center gap-0.5">
            <ToolbarButton
              label="上方加行"
              disabled={disabled}
              onClick={() => tableChain().addRowBefore().run()}
            >
              +行
            </ToolbarButton>
            <ToolbarButton
              label="下方加行"
              disabled={disabled}
              onClick={() => tableChain().addRowAfter().run()}
            >
              行+
            </ToolbarButton>
            <ToolbarButton
              label="删除行"
              disabled={disabled}
              onClick={() => tableChain().deleteRow().run()}
            >
              -行
            </ToolbarButton>
            <ToolbarButton
              label="左加列"
              disabled={disabled}
              onClick={() => tableChain().addColumnBefore().run()}
            >
              +列
            </ToolbarButton>
            <ToolbarButton
              label="右加列"
              disabled={disabled}
              onClick={() => tableChain().addColumnAfter().run()}
            >
              列+
            </ToolbarButton>
            <ToolbarButton
              label="删除列"
              disabled={disabled}
              onClick={() => tableChain().deleteColumn().run()}
            >
              -列
            </ToolbarButton>
            <ToolbarButton
              label="合并单元格"
              disabled={disabled}
              onClick={() => tableChain().mergeCells().run()}
            >
              合并
            </ToolbarButton>
            <ToolbarButton
              label="拆分单元格"
              disabled={disabled}
              onClick={() => tableChain().splitCell().run()}
            >
              拆分
            </ToolbarButton>
            <ToolbarButton
              label="切换表头"
              disabled={disabled}
              onClick={() => tableChain().toggleHeaderRow().run()}
            >
              表头
            </ToolbarButton>
            <ToolbarButton
              label="删除表格"
              disabled={disabled}
              onClick={() => tableChain().deleteTable().run()}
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
          onClick={() => setLink(editor, chain())}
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
        {mediaControlsEnabled ? (
          <>
            <ToolbarButton
              label="上传图片"
              disabled={disabled}
              onClick={() => {
                if (editor) {
                  uploadSelectionRef.current =
                    editor.state.selection.getBookmark();
                }
                imageInput.current?.click();
              }}
            >
              <FileImage className="size-4" />
            </ToolbarButton>
            <ToolbarButton
              label="上传视频"
              disabled={disabled}
              onClick={() => {
                if (editor) {
                  uploadSelectionRef.current =
                    editor.state.selection.getBookmark();
                }
                videoInput.current?.click();
              }}
            >
              <Video className="size-4" />
            </ToolbarButton>
            <ToolbarButton
              label="上传附件"
              disabled={disabled}
              onClick={() => {
                if (editor) {
                  uploadSelectionRef.current =
                    editor.state.selection.getBookmark();
                }
                fileInput.current?.click();
              }}
            >
              <File className="size-4" />
            </ToolbarButton>
            <ToolbarButton
              label="图片并排"
              disabled={disabled}
              onClick={() => {
                if (!wrapSelectedImagesInRow(editor)) {
                  toast.info('请先选中 2–4 张图片，或一次上传多张图片');
                }
              }}
            >
              <Images className="size-4" />
            </ToolbarButton>
          </>
        ) : null}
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
              onRemove={() => void removeUploadItem(item.localId)}
              onRetry={() => uploadsApi.retryUpload(item.localId)}
              onCancelProcessing={() => {
                uploadsApi.cancelProcessing(item.localId).catch((error) => {
                  toast.error(
                    (error as { message?: string }).message || '取消处理失败'
                  );
                });
              }}
            />
          ))}
          {(() => {
            const active = uploadsApi.uploads.filter(
              (entry) => entry.status !== 'cancelled'
            );
            const totalMb = (
              active.reduce((sum, entry) => sum + entry.file.size, 0) /
              (1024 * 1024)
            ).toFixed(1);
            return (
              <>
                <p className="text-muted-foreground pt-1 text-xs">
                  本次已上传 {active.length} 个 / {totalMb} MB（上限{' '}
                  {ASSIGNMENT_MEDIA_MAX_COUNT} 个 / 1 GB；删除后立即释放）
                </p>
                <p className="text-muted-foreground pt-0.5 text-xs">
                  仅正文中引用的媒体会随作业提交。
                </p>
              </>
            );
          })()}
        </div>
      ) : null}

      <input
        ref={imageInput}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp"
        multiple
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
        <EditorMediaContext.Provider value={nodeViewMedia}>
          <EditorContent editor={editor} />
        </EditorMediaContext.Provider>
      </div>
    </div>
  );
}

function UploadRow({
  item,
  onRemove,
  onRetry,
  onCancelProcessing,
}: {
  item: UploadItem;
  onRemove: () => void;
  onRetry: () => void;
  onCancelProcessing: () => void;
}) {
  return (
    <div
      className="flex items-center gap-2 text-xs"
      data-upload-name={item.file.name}
    >
      {item.status === 'uploading' ? (
        <LoaderCircle className="size-3 animate-spin" />
      ) : item.status === 'processing' ? (
        <LoaderCircle className="text-muted-foreground size-3 animate-spin" />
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
      {item.status === 'processing' ? (
        <>
          <span className="text-muted-foreground">处理中</span>
          {item.scope ? (
            <button
              type="button"
              aria-label="取消处理"
              onClick={onCancelProcessing}
              className="text-muted-foreground hover:text-destructive"
            >
              取消
            </button>
          ) : null}
        </>
      ) : item.status === 'ready' ? (
        <span className="text-emerald-600">就绪</span>
      ) : item.status === 'cancelled' ? (
        <span className="text-muted-foreground max-w-40 truncate">
          {item.message || '已取消'}
        </span>
      ) : item.status === 'error' ? (
        <>
          <span className="text-destructive max-w-40 truncate">
            {item.message}
          </span>
          {item.assetId && item.scope ? (
            <button
              type="button"
              aria-label="取消处理"
              onClick={onCancelProcessing}
              className="text-muted-foreground hover:text-destructive"
            >
              取消
            </button>
          ) : null}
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
      item.status === 'ready' ||
      item.status === 'cancelled' ? (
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

/**
 * 删除一个媒体节点；若其父节点是图片行且这是行内最后一张图，则删除整行
 * （否则 ProseMirror 的 assetImage{1,4} 内容约束会自动补一个 assetId 为空的
 * 幽灵 assetImage，导致保存/提交被服务端拒绝）。行被删后若文档为空则补空段落。
 */
function deleteAssetNodeOrRow(tr: any, pos: number, schema: any): void {
  const node = tr.doc.nodeAt(pos);
  if (!node) return;
  const $pos = tr.doc.resolve(pos);
  const parent = $pos.parent;
  if (parent?.type.name === 'assetImageRow' && parent.childCount === 1) {
    const rowStart = $pos.before($pos.depth);
    const rowNode = tr.doc.nodeAt(rowStart);
    if (rowNode && rowNode.type.name === 'assetImageRow') {
      tr.delete(rowStart, rowStart + rowNode.nodeSize);
    } else {
      tr.delete(pos, pos + node.nodeSize);
    }
  } else {
    tr.delete(pos, pos + node.nodeSize);
  }
  if (tr.doc.childCount === 0 && schema?.nodes?.paragraph) {
    tr.insert(0, schema.nodes.paragraph.create());
  }
}

/** 按 NodeView getPos 删除一个媒体节点（行内最后一张图会连带删除整行）。 */
function removeAssetNodeFromDoc(editor: any, pos: number | undefined): void {
  if (typeof pos !== 'number' || !Number.isFinite(pos)) return;
  editor
    .chain()
    .focus()
    .command(({ tr }: { tr: any }) => {
      deleteAssetNodeOrRow(tr, pos, editor.schema);
      return true;
    })
    .run();
}

/** 从正文删除所有引用指定 assetId 的媒体节点（真删成功后同步调用）。 */
function removeAssetNodesFromDoc(editor: any, assetId: string) {
  editor
    .chain()
    .focus()
    .command(({ tr }: { tr: any }) => {
      const positions: number[] = [];
      tr.doc.descendants((node: any, pos: number) => {
        if (
          (node.type.name === 'assetImage' ||
            node.type.name === 'assetVideo' ||
            node.type.name === 'assetFile') &&
          String(node.attrs.assetId) === assetId
        ) {
          positions.push(pos);
        }
      });
      for (let i = positions.length - 1; i >= 0; i -= 1) {
        deleteAssetNodeOrRow(tr, positions[i], editor.schema);
      }
      return true;
    })
    .run();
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
  'assetImageRow',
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

function findUnsupportedNodeType(input: unknown): string | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const node = input as DocNode;
  if (typeof node.type === 'string' && !DOC_NODE_TYPES.has(node.type)) {
    return node.type;
  }
  if (!Array.isArray(node.content)) return null;
  for (const child of node.content) {
    const unsupported = findUnsupportedNodeType(child);
    if (unsupported) return unsupported;
  }
  return null;
}

function formatUnsupportedNodeError(type: string) {
  return `无法读取内容：编辑器不支持节点 ${type}，内容未被保存。`;
}

function formatEditorContentError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  const match = message.match(/Unknown node type:\s*([^\s]+)/i);
  return match
    ? formatUnsupportedNodeError(match[1])
    : '无法读取内容：编辑器协议不支持此内容，内容未被保存。';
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
  if (node.type === 'tableHeader' || node.type === 'tableCell') {
    const result: Record<string, unknown> = {};
    if (Number.isInteger(attrs.colspan) && (attrs.colspan as number) > 1)
      result.colspan = attrs.colspan;
    if (Number.isInteger(attrs.rowspan) && (attrs.rowspan as number) > 1)
      result.rowspan = attrs.rowspan;
    if (
      Array.isArray(attrs.colwidth) &&
      attrs.colwidth.length > 0 &&
      attrs.colwidth.length <= 20 &&
      attrs.colwidth.every(
        (item) =>
          item === null || (Number.isInteger(item) && (item as number) >= 1)
      )
    ) {
      result.colwidth = attrs.colwidth;
    }
    if (typeof attrs.align === 'string') result.align = attrs.align;
    return Object.keys(result).length ? result : undefined;
  }
  if (node.type === 'assetImageRow') {
    return typeof attrs.align === 'string' && attrs.align
      ? { align: attrs.align }
      : undefined;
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
  let content = Array.isArray(node.content)
    ? node.content
        .map((child) => sanitizeNode(child, allowStrike))
        .filter((child): child is DocNode => child !== null)
    : undefined;
  if (node.type === 'assetImageRow') {
    // 与服务端策略一致：行内最多 4 张；空行整行丢弃。
    content = content?.slice(0, 4);
    if (!content || content.length === 0) return null;
  }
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
