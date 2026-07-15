import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { ContactPageBlock } from '@/blocks/staraigc/contact-page';

export const Route = createFileRoute('/contact')({
  head: () =>
    staraigcHead(
      '/contact',
      '联系我们｜星枢 AI',
      '联系星枢 AI，咨询企业 AI 工作流、商业影像与 AIGC 培训。'
    ),
  component: ContactPageBlock,
});
