import { createFileRoute } from '@tanstack/react-router';

import { AssignmentFormPage } from '../../../-assignment-form';

function NewAssignmentPage() {
  const { courseId } = Route.useParams();
  return <AssignmentFormPage mode="create" courseId={courseId} />;
}

export const Route = createFileRoute(
  '/admin/courses/$courseId_/assignments/new'
)({
  component: NewAssignmentPage,
});
