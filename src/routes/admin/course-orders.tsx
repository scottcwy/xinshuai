import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function CourseOrdersPage() {
  return (
    <AdminContractRoutePage
      title="线下课程订单"
      description="手工创建一人一课订单，并分离 pending、确认收款、取消和整单退款。"
      endpoint="/api/admin/course-orders"
      queryEndpoint="/api/admin/course-orders"
      fields="分页 items, total, user_id, course_id, amount_cents, status, access_days"
      errorCodes="400 VALIDATION_ERROR / 401 UNAUTHORIZED / 403 FORBIDDEN / 409 CONFLICT"
    />
  );
}

export const Route = createFileRoute('/admin/course-orders')({
  component: CourseOrdersPage,
});
