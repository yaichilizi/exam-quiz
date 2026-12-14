'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

const NAV = [
  { href: '/', label: '首页', icon: '🏠' },
  { href: '/upload', label: '上传', icon: '📤' },
  { href: '/bank', label: '题库', icon: '📚' },
  { href: '/mistakes', label: '错题', icon: '🔖' },
  { href: '/settings', label: '我的', icon: '⚙️' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '/';

  if (pathname.startsWith('/login')) {
    return <>{children}</>;
  }

  // 答题页沉浸模式：不放底部 Tab，避免误触
  const immersive = /^\/practice\/[0-9a-fA-F-]{8,}/.test(pathname);

  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  return (
    <div className="min-h-dvh bg-slate-50">
      {/* 桌面 / 平板：左侧导航 */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 border-r border-slate-200 bg-white md:flex md:flex-col">
        <Link href="/" className="flex items-center gap-2 px-5 py-5 text-lg font-semibold text-slate-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-base text-white">刷</span>
          期末刷题
        </Link>
        <nav className="flex flex-1 flex-col gap-1 px-3">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex min-h-touch items-center gap-3 rounded-xl px-3 text-[15px] transition-colors',
                isActive(item.href) ? 'bg-blue-50 font-medium text-blue-700' : 'text-slate-600 hover:bg-slate-50'
              )}
            >
              <span className="text-lg">{item.icon}</span>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="px-5 py-4 text-xs leading-relaxed text-slate-400">
          数据存在云端
          <br />
          手机 / 平板 / 电脑同步
        </div>
      </aside>

      <main className={cn('md:pl-60', immersive ? '' : 'pb-[76px] md:pb-0')}>
        <div className="mx-auto w-full max-w-[1100px] px-4 pt-4 md:px-6 md:pt-6">{children}</div>
      </main>

      {/* 移动端：底部 Tab */}
      {!immersive ? (
        <nav
          className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur md:hidden"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="flex">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px]',
                  isActive(item.href) ? 'text-blue-600 font-medium' : 'text-slate-500'
                )}
              >
                <span className="text-xl leading-none">{item.icon}</span>
                {item.label}
              </Link>
            ))}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
