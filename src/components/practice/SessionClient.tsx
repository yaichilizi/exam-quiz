'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { saveAnswer, setCursor, submitSession, toggleFlag } from '@/actions/sessions';
import { Alert, Badge, Button, Sheet, Spinner } from '@/components/ui';
import { QUESTION_TYPE_SHORT, cn, formatClock } from '@/lib/utils';
import type { PlayQuestion } from '@/types/domain';

interface SavedAnswerState {
  position: number;
  questionId: string;
  userAnswer: string[];
  isCorrect: boolean | null;
  isFlagged: boolean;
}

interface RevealState {
  isCorrect: boolean;
  correctAnswer: string[];
  explanation: string | null;
}

export function SessionClient({
  sessionId,
  mode,
  totalCount,
  questions,
  savedAnswers,
  initialIndex,
  remainingSeconds,
}: {
  sessionId: string;
  mode: 'instant' | 'exam';
  totalCount: number;
  questions: PlayQuestion[];
  savedAnswers: SavedAnswerState[];
  initialIndex: number;
  remainingSeconds: number | null;
}) {
  const router = useRouter();

  const [index, setIndex] = useState(Math.max(0, Math.min(initialIndex, questions.length - 1)));
  const [answers, setAnswers] = useState<Record<number, string[]>>(() => {
    const map: Record<number, string[]> = {};
    savedAnswers.forEach((item) => {
      if (item.userAnswer && item.userAnswer.length > 0) map[item.position] = item.userAnswer;
    });
    return map;
  });
  const [reveals, setReveals] = useState<Record<number, RevealState>>(() => {
    const map: Record<number, RevealState> = {};
    if (mode !== 'instant') return map;
    savedAnswers.forEach((item) => {
      if (item.isCorrect === null || item.isCorrect === undefined) return;
      const question = questions.find((q) => q.position === item.position);
      if (!question) return;
      map[item.position] = {
        isCorrect: item.isCorrect,
        correctAnswer: question.answer ?? [],
        explanation: question.explanation ?? null,
      };
    });
    return map;
  });
  const [committed, setCommitted] = useState<Record<number, boolean>>(() => {
    const map: Record<number, boolean> = {};
    savedAnswers.forEach((item) => {
      if ((item.userAnswer ?? []).length > 0) map[item.position] = true;
    });
    return map;
  });
  const [flags, setFlags] = useState<Record<number, boolean>>(() => {
    const map: Record<number, boolean> = {};
    savedAnswers.forEach((item) => {
      if (item.isFlagged) map[item.position] = true;
    });
    return map;
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(remainingSeconds);
  const [sheetOpen, setSheetOpen] = useState(false);

  const questionStartRef = useRef(Date.now());
  const autoSubmittedRef = useRef(false);

  const current = questions[index];
  const currentAnswer = answers[current?.position ?? -1] ?? [];
  const currentReveal = current ? reveals[current.position] : undefined;
  const isCommitted = current ? committed[current.position] : false;
  const isShort = current?.type === 'short';
  const isBlank = current?.type === 'blank';
  const isMultiple = current?.type === 'multiple';
  const locked = Boolean(currentReveal) || isCommitted;

  const answeredCount = useMemo(
    () => questions.filter((question) => (answers[question.position] ?? []).length > 0).length,
    [answers, questions]
  );

  const persist = useCallback(
    async (question: PlayQuestion, value: string[]) => {
      setSaving(true);
      setError(null);
      const elapsed = Date.now() - questionStartRef.current;
      const result = await saveAnswer({
        sessionId,
        position: question.position,
        questionId: question.questionId,
        userAnswer: value,
        elapsedMs: Math.min(elapsed, 86_400_000),
      });
      setSaving(false);

      if (!result.ok) {
        setError(`保存失败：${result.error}（答案还在本页，点重试或检查网络）`);
        return false;
      }

      setCommitted((prev) => ({ ...prev, [question.position]: true }));
      if (result.reveal) {
        setReveals((prev) => ({ ...prev, [question.position]: result.reveal! }));
      }
      return true;
    },
    [sessionId]
  );

  function chooseOption(key: string) {
    if (!current || currentReveal) return;

    if (current.type === 'single' || current.type === 'judge') {
      if (isCommitted) return;
      const next = [key];
      setAnswers((prev) => ({ ...prev, [current.position]: next }));
      void persist(current, next);
      return;
    }

    if (isCommitted) return;
    setAnswers((prev) => {
      const existing = prev[current.position] ?? [];
      const next = existing.includes(key) ? existing.filter((item) => item !== key) : [...existing, key];
      return { ...prev, [current.position]: next };
    });
  }

  async function confirmMultiple() {
    if (!current) return;
    const value = answers[current.position] ?? [];
    if (value.length === 0) {
      setError('至少选一个选项');
      return;
    }
    await persist(current, value);
  }

  async function commitBlank(value: string) {
    if (!current) return;
    const trimmed = value.trim();
    if (!trimmed) {
      setError('先写点内容再提交');
      return;
    }
    setAnswers((prev) => ({ ...prev, [current.position]: [trimmed] }));
    await persist(current, [trimmed]);
  }

  const goTo = useCallback(
    (nextIndex: number) => {
      const bounded = Math.max(0, Math.min(nextIndex, questions.length - 1));
      setIndex(bounded);
      setSheetOpen(false);
      setError(null);
      questionStartRef.current = Date.now();
      void setCursor(sessionId, bounded);
    },
    [questions.length, sessionId]
  );

  async function handleFlag() {
    if (!current) return;
    const next = !flags[current.position];
    setFlags((prev) => ({ ...prev, [current.position]: next }));
    await toggleFlag(sessionId, current.questionId, current.position, next);
  }

  const confirmArmedRef = useRef(false);

  const doSubmit = useCallback(
    async (skipConfirm: boolean) => {
      if (submitting) return;
      if (!skipConfirm) {
        if (!confirmArmedRef.current) {
          const unanswered = totalCount - answeredCount;
          setError(
            unanswered > 0
              ? `还有 ${unanswered} 题没作答，未答会记为错。确认交卷请再点一次「交卷」。`
              : '确认交卷请再点一次「交卷」。'
          );
          confirmArmedRef.current = true;
          window.setTimeout(() => {
            confirmArmedRef.current = false;
          }, 5000);
          return;
        }
        confirmArmedRef.current = false;
      }

      setSubmitting(true);
      setError(null);
      const result = await submitSession(sessionId);
      if (!result.ok) {
        setError(`交卷失败：${result.error}`);
        setSubmitting(false);
        return;
      }
      router.push(`/practice/run/result/?id=${sessionId}`);
    },
    [answeredCount, router, sessionId, submitting, totalCount]
  );

  // 计时：秒级递减；归零后由下面的 effect 自动交卷（只触发一次）
  useEffect(() => {
    if (remaining === null) return;
    const timer = window.setInterval(() => {
      setRemaining((currentRemaining) => (currentRemaining === null ? null : Math.max(0, currentRemaining - 1)));
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining === null]);

  useEffect(() => {
    if (remaining !== 0 || autoSubmittedRef.current) return;
    autoSubmittedRef.current = true;
    void doSubmit(true);
  }, [remaining, doSubmit]);

  if (!current) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-500">题目加载失败，请返回首页重试。</div>
    );
  }

  const isLast = index === questions.length - 1;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[860px] items-center gap-2 px-3 py-2.5">
          <Link href="/" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100" aria-label="退出">
            ✕
          </Link>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-medium text-slate-800">
                {index + 1} / {questions.length}
              </span>
              <span>·</span>
              <span>已答 {answeredCount}</span>
              <span>·</span>
              <span>{mode === 'instant' ? '即时模式' : '考试模式'}</span>
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-blue-600 transition-all"
                style={{ width: `${Math.round(((index + 1) / questions.length) * 100)}%` }}
              />
            </div>
          </div>

          {remaining !== null ? (
            <span
              className={cn(
                'shrink-0 rounded-lg px-2 py-1 text-xs font-medium tabular-nums',
                remaining <= 60 ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-600'
              )}
            >
              ⏱ {formatClock(remaining)}
            </span>
          ) : null}

          <button
            type="button"
            onClick={handleFlag}
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg',
              flags[current.position] ? 'bg-amber-50 text-amber-600' : 'text-slate-400 hover:bg-slate-100'
            )}
            aria-label="标记这道题"
          >
            {flags[current.position] ? '★' : '☆'}
          </button>

          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="flex h-9 shrink-0 items-center rounded-lg border border-slate-200 px-2 text-xs text-slate-600"
          >
            答题卡
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[860px] flex-1 px-4 py-4 pb-28">
        <div className="mb-2 flex items-center gap-1.5">
          <Badge tone="blue">{QUESTION_TYPE_SHORT[current.type]}</Badge>
          {current.chapter ? <Badge tone="violet">{current.chapter}</Badge> : null}
          {current.knowledgePoint ? <Badge tone="slate">{current.knowledgePoint}</Badge> : null}
          {saving ? <span className="text-xs text-slate-400">保存中…</span> : null}
        </div>

        <div className="whitespace-pre-wrap break-words text-[17px] font-medium leading-relaxed text-slate-900">
          {current.stem}
        </div>

        <div className="mt-4 space-y-2.5">
          {(current.type === 'single' || current.type === 'multiple' || current.type === 'judge') &&
            current.options.map((option) => {
              const selected = currentAnswer.includes(option.key);
              const isCorrectOption = currentReveal ? currentReveal.correctAnswer.includes(option.key) : false;
              const wrongPick = Boolean(currentReveal) && selected && !isCorrectOption;

              return (
                <button
                  key={option.key}
                  type="button"
                  disabled={locked}
                  onClick={() => chooseOption(option.key)}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors',
                    'min-h-touch',
                    currentReveal
                      ? isCorrectOption
                        ? 'border-emerald-300 bg-emerald-50'
                        : wrongPick
                          ? 'border-rose-300 bg-rose-50'
                          : 'border-slate-200 bg-white'
                      : selected
                        ? 'border-blue-500 bg-blue-50'
                        : 'border-slate-200 bg-white active:bg-slate-50'
                  )}
                >
                  <span
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                      currentReveal
                        ? isCorrectOption
                          ? 'bg-emerald-600 text-white'
                          : wrongPick
                            ? 'bg-rose-600 text-white'
                            : 'bg-slate-100 text-slate-600'
                        : selected
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                    )}
                  >
                    {option.key}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-800">
                    {option.text}
                  </span>
                  {currentReveal && isCorrectOption ? <span className="text-emerald-600">✓</span> : null}
                  {wrongPick ? <span className="text-rose-600">✗</span> : null}
                </button>
              );
            })}

          {isMultiple && !locked ? (
            <Button full variant="secondary" onClick={confirmMultiple} disabled={saving}>
              确认本题选择（{currentAnswer.length} 项）
            </Button>
          ) : null}

          {isBlank && !locked ? (
            <BlankInput onSubmit={commitBlank} disabled={saving} />
          ) : null}

          {isBlank && locked ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
              你的答案：<span className="font-medium">{currentAnswer.join(' ')}</span>
            </div>
          ) : null}

          {isShort && !locked ? (
            <ShortInput onSubmit={commitBlank} disabled={saving} />
          ) : null}

          {isShort && locked ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
              <div className="mb-1 text-xs text-slate-500">你的作答（交卷后自评）</div>
              <div className="whitespace-pre-wrap break-words">{currentAnswer[0] ?? ''}</div>
            </div>
          ) : null}
        </div>

        {currentReveal ? (
          <div
            className={cn(
              'mt-4 rounded-2xl border p-3.5',
              currentReveal.isCorrect ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'
            )}
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className={currentReveal.isCorrect ? 'text-emerald-700' : 'text-rose-700'}>
                {currentReveal.isCorrect ? '✓ 回答正确' : '✗ 回答错误'}
              </span>
              <span className="text-xs font-normal text-slate-600">
                正确答案：{currentReveal.correctAnswer.join('、') || '—'}
              </span>
            </div>
            <div className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">
              <span className="font-medium text-slate-600">解析：</span>
              {currentReveal.explanation?.trim() || '这道题还没有解析，可以在题库里补充。'}
            </div>
          </div>
        ) : null}

        {!currentReveal && (isBlank || isShort) && mode === 'instant' ? (
          <div className="mt-3 text-xs text-slate-500">
            {isShort ? '简答题交卷后统一自评，答题中不显示参考答案。' : '提交后会立刻告诉你对错。'}
          </div>
        ) : null}

        {error ? (
          <div className="mt-3">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}
      </main>

      <footer
        className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto flex w-full max-w-[860px] items-center gap-2 px-3 py-2.5">
          <Button variant="secondary" className="flex-1" disabled={index === 0} onClick={() => goTo(index - 1)}>
            上一题
          </Button>
          {isLast ? (
            <Button className="flex-[1.4]" onClick={() => doSubmit(false)} disabled={submitting}>
              {submitting ? <Spinner className="border-white/40 border-t-white" /> : null}
              交卷
            </Button>
          ) : (
            <Button className="flex-[1.4]" onClick={() => goTo(index + 1)}>
              下一题
            </Button>
          )}
        </div>
      </footer>

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="答题卡" description={`共 ${questions.length} 题，已答 ${answeredCount} 题`}>
        <div className="grid grid-cols-5 gap-2.5 sm:grid-cols-6">
          {questions.map((question, questionIndex) => {
            const answered = (answers[question.position] ?? []).length > 0;
            const flagged = flags[question.position];
            const active = questionIndex === index;
            return (
              <button
                key={question.questionId}
                type="button"
                onClick={() => goTo(questionIndex)}
                className={cn(
                  'relative flex h-11 items-center justify-center rounded-xl border text-sm font-medium',
                  active
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : answered
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-600'
                )}
              >
                {questionIndex + 1}
                {flagged ? <span className="absolute right-1 top-0.5 text-[10px] text-amber-500">★</span> : null}
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="inline-block h-3 w-3 rounded bg-emerald-100 ring-1 ring-emerald-200" />
              已答
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-3 w-3 rounded bg-white ring-1 ring-slate-200" />
              未答
            </span>
            <span className="flex items-center gap-1">
              <span className="text-amber-500">★</span>
              标记
            </span>
          </div>
          <Button size="sm" onClick={() => doSubmit(false)} disabled={submitting}>
            交卷
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

function BlankInput({ onSubmit, disabled }: { onSubmit: (value: string) => void; disabled?: boolean }) {
  const [value, setValue] = useState('');
  return (
    <div className="space-y-2">
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="填写答案"
        className="min-h-touch w-full rounded-xl border border-slate-200 px-3.5 text-base focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
      />
      <Button full variant="secondary" onClick={() => onSubmit(value)} disabled={disabled || !value.trim()}>
        提交本题
      </Button>
    </div>
  );
}

function ShortInput({ onSubmit, disabled }: { onSubmit: (value: string) => void; disabled?: boolean }) {
  const [value, setValue] = useState('');
  return (
    <div className="space-y-2">
      <textarea
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="写下你的答案（交卷后自评）"
        rows={5}
        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-base leading-relaxed focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
      />
      <Button full variant="secondary" onClick={() => onSubmit(value)} disabled={disabled || !value.trim()}>
        保存作答
      </Button>
    </div>
  );
}
