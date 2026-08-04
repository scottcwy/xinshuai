import { createFileRoute } from '@tanstack/react-router';

import { AssignmentFormPage } from '../../../../-assignment-form';

function EditAssignmentPage() {
  const { courseId, assignmentId } = Route.useParams();
  return (
    <AssignmentFormPage
      mode="edit"
      courseId={courseId}
      assignmentId={assignmentId}
    />
  );
}

export const Route = createFileRoute(
  '/admin/courses/$courseId_/assignments/$assignmentId/edit'
)({
  component: EditAssignmentPage,
});
