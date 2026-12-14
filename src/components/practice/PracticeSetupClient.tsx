'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createSession } from '@/actions/sessions';
import { Alert, Button, Card, EmptyState, Field, Input, Segmented, Spinner } from '@/components/ui';
import { QUESTION_TYPE_LABEL, cn } from '@/lib/utils';
import type { PracticeMode, OrderMode, ProfilePrefs, QuestionType } from '@/types/domain';
import type { BankBrief } from '@/types/ui';

const TYPES: QuestionType[] = ['single', 'multiple', 'judge'];
const ALL_TYPES: QuestionType[] = ['single', 'multiple', 'judge', 'blank', 'short'];

export interface PracticeCounts {
  /** key: `${bankId}|${chapter}|${type}` */
  byChapterType: Record<string, number>;
  byBank: Record<string, number>;
  chaptersByBank: Record<string, string[]>;
}

function chartKey(bankId: string, chapter: string, type: string) {
  return `${bankId}|${chapter}|${type}`;
}

export function PracticeSetupClient({
  banks,
  counts,
  prefs,
}: {
  banks: BankBrief[];
  counts: PracticeCounts;
  prefs: ProfilePrefs;
}) {
  const router = useRouter();

  const [bankIds, setBankIds] = useState<string[]>(banks.length === 1 ? [banks[0].id] : []);
  const [chapters, setChapters] = useState<string[]>([]);
  const [types, setTypes] = useState<QuestionType[]>(TYPES);
  const [count, setCount] = useState(10);
  const [order, setOrder] = useState<OrderMode>(prefs.defaultOrder ?? 'random');
  const [mode, setMode] = useState<PracticeMode>(prefs.instantReveal ? 'instant' : 'exam');
  const [timed, setTimed] = useState(prefs.defaultTimer);
  const [minutes, setMinutes] = useState(prefs.defaultTimerMinutes || 30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const availableChapters = useMemo(() => {
    const set = new Set<string>();
    bankIds.forEach((bankId) => {
      (counts.chaptersByBank[bankId] ?? []).forEach((chapter) => set.add(chapter));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [bankIds, counts.chaptersByBank]);

  const available = useMemo(() => {
    let total = 0;
    bankIds.forEach((bankId) => {
      const knownChapters = counts.chaptersByBank[bankId] ?? [];
      const chapterList = chapters.length > 0 ? chapters : ['', ...knownChapters];
      const typeList = types.length > 0 ? types : ALL_TYPES;
      chapterList.forEach((chapter) => {
        typeList.forEach((type) => {
          total += counts.byChapterType[chartKey(bankId, chapter, type)] ?? 0;
        });
      });
    });
    return total;
  }, [bankIds, chapters, types, counts.byChapterType]);

  const insufficient = available < count;

  function toggleBank(id: string) {
    setBankIds((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      setChapters((selected) =>
        selected.filter((chapter) => next.some((bankId) => (counts.chaptersByBank[bankId] ?? []).includes(chapter)))
      );
      return next;
    });
  }

  function toggleChapter(chapter: string) {
    setChapters((current) =>
      current.includes(chapter) ? current.filter((item) => item !== chapter) : [...current, chapter]
    );
  }

  function toggleType(type: QuestionType) {
    setTypes((current) => (current.includes(type) ? current.filter((item) => item !== type) : [...current, type]));
  }

  async function handleStart() {
    if (bankIds.length === 0) {
      setError('请至少选择一个题库');
      return;
    }
    if (types.length === 0) {
      setError('请至少选择一种题型');
      return;
    }
    setBusy(true);
    setError(null);

    const result = await createSession({
      bankIds,
      chapters,
      types,
      count,
      order,
      mode,
      timeLimitMinutes: timed ? minutes : null,
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`/practice/run/?id=${result.sessionId}`);
  }

  if (banks.length === 0) {
    return (
      <Card>
        <EmptyState
          icon="📚"
          title="还没有可练习的题库"
          description="先建题库、上传资料，并把题目校对入库，就能组卷了。"
          action={
            <Link href="/upload" className="inline-flex min-h-touch items-center rounded-xl bg-blue-600 px-4 text-sm text-white">
              去上传资料
            </Link>
          }
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-[22px] font-semibold text-slate-900">组卷</h1>
        <p className="mt-1 text-sm text-slate-500">选择题库、章节、题量，随时开始</p>
      </header>

      <Card className="space-y-5 p-4">
        <div>
          <div className="mb-2 text-sm font-medium text-slate-700">题库（可多选）</div>
          <div className="flex flex-wrap gap-2">
            {banks.map((bank) => {
              const active = bankIds.includes(bank.id);
              const bankTotal = counts.byBank[bank.id] ?? 0;
              return (
                <button
                  key={bank.id}
                  type="button"
                  disabled={bankTotal === 0}
                  onClick={() => toggleBank(bank.id)}
                  className={cn(
                    'min-h-touch rounded-xl border px-3 text-sm transition-colors',
                    active
                      ? 'border-blue-500 bg-blue-50 font-medium text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600',
                    bankTotal === 0 && 'cursor-not-allowed opacity-40'
                  )}
                >
                  {bank.name}
                  <span className="ml-1 text-xs text-slate-400">{bankTotal}</span>
                </button>
              );
            })}
          </div>
        </div>

        {availableChapters.length > 0 ? (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">章节</span>
              <span className="text-xs text-slate-400">不选 = 全部章节</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {availableChapters.map((chapter) => (
                <button
                  key={chapter}
                  type="button"
                  onClick={() => toggleChapter(chapter)}
                  className={cn(
                    'min-h-9 rounded-lg border px-2.5 text-xs transition-colors',
                    chapters.includes(chapter)
                      ? 'border-blue-500 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600'
                  )}
                >
                  {chapter}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div>
          <div className="mb-2 text-sm font-medium text-slate-700">题型</div>
          <div className="flex flex-wrap gap-2">
            {ALL_TYPES.map((type) => {
              const active = types.includes(type);
              const isP1 = type === 'blank' || type === 'short';
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggleType(type)}
                  className={cn(
                    'min-h-touch rounded-xl border px-3 text-sm transition-colors',
                    active ? 'border-blue-500 bg-blue-50 font-medium text-blue-700' : 'border-slate-200 bg-white text-slate-600'
                  )}
                >
                  {QUESTION_TYPE_LABEL[type]}
                  {isP1 ? <span className="ml-1 text-xs text-slate-400">自评</span> : null}
                </button>
              );
            })}
          </div>
          {(types.includes('blank') || types.includes('short')) ? (
            <div className="mt-1.5 text-xs text-slate-500">填空 / 简答不自动判分，交卷后由你自己评对错</div>
          ) : null}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-slate-700">题量</span>
            <span className={insufficient ? 'text-xs text-rose-600' : 'text-xs text-slate-500'}>
              当前条件可用 {available} 题
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={1}
              max={200}
              value={count}
              onChange={(event) => setCount(Math.max(1, Math.min(200, Number(event.target.value) || 1)))}
              className="w-24"
            />
            <div className="flex gap-1.5">
              {[10, 20, 30, 50].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCount(preset)}
                  className={cn(
                    'h-9 rounded-lg border px-2.5 text-xs',
                    count === preset ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-600'
                  )}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="出题顺序">
            <Segmented
              value={order}
              onChange={setOrder}
              options={[
                { value: 'random', label: '随机' },
                { value: 'sequential', label: '按原顺序' },
              ]}
            />
          </Field>
          <Field label="答题模式">
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'instant', label: '即时看答案' },
                { value: 'exam', label: '交卷后看' },
              ]}
            />
          </Field>
        </div>

        <div className="rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-slate-800">限时</div>
              <div className="text-xs text-slate-500">到点自动交卷，避免拖太久</div>
            </div>
            <button
              type="button"
              onClick={() => setTimed((current) => !current)}
              className={cn(
                'relative h-7 w-12 rounded-full transition-colors',
                timed ? 'bg-blue-600' : 'bg-slate-300'
              )}
              aria-label="切换限时"
            >
              <span
                className={cn(
                  'absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all',
                  timed ? 'left-[22px]' : 'left-0.5'
                )}
              />
            </button>
          </div>
          {timed ? (
            <div className="mt-3 flex items-center gap-2">
              <Input
                type="number"
                min={1}
                max={600}
                value={minutes}
                onChange={(event) => setMinutes(Math.max(1, Math.min(600, Number(event.target.value) || 1)))}
                className="w-24"
              />
              <span className="text-sm text-slate-500">分钟</span>
            </div>
          ) : null}
        </div>

        {error ? <Alert tone="error">{error}</Alert> : null}
        {insufficient ? (
          <Alert tone="info">
            当前条件只有 {available} 道可用题目，把题量调到 {available} 以内，或者放宽题库 / 章节 / 题型。
          </Alert>
        ) : null}

        <Button full size="lg" onClick={handleStart} disabled={busy || insufficient || bankIds.length === 0}>
          {busy ? <Spinner className="border-white/40 border-t-white" /> : null}
          开始答题（{Math.min(count, available)} 题）
        </Button>
      </Card>
    </div>
  );
}
