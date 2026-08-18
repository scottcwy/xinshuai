export type AdminLearnerProgressStatus =
  | 'not_started'
  | 'learning'
  | 'completed'
  | 'review_pending';

export interface AdminLearnerProgress {
  userId: string;
  learnerName: string;
  learnerEmail: string;
  courseId: string;
  courseTitle: string;
  status: AdminLearnerProgressStatus;
  accessState: 'available' | 'historical';
  requiredLessons: number;
  completedRequiredLessons: number;
  pendingAssignments: number;
  courseWatchPercent: number | null;
  lastActivityAt: string | null;
}

export interface AdminLearnerLessonProgressItem {
  lessonId: string;
  title: string;
  isRequired: boolean;
  completed: boolean;
  completedAt: string | null;
  positionSeconds: number;
  durationSeconds: number | null;
  watchPercent: number | null;
  lastActivityAt: string | null;
  videoUpdatedAt: string | null;
  chapterId: string;
  chapterTitle: string;
}
