export type CourseAccessPolicy = 'free' | 'restricted';
export type CourseAccessState = 'available' | 'historical';

export interface LearnerCourseSummary {
  id: string;
  courseVersionId: string;
  isCurrentCourseVersion: boolean;
  title: string;
  category: string;
  excerpt: string;
  coverImage: { id: string; url: string } | null;
  accessPolicy: CourseAccessPolicy;
  accessState: CourseAccessState;
}

export interface CourseLesson {
  id: string;
  title: string;
  /** 锁定章课时仅返回标题；可用性见所属章节 unlockState。 */
  description?: string;
  assignmentIds?: string[];
  isRequired?: boolean;
  sortOrder?: number;
}

export type ChapterUnlockState = 'unlocked' | 'locked';

export interface CourseChapter {
  id: string;
  title: string;
  sortOrder: number;
  unlockDay: number;
  unlockAt: string | null;
  unlockState: ChapterUnlockState;
  lessons: CourseLesson[];
}

export interface LearnerCourseDetail {
  id: string;
  courseVersionId: string;
  isCurrentCourseVersion: boolean;
  title: string;
  category: string;
  excerpt: string;
  coverImage: { id: string; url: string } | null;
  accessPolicy: CourseAccessPolicy;
  chapters: CourseChapter[];
}

export interface LessonProgress {
  lessonId: string;
  completed: boolean;
  completedAt: string | null;
  positionSeconds: number;
  durationSeconds: number | null;
  lastActivityAt: string;
  updatedAt: string;
}

export interface FlatCourseLesson extends CourseLesson {
  chapterId: string;
  chapterTitle: string;
  chapterSortOrder: number;
  chapterUnlockDay: number;
  chapterUnlockAt: string | null;
  chapterUnlockState: ChapterUnlockState;
  previousLessonId: string | null;
  nextLessonId: string | null;
}

export interface LessonWithProgress extends FlatCourseLesson {
  state: 'completed' | 'in-progress' | 'not-started';
  positionSeconds: number;
  completedAt: string | null;
  durationSeconds: number | null;
}

export interface LearnerLessonDetail {
  id: string;
  courseVersionId: string;
  isCurrentCourseVersion: boolean;
  chapterId: string;
  title: string;
  description: string;
  assignments: LearnerAssignment[];
  videoAssetId: string | null;
  isRequired: boolean;
  sortOrder: number;
}

export interface CourseAccessGrant {
  id: string;
  courseId: string;
  userId: string;
  sourceType: 'manual' | 'order' | string;
  sourceId: string | null;
  startsAt: string;
  expiresAt: string;
  grantedBy: string | null;
  reason: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  createdAt: string;
}

export interface SubmissionAttachment {
  id: string;
  assetId: string;
  originalName: string;
  sizeBytes: number;
  createdAt: string;
  mimeType: string | null;
  kind: string | null;
  status: string | null;
}

export interface SubmissionReview {
  id: string;
  submissionId: string;
  reviewerId: string;
  reviewerName: string;
  grade: number | null;
  feedback: string;
  feedbackDoc: unknown | null;
  createdAt: string;
  invalidatedAt: string | null;
}

export interface LearnerAssignmentAttachment {
  id: string;
  /** 兼容旧字段（image|video|attachment）；渲染以 access 响应 kind（asset.kind）为准。 */
  type: 'image' | 'video' | 'attachment';
  title: string | null;
  sortOrder: number;
}

export interface LearnerAssignment {
  id: string;
  versionId: string;
  name: string;
  contentDoc: unknown;
  contentHtml: string;
  contentText: string;
  attachments: LearnerAssignmentAttachment[];
  /** ISO 时间或 null；学员端展示开放/截止与剩余提交次数（lifecycle-fix-v1 §4.3）。 */
  availableFrom: string | null;
  dueAt: string | null;
  maxAttempts: number | null;
}

export interface AssignmentSubmission {
  id: string;
  assignmentId: string;
  assignmentVersionId: string | null;
  userId: string;
  attemptNo: number;
  contentHtml: string;
  contentDoc: unknown;
  documentSchemaVersion: number | null;
  isLate: boolean;
  submittedAt: string;
  attachments: SubmissionAttachment[];
  latestReview?: SubmissionReview | null;
}

export interface LearnerAssignmentSummary {
  courseId: string;
  courseVersionId: string;
  isCurrentCourseVersion: boolean;
  lessonId: string;
  lessonTitle: string;
  accessState: CourseAccessState;
  assignment: LearnerAssignment;
}

export interface LearnerCourseAssignments {
  courseVersionId: string;
  isCurrentCourseVersion: boolean;
  accessState: CourseAccessState;
  items: LearnerAssignmentSummary[];
}

export interface UploadedAttachment {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  status: 'ready';
  pendingExpiresAt: string;
}

export interface AssignmentMediaAccessItem {
  id: string;
  kind: 'image' | 'video' | 'attachment';
  mimeType: string | null;
  inlineUrl: string;
  downloadUrl: string;
  expiresAt: string;
}

export interface AssignmentMediaAccessBatch {
  media: AssignmentMediaAccessItem[];
  attachments: AssignmentMediaAccessItem[];
}

export interface PlaybackAuthorization {
  playbackToken: string;
  manifestUrl: string;
  expiresAt: string;
}

export interface LearnerProfile {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: string;
  updatedAt: string;
}

export function buildLearnerCallbackUrl(
  pathname: string,
  search = '',
  hash = ''
) {
  const safePath =
    pathname.startsWith('/') && !pathname.startsWith('//')
      ? pathname
      : '/learn';
  const safeSearch = search && !search.startsWith('?') ? `?${search}` : search;
  const safeHash = hash && !hash.startsWith('#') ? `#${hash}` : hash;
  return `${safePath}${safeSearch}${safeHash}`;
}

export function buildSignInHref(callbackUrl: string) {
  return `/sign-in?callbackUrl=${encodeURIComponent(callbackUrl)}`;
}

export function getCourseRequestPlan(
  course: Pick<LearnerCourseSummary, 'accessPolicy' | 'accessState'>
) {
  if (course.accessState === 'historical') {
    return {
      structure: 'public' as const,
      progress: true,
      grants: false,
      playback: false,
      submissions: 'history-only' as const,
    };
  }

  return {
    structure: 'learner' as const,
    progress: true,
    grants: course.accessPolicy === 'restricted',
    playback: true,
    submissions: 'read-write' as const,
  };
}

export function flattenCourseLessons(
  chapters: CourseChapter[]
): FlatCourseLesson[] {
  const sorted = [...chapters]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    .flatMap((chapter) =>
      [...chapter.lessons]
        .sort(
          (a, b) =>
            (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id.localeCompare(b.id)
        )
        .map((lesson) => ({
          ...lesson,
          isRequired: lesson.isRequired ?? false,
          sortOrder: lesson.sortOrder ?? 0,
          assignmentIds: lesson.assignmentIds ?? [],
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          chapterSortOrder: chapter.sortOrder,
          chapterUnlockDay: chapter.unlockDay,
          chapterUnlockAt: chapter.unlockAt,
          chapterUnlockState: chapter.unlockState,
        }))
    );

  return sorted.map((lesson, index) => ({
    ...lesson,
    previousLessonId: sorted[index - 1]?.id ?? null,
    nextLessonId: sorted[index + 1]?.id ?? null,
  }));
}

export function isChapterLocked(unlockState: ChapterUnlockState | undefined) {
  return unlockState === 'locked';
}

/** 锁定章提示：第 N 天 / 预计解锁日期 / 尚未解锁。 */
export function formatUnlockHint(
  chapter: Pick<CourseChapter, 'unlockDay' | 'unlockAt' | 'unlockState'>
) {
  const day = `第 ${chapter.unlockDay} 天`;
  const when = chapter.unlockAt
    ? `预计 ${formatChinaDate(chapter.unlockAt)} 解锁`
    : '预计不可达';
  return `${day} · ${when} · 尚未解锁`;
}

export function mergeLessonProgress(
  lessons: FlatCourseLesson[],
  progressItems: LessonProgress[]
): LessonWithProgress[] {
  const progressByLesson = new Map(
    progressItems.map((progress) => [progress.lessonId, progress])
  );

  return lessons.map((lesson) => {
    const progress = progressByLesson.get(lesson.id);
    const positionSeconds = Math.max(
      0,
      Math.trunc(progress?.positionSeconds ?? 0)
    );
    return {
      ...lesson,
      state: progress?.completed
        ? ('completed' as const)
        : positionSeconds > 0
          ? ('in-progress' as const)
          : ('not-started' as const),
      positionSeconds,
      completedAt: progress?.completedAt ?? null,
      durationSeconds: progress?.durationSeconds ?? null,
    };
  });
}

export interface SubmissionFileLike {
  name: string;
  size: number;
  type: string;
}

const allowedAttachmentTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'video/mp4',
  'video/webm',
]);

export type SubmissionFileError = {
  code: 'too-many' | 'file-too-large' | 'total-too-large' | 'type-not-allowed';
  fileName?: string;
};

export function validateSubmissionFiles(
  files: SubmissionFileLike[]
): SubmissionFileError | null {
  if (files.length > 5) return { code: 'too-many' };
  const disallowed = files.find(
    (file) => !allowedAttachmentTypes.has(file.type)
  );
  if (disallowed)
    return { code: 'type-not-allowed', fileName: disallowed.name };
  const tooLarge = files.find((file) => file.size > 50 * 1024 * 1024);
  if (tooLarge) return { code: 'file-too-large', fileName: tooLarge.name };
  const total = files.reduce((sum, file) => sum + Math.max(0, file.size), 0);
  if (total > 200 * 1024 * 1024) return { code: 'total-too-large' };
  return null;
}

export function shouldRenewPlaybackToken(
  renewalCount: number,
  error: { status?: number; code?: string | number }
) {
  if (renewalCount >= 1) return false;
  return (
    error.status === 403 ||
    (error.status === 400 && error.code === 'PLAYBACK_TOKEN_INVALID')
  );
}

export type ProgressSaveOptions = { keepalive?: boolean };

export function createProgressSaveQueue(
  save: (
    positionSeconds: number,
    options?: ProgressSaveOptions
  ) => Promise<void>
) {
  let tail = Promise.resolve();
  let pending = 0;

  return {
    get isPending() {
      return pending > 0;
    },
    enqueue(positionSeconds: number, options?: ProgressSaveOptions) {
      pending += 1;
      const run = () => save(positionSeconds, options);
      const task = tail.then(run, run);
      tail = task.then(
        () => undefined,
        () => undefined
      );
      void task.then(
        () => {
          pending -= 1;
        },
        () => {
          pending -= 1;
        }
      );
      return task;
    },
  };
}

export function shouldScheduleProgressSave(input: {
  lastSavedAt: number | null;
  now: number;
  saving: boolean;
  intervalMs?: number;
}) {
  return (
    input.lastSavedAt !== null &&
    !input.saving &&
    input.now - input.lastSavedAt >= (input.intervalMs ?? 12_000)
  );
}

export function shouldFlushKeepalivePosition(
  lastPosition: number | null,
  nextPosition: number
) {
  return lastPosition !== nextPosition;
}

export function shouldRenewNativePlayback(
  renewalCount: number,
  mediaErrorCode?: number
) {
  const mediaErrorNetwork = 2;
  return renewalCount < 1 && mediaErrorCode === mediaErrorNetwork;
}

export function formatChinaDate(value: string | null | undefined) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function latestActiveGrantExpiry(
  grants: CourseAccessGrant[],
  now = new Date()
) {
  return (
    grants
      .filter(
        (grant) =>
          !grant.revokedAt &&
          new Date(grant.expiresAt).getTime() > now.getTime()
      )
      .sort(
        (a, b) =>
          new Date(b.expiresAt).getTime() - new Date(a.expiresAt).getTime()
      )[0]?.expiresAt ?? null
  );
}
