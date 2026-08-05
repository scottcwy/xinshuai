import { createFileRoute, Outlet } from '@tanstack/react-router';

/**
 * Layout wrapper for the assignment pages: the list lives in
 * ./assignments/index.tsx and the child pages (/new, /$assignmentId/edit,
 * /$assignmentId/versions/$versionId) mount through this outlet instead of
 * stacking on top of the list.
 */
function CourseAssignmentsLayout() {
  return <Outlet />;
}

export const Route = createFileRoute('/admin/courses/$courseId_/assignments')({
  component: CourseAssignmentsLayout,
});
