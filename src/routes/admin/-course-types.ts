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
  createdAt: string | null;
  updatedAt: string | null;
  lessons: AdminLesson[];
}

export interface AdminAssignment {
  id: string;
  name: string;
  contentHtml: string;
  contentText: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AdminAssignmentOption {
  id: string;
  name: string;
  courseId: string | null;
  courseTitle: string | null;
}

export interface AdminSubmissionAttachment {
  id: string;
  assetId: string;
  originalName: string;
  sizeBytes: number;
  createdAt: string | null;
}

export interface AdminSubmission {
  id: string;
  assignmentId: string;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  attemptNo: number;
  submittedAt: string;
  contentHtml: string;
  attachments: AdminSubmissionAttachment[];
}

export interface AdminSubmissionReview {
  id: string;
  submissionId: string;
  reviewerId: string;
  reviewerName: string | null;
  grade: number | null;
  feedback: string;
  createdAt: string;
  invalidatedAt: string | null;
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
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
    updatedAt: nullableString(valueOf(item, 'updatedAt', 'updated_at')),
    lessons,
  };
}

export function normalizeAdminAssignment(input: unknown): AdminAssignment {
  const item = record(input);
  return {
    id: stringValue(item.id),
    name: stringValue(item.name),
    contentHtml: stringValue(valueOf(item, 'contentHtml', 'content_html')),
    contentText: stringValue(valueOf(item, 'contentText', 'content_text')),
    createdAt: nullableString(valueOf(item, 'createdAt', 'created_at')),
    updatedAt: nullableString(valueOf(item, 'updatedAt', 'updated_at')),
  };
}

export function normalizeAdminAssignmentOption(
  input: unknown
): AdminAssignmentOption {
  const item = record(input);
  return {
    id: stringValue(item.id),
    name: stringValue(item.name),
    courseId: null,
    courseTitle: null,
  };
}

/**
 * Assignment records are global resources and do not carry course ownership
 * in the frozen admin response. Resolve display context only from loaded
 * course structures; never infer a course from an assignment id or name.
 */
export function mergeAdminAssignmentOptions(
  assignments: AdminAssignmentOption[],
  courses: AdminCourse[]
): AdminAssignmentOption[] {
  const contexts = new Map<string, Map<string, string>>();

  for (const course of courses) {
    if (!course.id) continue;
    const courseLabel = course.title.trim() || course.id;
    for (const chapter of course.chapters) {
      for (const lesson of chapter.lessons) {
        if (!lesson.assignmentId) continue;
        const courseContexts = contexts.get(lesson.assignmentId) ?? new Map();
        courseContexts.set(course.id, courseLabel);
        contexts.set(lesson.assignmentId, courseContexts);
      }
    }
  }

  return assignments.map((assignment) => {
    const courseContexts = contexts.get(assignment.id);
    if (!courseContexts || courseContexts.size === 0) return assignment;

    const entries = [...courseContexts.entries()];
    if (entries.length === 1) {
      return {
        ...assignment,
        courseId: entries[0][0],
        courseTitle: entries[0][1],
      };
    }

    return {
      ...assignment,
      courseId: null,
      courseTitle: `多个课程（${entries.length}）`,
    };
  });
}

/**
 * Restrict assignment choices to lessons referenced by one loaded course.
 * Course ownership comes from the authorized course structure response, not
 * from optional assignment fields or an assignment ID convention.
 */
export function filterAdminAssignmentOptionsByCourse(
  assignments: AdminAssignmentOption[],
  courses: AdminCourse[],
  courseId: string | null
): AdminAssignmentOption[] {
  if (!courseId) return assignments;

  const assignmentIds = new Set<string>();
  for (const course of courses) {
    if (course.id !== courseId) continue;
    for (const chapter of course.chapters) {
      for (const lesson of chapter.lessons) {
        if (lesson.assignmentId) assignmentIds.add(lesson.assignmentId);
      }
    }
  }

  return assignments.filter((assignment) => assignmentIds.has(assignment.id));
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
    userId: stringValue(valueOf(item, 'userId', 'user_id')),
    userName: nullableString(valueOf(item, 'userName', 'user_name')),
    userEmail: nullableString(valueOf(item, 'userEmail', 'user_email')),
    attemptNo:
      typeof attemptNo === 'number' && Number.isInteger(attemptNo)
        ? attemptNo
        : 0,
    submittedAt: stringValue(valueOf(item, 'submittedAt', 'submitted_at')),
    contentHtml: stringValue(valueOf(item, 'contentHtml', 'content_html')),
    attachments,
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
    createdAt: stringValue(valueOf(item, 'createdAt', 'created_at')),
    invalidatedAt: nullableString(
      valueOf(item, 'invalidatedAt', 'invalidated_at')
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
