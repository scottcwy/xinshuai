import { createFileRoute } from '@tanstack/react-router';

import { respErr } from '@/lib/resp';

async function POST() {
  return respErr(
    'LEGACY_UPLOAD_DISABLED',
    '旧图片上传接口已停用，请使用安全媒体上传接口',
    {
      headers: {
        'Cache-Control': 'no-store',
        Sunset: 'true',
      },
    }
  );
}

export const Route = createFileRoute('/api/storage/upload-image')({
  server: {
    handlers: { POST },
  },
});
