import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { AcademyCoursePageBlock } from '@/blocks/staraigc/academy-course-page';

export const Route = createFileRoute('/academy/$courseId')({
  head: () =>
    staraigcHead(
      '/academy',
      '课程详情｜浮光AIGC',
      '查看浮光AIGC学院已发布课程的介绍和课程目录。'
    ),
  component: () => (
    <AcademyCoursePageBlock courseId={Route.useParams().courseId} />
  ),
});
