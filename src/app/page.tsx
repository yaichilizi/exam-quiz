'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CreateBankButton } from '@/components/bank/BankSheets';
import { Badge, Card, EmptyState, Spinner } from '@/components/ui';
import { formatDateTime, formatDuration } from '@/lib/utils';
import { ensureProfile, getBrowserUser } from '@/lib/client-auth';
import type { Bank, PracticeSession, Profile } from '@/types/domain';

interface HomeData {
  profile: Profile;
  banks: Bank[];
  counts: Record<string, number>;
  active: PracticeSession | null;
  recent: PracticeSession[];
  mistakes: number;
}

export default function HomePage() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const { supabase, user } = await getBrowserUser();
        if (!user) {
          window.location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/login/`);
          return;
        }

        const profile = await ensureProfile(supabase, user.id, user.email);

        const [bankRes, publishedRes, sessionRes, mistakeRes] = await Promise.all([
          supabase.from('banks').select('*').order('created_at', { ascending: true }),
          supabase.from('questions').select('bank_id').eq('status', 'published'),
          supabase.from('practice_sessions').select('*').order('created_at', { ascending: false }).limit(4),
          supabase
            .from('mistakes')
            .select('id', { count: 'exact', head: true })
            .is('removed_at', null)
            .eq('mastered', false),
        ]);

        const counts: Record<string, number> = {};
        ((publishedRes.data ?? []) as Array<{ bank_id: string }>).forEach((row) => {
          counts[row.bank_id] = (counts[row.bank_id] ?? 0) + 1;
        });

        const sessions = (sessionRes.data ?? []) as PracticeSession[];
        if (!alive) return;

        setData({
          profile,
          banks: (bankRes.data ?? []) as Bank[],
          counts,
          active: sessions.find((s) => s.status === 'in_progress') ?? null,
          recent: sessions.filter((s) => s.status === 'submitted').slice(0, 3),
          mistakes: mistakeRes.count ?? 0,
        });
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : '加载失败');
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return (
      <Card className="p-6 text-sm text-rose-600">
        {error}
        <div className="mt-2 text-xs text-slate-500">如果是环境变量缺失，请检查部署配置。</div>
      </Card>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500">
        <Spinner className="mr-2" /> 正在加载题库…
      </div>
    );
  }

  const { profile, banks, counts, active, recent, mistakes } = data;
  const totalQuestions = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const bankNameById = new Map(banks.map((bank) => [bank.id, bank.name]));
  const greeting = profile.display_name ? `${profile.display_name}，` : '';

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold leading-tight text-slate-900">期末刷题</h1>
          <p className="mt-1 text-sm text-slate-500">
            {greeting}
            {totalQuestions > 0
              ? `已入库 ${totalQuestions} 道题，错题 ${mistakes} 道`
              : '先建一个题库，再上传复习资料'}
          </p>
        </div>
        <Link
          href="/settings"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-lg shadow-sm ring-1 ring-slate-200"
        >
          {profile.display_name?.slice(0, 1) ?? '我'}
        </Link>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Link href="/practice" className="block">
          <Card className="flex h-full flex-col justify-between p-4 transition-colors hover:border-blue-200">
            <div className="text-2xl">✍️</div>
            <div>
              <div className="mt-3 text-sm font-medium text-slate-900">开始测试</div>
              <div className="text-xs text-slate-500">选题库、章节、题量</div>
            </div>
          </Card>
        </Link>
        <Link href="/upload" className="block">
          <Card className="flex h-full flex-col justify-between p-4 transition-colors hover:border-blue-200">
            <div className="text-2xl">📤</div>
            <div>
              <div className="mt-3 text-sm font-medium text-slate-900">上传资料</div>
              <div className="text-xs text-slate-500">截图 / Word / PDF</div>
            </div>
          </Card>
        </Link>
        <Link href="/mistakes" className="block">
          <Card className="flex h-full flex-col justify-between p-4 transition-colors hover:border-blue-200">
            <div className="flex items-center gap-2">
              <span className="text-2xl">🔖</span>
              {mistakes ? <Badge tone="rose">{mistakes}</Badge> : null}
            </div>
            <div>
              <div className="mt-3 text-sm font-medium text-slate-900">错题本</div>
              <div className="text-xs text-slate-500">重做、移除、标记掌握</div>
            </div>
          </Card>
        </Link>
        <Link href="/bank" className="block">
          <Card className="flex h-full flex-col justify-between p-4 transition-colors hover:border-blue-200">
            <div className="text-2xl">📚</div>
            <div>
              <div className="mt-3 text-sm font-medium text-slate-900">题库管理</div>
              <div className="text-xs text-slate-500">{banks.length} 个题库</div>
            </div>
          </Card>
        </Link>
      </div>

      {active ? (
        <Card className="flex items-center justify-between gap-3 border-blue-200 bg-blue-50/60 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <Badge tone="blue">未完成</Badge>
              {bankNameById.get(active.bank_id ?? '') ?? '混合题库'}
            </div>
            <div className="mt-1 text-xs text-slate-600">
              已答到第 {active.cursor_index + 1} 题 / 共 {active.total_count} 题 ·{' '}
              {formatDateTime(active.started_at)}
            </div>
          </div>
          <Link
            href={`/practice/run/?id=${active.id}`}
            className="flex min-h-touch shrink-0 items-center rounded-xl bg-blue-600 px-4 text-sm font-medium text-white"
          >
            继续
          </Link>
        </Card>
      ) : null}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">我的题库</h2>
          <CreateBankButton label="+ 新建" variant="ghost" />
        </div>

        {banks.length === 0 ? (
          <Card>
            <EmptyState
              icon="📚"
              title="还没有题库"
              description="建一个「审计学」题库，然后上传截图、Word 或 PDF，系统会识别题干、选项和答案。"
              action={<CreateBankButton label="创建第一个题库" />}
            />
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {banks.map((bank) => (
              <Link key={bank.id} href={`/bank/?bankId=${bank.id}`} className="block">
                <Card className="h-full p-4 transition-colors hover:border-blue-200">
                  <div className="flex items-start gap-3">
                    <span
                      className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-semibold text-white"
                      style={{ backgroundColor: bank.color }}
                    >
                      {bank.name.slice(0, 2)}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900">{bank.name}</div>
                      <div className="mt-0.5 truncate text-xs text-slate-500">{bank.subject ?? '未设置科目'}</div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                    <span>{counts[bank.id] ?? 0} 道题</span>
                    <span className="text-blue-600">管理 →</span>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>

      {recent.length > 0 ? (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">最近测试</h2>
            <Link href="/practice" className="text-sm text-blue-600">
              再来一次
            </Link>
          </div>
          <div className="space-y-2">
            {recent.map((session) => {
              const accuracy =
                session.total_count > 0 ? Math.round((session.correct_count / session.total_count) * 100) : 0;
              return (
                <Link key={session.id} href={`/practice/run/result/?id=${session.id}`} className="block">
                  <Card className="flex items-center justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-900">
                        {bankNameById.get(session.bank_id ?? '') ?? session.title}
                        <span className="ml-2 text-xs font-normal text-slate-400">
                          {session.mode === 'exam' ? '考试模式' : '即时模式'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {formatDateTime(session.created_at)} · 用时 {formatDuration(session.duration_seconds)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-semibold text-slate-900">
                        {session.score} / {session.max_score || session.total_count}
                      </div>
                      <div className="text-xs text-slate-500">正确率 {accuracy}%</div>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
