import { createFileRoute } from '@tanstack/react-router';

import { AcademyPageBlock } from '@/blocks/staraigc/academy-page';

export const Route = createFileRoute('/academy/')({
  component: AcademyPageBlock,
});
