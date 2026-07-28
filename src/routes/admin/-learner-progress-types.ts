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
  lastActivityAt: string | null;
}
