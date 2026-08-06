type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : {};
}

function valueOf(input: UnknownRecord, camel: string, snake: string) {
  return input[camel] ?? input[snake];
}

function stringValue(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function nullableString(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function nullableNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function numberValue(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function positiveIntValue(value: unknown, fallback = 1) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
    ? value
    : fallback;
}

function booleanValue(value: unknown, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

export interface AdminLesson {
  id: string;
  chapterId: string;
  title: string;
  description: string | null;
  videoAssetId: string | null;
  assignmentId: string | null;
  isRequired: boolean;
  sortOrder: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AdminChapter {
  id: string;
  courseId: string;
  title: string;
  sortOrder: number;
  unlockDay: number;
  createdAt: string | null;
  updatedAt: string | null;
  lessons: AdminLesson[];
}

export interface AdminSubmissionAttachment {
  id: string;
  assetId: string;
  originalName: string;
  sizeBytes: number;
  createdAt: string | null;
  mimeType: string | null;
  kind: string | null;
  status: string | null;
}

export interface AdminSubmission {
  id: string;
  assignmentId: string;
  assignmentVersionId: string | null;
  courseId: string | null;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  attemptNo: number;
  submittedAt: string;
  contentHtml: string;
  contentDoc: unknown;
  documentSchemaVersion: number | null;
  attachments: AdminSubmissionAttachment[];
  isLate: boolean;
  status: 'pending' | 'reviewed' | 'superseded' | null;
}

export interface AdminSubmissionReview {
  id: string;
  submissionId: string;
  reviewerId: string;
  reviewerName: string | null;
  grade: number | null;
  feedback: string;
  feedbackDoc: unknown;
  createdAt: string;
  invalidatedAt: string | null;
  invalidatedBy: string | null;
  invalidationReason: string | null;
}

export interface AdminCourseTeacher {
  id: string;
  teacherUserId: string;
  teacherName: string;
  teacherEmail: string;
  assignedBy: string;
  createdAt: string | null;
}

export interface AdminCourse {
  id: string;
  title: string;
  category: string;
  excerpt: string;
  contentHtml: string;
  coverAssetId: string | null;
  accessPolicy: 'free' | 'restricted';
  accessDays: number | null;
  isPublished: boolean;
  draftVersion: number;
  publishedVersionId: string | null;
  publishedVersion: number | null;
  publishedDraftVersion: number | null;
  publishedAt: string | null;
  hasUnpublishedChanges: boolean;
  sortOrder: number;
  createdBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  chapters: AdminChapter[];
}

export function normalizeAdminLesson(input: unknown): AdminLesson {
  const item = record(input);
  const chapterId = stringValue(valueOf(item, 'chapterId', 'chapter_id'));
  return {
    id: stringValue(item.id),
    chapterId,
    title: stringValue(item.title),
    description: nullableString(item.description),
    videoAssetId: nullableString(
      valueOf(item, 'videoAssetId', 'video_asset_id')
    ),
    assignmentId: nullableString(
      valueOf(item, 'assignmentId', 'assignment_id')
    ),
    isRequired: booleanValue(valueOf(item, 'isRequired', 'is_required'), true),
    sortOrder: numberValue(valueOf(item, 'sortOrder', 'sort_order')),
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
    updatedAt: nullableString(valueOf(item, 'updatedAt', 'updated_at')),
  };
}

export function normalizeAdminChapter(input: unknown): AdminChapter {
  const item = record(input);
  const lessons = Array.isArray(item.lessons)
    ? item.lessons.map(normalizeAdminLesson)
    : [];
  return {
    id: stringValue(item.id),
    courseId: stringValue(valueOf(item, 'courseId', 'course_id')),
    title: stringValue(item.title),
    sortOrder: numberValue(valueOf(item, 'sortOrder', 'sort_order')),
    unlockDay: positiveIntValue(valueOf(item, 'unlockDay', 'unlock_day'), 1),
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
    updatedAt: nullableString(valueOf(item, 'updatedAt', 'updated_at')),
    lessons,
  };
}

export function normalizeAdminSubmission(input: unknown): AdminSubmission {
  const item = record(input);
  const attemptNo = valueOf(item, 'attemptNo', 'attempt_no');
  const attachments = Array.isArray(item.attachments)
    ? item.attachments.map(normalizeAdminSubmissionAttachment)
    : [];
  return {
    id: stringValue(item.id),
    assignmentId: stringValue(valueOf(item, 'assignmentId', 'assignment_id')),
    assignmentVersionId: nullableString(
      valueOf(item, 'assignmentVersionId', 'assignment_version_id')
    ),
    courseId: nullableString(valueOf(item, 'courseId', 'course_id')),
    userId: stringValue(valueOf(item, 'userId', 'user_id')),
    userName: nullableString(valueOf(item, 'userName', 'user_name')),
    userEmail: nullableString(valueOf(item, 'userEmail', 'user_email')),
    attemptNo:
      typeof attemptNo === 'number' && Number.isInteger(attemptNo)
        ? attemptNo
        : 0,
    submittedAt: stringValue(valueOf(item, 'submittedAt', 'submitted_at')),
    contentHtml: stringValue(valueOf(item, 'contentHtml', 'content_html')),
    contentDoc: valueOf(item, 'contentDoc', 'content_doc') ?? null,
    documentSchemaVersion:
      typeof valueOf(
        item,
        'documentSchemaVersion',
        'document_schema_version'
      ) === 'number'
        ? (valueOf(
            item,
            'documentSchemaVersion',
            'document_schema_version'
          ) as number)
        : null,
    attachments,
    isLate: booleanValue(valueOf(item, 'isLate', 'is_late')),
    status:
      item.status === 'pending' ||
      item.status === 'reviewed' ||
      item.status === 'superseded'
        ? item.status
        : null,
  };
}

export function normalizeAdminSubmissionAttachment(
  input: unknown
): AdminSubmissionAttachment {
  const item = record(input);
  const sizeBytes = valueOf(item, 'sizeBytes', 'size_bytes');
  return {
    id: stringValue(item.id),
    assetId: stringValue(valueOf(item, 'assetId', 'asset_id')),
    originalName: stringValue(valueOf(item, 'originalName', 'original_name')),
    sizeBytes:
      typeof sizeBytes === 'number' && Number.isFinite(sizeBytes)
        ? sizeBytes
        : 0,
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
    mimeType: nullableString(valueOf(item, 'mimeType', 'mime_type')),
    kind: nullableString(valueOf(item, 'kind', 'kind')),
    status: nullableString(valueOf(item, 'status', 'status')),
  };
}

export function normalizeAdminSubmissionReview(
  input: unknown
): AdminSubmissionReview {
  const item = record(input);
  return {
    id: stringValue(item.id),
    submissionId: stringValue(valueOf(item, 'submissionId', 'submission_id')),
    reviewerId: stringValue(valueOf(item, 'reviewerId', 'reviewer_id')),
    reviewerName: nullableString(
      valueOf(item, 'reviewerName', 'reviewer_name')
    ),
    grade: nullableNumber(item.grade),
    feedback: stringValue(item.feedback),
    feedbackDoc: valueOf(item, 'feedbackDoc', 'feedback_doc') ?? null,
    createdAt: stringValue(valueOf(item, 'createdAt', 'created_at')),
    invalidatedAt: nullableString(
      valueOf(item, 'invalidatedAt', 'invalidated_at')
    ),
    invalidatedBy: nullableString(
      valueOf(item, 'invalidatedBy', 'invalidated_by')
    ),
    invalidationReason: nullableString(
      valueOf(item, 'invalidationReason', 'invalidation_reason')
    ),
  };
}

export function normalizeAdminCourseTeacher(
  input: unknown
): AdminCourseTeacher {
  const item = record(input);
  return {
    id: stringValue(item.id),
    teacherUserId: stringValue(
      valueOf(item, 'teacherUserId', 'teacher_user_id')
    ),
    teacherName: stringValue(valueOf(item, 'teacherName', 'teacher_name')),
    teacherEmail: stringValue(valueOf(item, 'teacherEmail', 'teacher_email')),
    assignedBy: stringValue(valueOf(item, 'assignedBy', 'assigned_by')),
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
  };
}

export function normalizeAdminCourse(input: unknown): AdminCourse {
  const item = record(input);
  const accessPolicy = valueOf(item, 'accessPolicy', 'access_policy');
  const chapters = Array.isArray(item.chapters)
    ? item.chapters.map(normalizeAdminChapter)
    : [];

  return {
    id: stringValue(item.id),
    title: stringValue(item.title),
    category: stringValue(item.category),
    excerpt: stringValue(item.excerpt),
    contentHtml: stringValue(valueOf(item, 'contentHtml', 'content_html')),
    coverAssetId: nullableString(
      valueOf(item, 'coverAssetId', 'cover_asset_id')
    ),
    accessPolicy: accessPolicy === 'restricted' ? 'restricted' : 'free',
    accessDays: nullableNumber(valueOf(item, 'accessDays', 'access_days')),
    isPublished: booleanValue(valueOf(item, 'isPublished', 'is_published')),
    draftVersion: numberValue(valueOf(item, 'draftVersion', 'draft_version')),
    publishedVersionId: nullableString(
      valueOf(item, 'publishedVersionId', 'published_version_id')
    ),
    publishedVersion: nullableNumber(
      valueOf(item, 'publishedVersion', 'published_version')
    ),
    publishedDraftVersion: nullableNumber(
      valueOf(item, 'publishedDraftVersion', 'published_draft_version')
    ),
    publishedAt: nullableString(valueOf(item, 'publishedAt', 'published_at')),
    hasUnpublishedChanges: booleanValue(
      valueOf(item, 'hasUnpublishedChanges', 'has_unpublished_changes'),
      true
    ),
    sortOrder: numberValue(valueOf(item, 'sortOrder', 'sort_order')),
    createdBy: nullableString(valueOf(item, 'createdBy', 'created_by')),
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
    updatedAt: nullableString(valueOf(item, 'updatedAt', 'updated_at')),
    chapters,
  };
}

export function normalizeAdminCourseList(input: {
  items: unknown[];
  total: number;
}) {
  return {
    ...input,
    items: input.items.map(normalizeAdminCourse),
  };
}

export interface AdminCourseAssignment {
  id: string;
  courseId: string;
  name: string;
  currentVersionId: string | null;
  currentVersionNo: number | null;
  publishedVersionId: string | null;
  isPublished: boolean;
  hasUnpublishedChanges: boolean;
  availableFrom: string | null;
  dueAt: string | null;
  maxAttempts: number | null;
  lessonCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AdminAssignmentAttachment {
  id: string;
  assetId: string;
  type: 'image' | 'video';
  title: string | null;
  sortOrder: number;
  assetStatus: string | null;
}

export interface AdminAssignmentVersionDetail {
  id: string;
  versionNo: number;
  name: string;
  changeNote: string | null;
  contentDoc: unknown;
  createdAt: string | null;
  attachments: AdminAssignmentAttachment[];
}

export interface AdminAssignmentLessonRef {
  lessonId: string;
  lessonTitle: string;
  chapterId: string;
  chapterTitle: string;
  sortOrder: number;
}

export interface AdminAssignmentDetail extends AdminCourseAssignment {
  currentVersion: AdminAssignmentVersionDetail | null;
  publishedVersion: AdminAssignmentVersionDetail | null;
  lessons: AdminAssignmentLessonRef[];
}

export interface AdminAssignmentVersion {
  id: string;
  versionNo: number;
  name: string;
  changeNote: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string | null;
  attachmentCount: number;
  isCurrent: boolean;
  isPublished: boolean;
}

export function normalizeAdminCourseAssignment(
  input: unknown
): AdminCourseAssignment {
  const item = record(input);
  const publishedVersionId = nullableString(
    valueOf(item, 'publishedVersionId', 'published_version_id')
  );
  const currentVersionId = nullableString(
    valueOf(item, 'currentVersionId', 'current_version_id')
  );
  return {
    id: stringValue(item.id),
    courseId: stringValue(valueOf(item, 'courseId', 'course_id')),
    name: stringValue(item.name),
    currentVersionId,
    currentVersionNo: nullableNumber(
      valueOf(item, 'currentVersionNo', 'current_version_no')
    ),
    publishedVersionId,
    isPublished: booleanValue(
      valueOf(item, 'isPublished', 'is_published'),
      Boolean(publishedVersionId)
    ),
    hasUnpublishedChanges: booleanValue(
      valueOf(item, 'hasUnpublishedChanges', 'has_unpublished_changes'),
      Boolean(currentVersionId) && currentVersionId !== publishedVersionId
    ),
    availableFrom: nullableString(
      valueOf(item, 'availableFrom', 'available_from')
    ),
    dueAt: nullableString(valueOf(item, 'dueAt', 'due_at')),
    maxAttempts: nullableNumber(valueOf(item, 'maxAttempts', 'max_attempts')),
    lessonCount: numberValue(valueOf(item, 'lessonCount', 'lesson_count')),
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
    updatedAt: nullableString(valueOf(item, 'updatedAt', 'updated_at')),
  };
}

export function normalizeAdminAssignmentAttachment(
  input: unknown
): AdminAssignmentAttachment {
  const item = record(input);
  return {
    id: stringValue(item.id),
    assetId: stringValue(valueOf(item, 'assetId', 'asset_id')),
    type: item.type === 'video' ? 'video' : 'image',
    title: nullableString(item.title),
    sortOrder: numberValue(valueOf(item, 'sortOrder', 'sort_order')),
    assetStatus: nullableString(valueOf(item, 'assetStatus', 'asset_status')),
  };
}

export function normalizeAdminAssignmentVersionDetail(
  input: unknown
): AdminAssignmentVersionDetail | null {
  if (!input || typeof input !== 'object') return null;
  const item = record(input);
  return {
    id: stringValue(item.id),
    versionNo: numberValue(valueOf(item, 'versionNo', 'version_no')),
    name: stringValue(item.name),
    changeNote: nullableString(valueOf(item, 'changeNote', 'change_note')),
    contentDoc: valueOf(item, 'contentDoc', 'content_doc') ?? null,
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
    attachments: Array.isArray(item.attachments)
      ? item.attachments.map(normalizeAdminAssignmentAttachment)
      : [],
  };
}

export function normalizeAdminAssignmentDetail(
  input: unknown
): AdminAssignmentDetail {
  const item = record(input);
  const currentVersion = normalizeAdminAssignmentVersionDetail(
    valueOf(item, 'currentVersion', 'current_version')
  );
  const publishedVersion = normalizeAdminAssignmentVersionDetail(
    valueOf(item, 'publishedVersion', 'published_version')
  );
  const lessons = Array.isArray(item.lessons)
    ? item.lessons.map((lessonInput) => {
        const lessonItem = record(lessonInput);
        return {
          lessonId: stringValue(valueOf(lessonItem, 'lessonId', 'lesson_id')),
          lessonTitle: stringValue(
            valueOf(lessonItem, 'lessonTitle', 'lesson_title')
          ),
          chapterId: stringValue(
            valueOf(lessonItem, 'chapterId', 'chapter_id')
          ),
          chapterTitle: stringValue(
            valueOf(lessonItem, 'chapterTitle', 'chapter_title')
          ),
          sortOrder: numberValue(
            valueOf(lessonItem, 'sortOrder', 'sort_order')
          ),
        };
      })
    : [];
  return {
    ...normalizeAdminCourseAssignment({
      ...item,
      // Detail rows carry the legacy name column; prefer the draft version name.
      name: currentVersion?.name ?? stringValue(item.name),
      currentVersionNo: currentVersion?.versionNo ?? null,
    }),
    currentVersion,
    publishedVersion,
    lessons,
  };
}

export function normalizeAdminAssignmentVersion(
  input: unknown
): AdminAssignmentVersion {
  const item = record(input);
  return {
    id: stringValue(item.id),
    versionNo: numberValue(valueOf(item, 'versionNo', 'version_no')),
    name: stringValue(item.name),
    changeNote: nullableString(valueOf(item, 'changeNote', 'change_note')),
    createdBy: nullableString(valueOf(item, 'createdBy', 'created_by')),
    createdByName: nullableString(
      valueOf(item, 'createdByName', 'created_by_name')
    ),
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
    attachmentCount: numberValue(
      valueOf(item, 'attachmentCount', 'attachment_count')
    ),
    isCurrent: booleanValue(valueOf(item, 'isCurrent', 'is_current')),
    isPublished: booleanValue(valueOf(item, 'isPublished', 'is_published')),
  };
}
