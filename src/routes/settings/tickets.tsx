import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ChevronDown, ImagePlus, LoaderCircle, Plus, X } from 'lucide-react';
import { toast } from 'sonner';

import { tDynamic } from '@/core/i18n/dynamic';
import { apiGet, apiPatch, apiPost, type PageResult } from '@/lib/api-client';
import { formatChinaDate } from '@/lib/learner-academy';
import { uploadUserImage } from '@/lib/media-upload-client';
import { m } from '@/paraglide/messages.js';
import {
  LearnerLoading,
  LearnerQueryError,
  RefreshNotice,
} from '@/components/learner/query-state';

type TicketStatus = 'open' | 'replied' | 'closed';

interface TicketRow {
  id: string;
  title: string;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  latestReply: string | null;
}

interface TicketMessageRow {
  id: string;
  role: 'user' | 'admin';
  content: string;
  attachments: string[];
  createdAt: string;
  userName: string | null;
  userAvatar: string | null;
}

interface AttachmentDraft {
  localId: string;
  name: string;
  url?: string;
  status: 'uploading' | 'ready' | 'error';
}

const PAGE_SIZE = 10;
const MAX_ATTACHMENTS = 9;

const STATUS_STYLE: Record<TicketStatus, string> = {
  open: 'text-[#f8b84e]',
  replied: 'text-[#a7a9ff]',
  closed: 'text-white/40',
};

const inputClass =
  'mt-2 w-full border border-white/12 bg-[#0c0913] px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/25 focus:border-[#a7a9ff]';
const textareaClass =
  'mt-2 w-full resize-y border border-white/12 bg-[#0c0913] p-3 text-sm leading-6 text-white outline-none placeholder:text-white/25 focus:border-[#a7a9ff]';
const primaryButtonClass =
  'inline-flex min-h-11 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-[#09060e] disabled:cursor-not-allowed disabled:opacity-45';
const secondaryButtonClass =
  'inline-flex min-h-11 items-center gap-2 rounded-md border border-white/14 px-4 text-sm font-semibold text-white hover:bg-white/7 disabled:cursor-not-allowed disabled:opacity-45';

function createLocalId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `attachment-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function readyUrls(drafts: AttachmentDraft[]) {
  return drafts
    .filter((draft) => draft.status === 'ready' && draft.url)
    .map((draft) => draft.url!);
}

function ImageAttachments({
  drafts,
  setDrafts,
}: {
  drafts: AttachmentDraft[];
  setDrafts: Dispatch<SetStateAction<AttachmentDraft[]>>;
}) {
  async function addFiles(files: File[]) {
    const room = Math.max(0, MAX_ATTACHMENTS - drafts.length);
    const accepted = files.slice(0, room);
    if (!accepted.length) return;
    const started: AttachmentDraft[] = accepted.map((file) => ({
      localId: createLocalId(),
      name: file.name,
      status: 'uploading',
    }));
    setDrafts((current) => [...current, ...started]);
    await Promise.all(
      accepted.map(async (file, index) => {
        const localId = started[index].localId;
        try {
          const url = await uploadUserImage(file);
          setDrafts((current) =>
            current.map((draft) =>
              draft.localId === localId
                ? { ...draft, url, status: 'ready' }
                : draft
            )
          );
        } catch {
          setDrafts((current) =>
            current.map((draft) =>
              draft.localId === localId ? { ...draft, status: 'error' } : draft
            )
          );
        }
      })
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-white/14 px-3 text-sm font-semibold text-white hover:bg-white/6">
          <ImagePlus aria-hidden="true" className="size-4" />
          {m['settings.tickets.attachments_label']()}
          <input
            type="file"
            multiple
            accept="image/*"
            className="sr-only"
            onChange={(event) => {
              void addFiles(Array.from(event.target.files ?? []));
              event.target.value = '';
            }}
          />
        </label>
        <span className="text-xs text-white/35">最多 {MAX_ATTACHMENTS} 张</span>
      </div>
      {drafts.length ? (
        <ul className="mt-3 flex flex-wrap gap-3">
          {drafts.map((draft) => (
            <li key={draft.localId} className="relative">
              {draft.url ? (
                <img
                  src={draft.url}
                  alt={draft.name}
                  className="size-16 border border-white/10 object-cover"
                />
              ) : (
                <span
                  className={`grid size-16 place-items-center border bg-white/[0.04] ${
                    draft.status === 'error'
                      ? 'border-[#ffabb6]/40 text-[#ffabb6]'
                      : 'border-white/10 text-white/40'
                  }`}
                >
                  {draft.status === 'uploading' ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    '失败'
                  )}
                </span>
              )}
              <button
                type="button"
                aria-label={`移除 ${draft.name}`}
                title="移除附件"
                onClick={() =>
                  setDrafts((current) =>
                    current.filter((item) => item.localId !== draft.localId)
                  )
                }
                className="absolute -top-2 -right-2 grid size-5 place-items-center rounded-full border border-white/20 bg-[#09060e] text-white/70 hover:text-white"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function TicketDetail({
  ticket,
  onChanged,
}: {
  ticket: TicketRow;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const detailQuery = useQuery({
    queryKey: ['user-ticket-detail', ticket.id],
    queryFn: () =>
      apiGet<{ ticket: TicketRow; messages: TicketMessageRow[] }>(
        `/api/tickets/${ticket.id}`
      ),
    retry: false,
  });
  const [reply, setReply] = useState('');
  const [drafts, setDrafts] = useState<AttachmentDraft[]>([]);
  const [replying, setReplying] = useState(false);
  const [closing, setClosing] = useState(false);

  const messages = detailQuery.data?.messages ?? [];
  const status = detailQuery.data?.ticket.status ?? ticket.status;
  const uploading = drafts.some((draft) => draft.status === 'uploading');

  async function refreshDetail() {
    await queryClient.invalidateQueries({
      queryKey: ['user-ticket-detail', ticket.id],
    });
  }

  async function submitReply() {
    if (!reply.trim()) return;
    if (drafts.some((draft) => draft.status === 'error')) {
      toast.error(m['settings.tickets.attachment_failed']());
      return;
    }
    setReplying(true);
    try {
      await apiPost(`/api/tickets/${ticket.id}`, {
        content: reply.trim(),
        attachments: readyUrls(drafts),
      });
      setReply('');
      setDrafts([]);
      await refreshDetail();
      onChanged();
    } catch (e) {
      toast.error(
        (e instanceof Error && e.message) ||
          m['settings.tickets.reply_failed']()
      );
    } finally {
      setReplying(false);
    }
  }

  async function closeTicket() {
    setClosing(true);
    try {
      await apiPatch(`/api/tickets/${ticket.id}`, { status: 'closed' });
      toast.success(m['settings.tickets.close_success']());
      await refreshDetail();
      onChanged();
    } catch (e) {
      toast.error(
        (e instanceof Error && e.message) ||
          m['settings.tickets.close_failed']()
      );
    } finally {
      setClosing(false);
    }
  }

  return (
    <div className="border-t border-white/10 p-5 sm:p-6">
      {detailQuery.isPending ? (
        <LearnerLoading label="正在加载工单对话" compact />
      ) : null}
      {detailQuery.isError ? (
        <LearnerQueryError
          error={detailQuery.error}
          onRetry={() => detailQuery.refetch()}
          compact
        />
      ) : null}
      {detailQuery.data ? (
        <>
          <div className="space-y-3">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`border p-3 text-sm ${
                  msg.role === 'admin'
                    ? 'border-white/10 bg-white/[0.04] sm:mr-10'
                    : 'border-[#a7a9ff]/25 bg-[#a7a9ff]/8 sm:ml-10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`text-xs font-medium ${
                      msg.role === 'admin' ? 'text-[#a7a9ff]' : 'text-white'
                    }`}
                  >
                    {msg.role === 'admin'
                      ? m['settings.tickets.support_team']()
                      : msg.userName || m['settings.tickets.you']()}
                  </span>
                  <span className="text-xs text-white/35">
                    {formatChinaDate(msg.createdAt)}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-6 break-words whitespace-pre-wrap text-white/80">
                  {msg.content}
                </p>
                {msg.attachments.length ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {msg.attachments.map((url, i) => (
                      <a
                        key={`${url}-${i}`}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <img
                          src={url}
                          alt=""
                          className="size-16 border border-white/10 object-cover transition-opacity hover:opacity-80"
                        />
                      </a>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            {messages.length === 0 ? (
              <p className="text-sm text-white/40">还没有对话记录。</p>
            ) : null}
          </div>

          {status !== 'closed' ? (
            <div className="mt-5 border-t border-white/8 pt-5">
              <label className="block text-sm font-medium text-white">
                {m['settings.tickets.reply_submit']()}
                <textarea
                  value={reply}
                  maxLength={5000}
                  rows={3}
                  onChange={(event) => setReply(event.target.value)}
                  placeholder={m['settings.tickets.reply_placeholder']()}
                  className={textareaClass}
                />
              </label>
              <div className="mt-3">
                <ImageAttachments drafts={drafts} setDrafts={setDrafts} />
              </div>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={closeTicket}
                  disabled={closing}
                  className={secondaryButtonClass}
                >
                  {closing ? '关闭中…' : m['settings.tickets.close_ticket']()}
                </button>
                <button
                  type="button"
                  onClick={submitReply}
                  disabled={replying || uploading || !reply.trim()}
                  className={primaryButtonClass}
                >
                  {replying ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : null}
                  {replying
                    ? m['settings.tickets.replying']()
                    : m['settings.tickets.reply_submit']()}
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-5 border-t border-white/8 pt-5 text-sm text-white/45">
              {m['settings.tickets.closed_notice']()}
            </p>
          )}
        </>
      ) : null}
    </div>
  );
}

function TicketsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [createDrafts, setCreateDrafts] = useState<AttachmentDraft[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const listQuery = useQuery({
    queryKey: ['user-tickets', page, debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (debouncedSearch) params.set('keyword', debouncedSearch);
      return apiGet<PageResult<TicketRow>>(`/api/tickets?${params}`);
    },
    placeholderData: keepPreviousData,
    retry: false,
  });
  const rows = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const refreshList = () =>
    queryClient.invalidateQueries({ queryKey: ['user-tickets'] });

  const createUploading = createDrafts.some(
    (draft) => draft.status === 'uploading'
  );

  async function submitCreate() {
    if (!title.trim() || !content.trim()) {
      toast.error(m['settings.tickets.required']());
      return;
    }
    if (createDrafts.some((draft) => draft.status === 'error')) {
      toast.error(m['settings.tickets.attachment_failed']());
      return;
    }
    setSubmitting(true);
    try {
      await apiPost('/api/tickets', {
        title: title.trim(),
        content: content.trim(),
        attachments: readyUrls(createDrafts),
      });
      toast.success(m['settings.tickets.create_success']());
      setCreateOpen(false);
      setTitle('');
      setContent('');
      setCreateDrafts([]);
      setPage(1);
      refreshList();
    } catch (e) {
      toast.error(
        (e instanceof Error && e.message) ||
          m['settings.tickets.create_failed']()
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mt-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white sm:text-3xl">
            {m['settings.tickets.title']()}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-white/50">
            {m['settings.tickets.description']()}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen((open) => !open)}
          aria-expanded={createOpen}
          className={primaryButtonClass}
        >
          {createOpen ? (
            <X aria-hidden="true" className="size-4" />
          ) : (
            <Plus aria-hidden="true" className="size-4" />
          )}
          {m['settings.tickets.create_button']()}
        </button>
      </header>

      {createOpen ? (
        <section
          aria-label={m['settings.tickets.create_title']()}
          className="mt-5 border border-white/10 bg-white/[0.03] p-5 sm:p-6"
        >
          <h2 className="text-base font-semibold text-white">
            {m['settings.tickets.create_title']()}
          </h2>
          <p className="mt-1 text-sm text-white/50">
            {m['settings.tickets.create_description']()}
          </p>
          <div className="mt-5 space-y-5">
            <label className="block text-sm font-medium text-white">
              {m['settings.tickets.title_label']()}
              <input
                value={title}
                maxLength={200}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={m['settings.tickets.title_placeholder']()}
                className={inputClass}
              />
            </label>
            <label className="block text-sm font-medium text-white">
              {m['settings.tickets.content_label']()}
              <textarea
                value={content}
                maxLength={5000}
                rows={6}
                onChange={(event) => setContent(event.target.value)}
                placeholder={m['settings.tickets.content_placeholder']()}
                className={textareaClass}
              />
            </label>
            <ImageAttachments
              drafts={createDrafts}
              setDrafts={setCreateDrafts}
            />
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className={secondaryButtonClass}
            >
              {m['settings.tickets.cancel']()}
            </button>
            <button
              type="button"
              onClick={submitCreate}
              disabled={submitting || createUploading}
              className={primaryButtonClass}
            >
              {submitting ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : null}
              {submitting
                ? m['settings.tickets.creating']()
                : m['settings.tickets.create_submit']()}
            </button>
          </div>
        </section>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="搜索工单标题…"
          aria-label="搜索工单"
          className="w-full border border-white/12 bg-[#0c0913] px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/25 focus:border-[#a7a9ff] sm:max-w-xs"
        />
        {listQuery.isFetching && listQuery.data ? <RefreshNotice /> : null}
      </div>

      {listQuery.isPending ? (
        <div className="mt-5">
          <LearnerLoading label="正在加载工单列表" />
        </div>
      ) : null}
      {listQuery.isError ? (
        <div className="mt-5">
          <LearnerQueryError
            error={listQuery.error}
            onRetry={() => listQuery.refetch()}
          />
        </div>
      ) : null}
      {listQuery.data && rows.length === 0 ? (
        <p className="mt-5 border border-dashed border-white/10 p-8 text-center text-sm text-white/42">
          {m['settings.tickets.empty']()}
        </p>
      ) : null}

      <div className="mt-5 space-y-3">
        {rows.map((row) => {
          const expanded = expandedId === row.id;
          return (
            <article
              key={row.id}
              className="border border-white/10 bg-white/[0.03]"
            >
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpandedId(expanded ? null : row.id)}
                className="w-full p-5 text-left transition-colors hover:bg-white/[0.02]"
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className={`font-medium ${STATUS_STYLE[row.status]}`}>
                    {tDynamic(`settings.tickets.status_${row.status}`)}
                  </span>
                  <span className="text-white/32">
                    创建于 {formatChinaDate(row.createdAt)}
                  </span>
                  {row.updatedAt !== row.createdAt ? (
                    <span className="text-white/32">
                      更新于 {formatChinaDate(row.updatedAt)}
                    </span>
                  ) : null}
                  <ChevronDown
                    aria-hidden="true"
                    className={`ml-auto size-4 text-white/40 transition-transform ${
                      expanded ? 'rotate-180' : ''
                    }`}
                  />
                </div>
                <h2 className="mt-2 text-lg font-semibold break-words text-white">
                  {row.title}
                </h2>
                {row.latestReply ? (
                  <p className="mt-1 line-clamp-1 text-sm text-white/45">
                    最新回复：{row.latestReply}
                  </p>
                ) : null}
              </button>
              {expanded ? (
                <TicketDetail ticket={row} onChanged={refreshList} />
              ) : null}
            </article>
          );
        })}
      </div>

      {pageCount > 1 ? (
        <nav aria-label="工单分页" className="mt-6 flex items-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="min-h-10 border border-white/12 px-4 text-sm text-white disabled:opacity-30"
          >
            上一页
          </button>
          <span className="text-xs text-white/40">第 {page} 页</span>
          <button
            type="button"
            disabled={page >= pageCount}
            onClick={() => setPage((value) => value + 1)}
            className="min-h-10 border border-white/12 px-4 text-sm text-white disabled:opacity-30"
          >
            下一页
          </button>
        </nav>
      ) : null}
    </div>
  );
}

export const Route = createFileRoute('/settings/tickets')({
  component: TicketsPage,
});
