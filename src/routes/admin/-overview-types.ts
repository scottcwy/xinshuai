export interface AdminDashboardOverview {
  pendingReviews: number | null;
  unreadInquiries: number | null;
  failedMediaJobs: number | null;
  unresolvedAlerts: number | null;
  courses: {
    total: number;
    published: number;
    unpublished: number;
  } | null;
  learners: {
    total: number;
    activeLast30Days: number;
  } | null;
  orders: {
    total: number;
    pending: number;
  } | null;
}
