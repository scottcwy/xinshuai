import { createFileRoute } from '@tanstack/react-router';
import { ArrowLeft, Home, LockKeyhole } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { staraigcHead } from '@/lib/staraigc-meta';

export const Route = createFileRoute('/forbidden')({
  head: () =>
    staraigcHead(
      '/forbidden',
      '无权访问｜浮光AIGC',
      '当前账号没有访问此页面的权限。'
    ),
  component: ForbiddenPage,
});

function ForbiddenPage() {
  return (
    <main className="grid min-h-svh place-items-center bg-[#09060e] px-6 text-white">
      <section className="w-full max-w-lg text-center">
        <LockKeyhole
          aria-hidden="true"
          className="mx-auto size-10 text-[#f59e0b]"
        />
        <p className="mt-6 text-xs font-semibold tracking-[0.24em] text-white/45 uppercase">
          ACCESS RESTRICTED
        </p>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">无权访问</h1>
        <p className="mt-4 text-sm leading-7 text-white/60">
          当前账号没有访问此页面的权限。请返回可访问的工作区，或联系管理员开通权限。
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            href="/learn"
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-[#09060e]"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            返回学习中心
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-white/15 px-4 text-sm font-semibold text-white"
          >
            <Home aria-hidden="true" className="size-4" />
            返回首页
          </Link>
        </div>
      </section>
    </main>
  );
}
