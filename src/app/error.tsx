'use client';

import { useRouter } from 'next/navigation';

export default function GlobalErrorBoundary() {
  const router = useRouter();

  return (
    <div className="mx-auto max-w-md px-5 py-14">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-card">
        <h1 className="text-lg font-semibold text-slate-900">页面没能加载出来</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          如果你刚开始跑这个项目，最常见的原因是环境变量没配好。检查项目根目录的{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-[12px]">.env.local</code>：
        </p>
        <ul className="mt-3 space-y-1.5 text-sm text-slate-600">
          <li>· NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY 是否填了</li>
          <li>· 数据库迁移 supabase/migrations/0001_init.sql 是否执行过</li>
          <li>· 改完环境变量后是否重启了 npm run dev</li>
        </ul>
        <button
          type="button"
          onClick={() => router.refresh()}
          className="mt-5 min-h-touch w-full rounded-xl bg-blue-600 text-sm font-medium text-white"
        >
          重新加载
        </button>
      </div>
    </div>
  );
}
