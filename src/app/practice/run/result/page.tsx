'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { SelfAssess } from '@/components/practice/SelfAssess';
import { Badge, Card, Spinner } from '@/components/ui';
import { QUESTION_TYPE_LABEL, cn, formatDateTime, formatDuration } from '@/lib/utils';
import { getBrowserUser } from '@/lib/client-auth';
import type { Bank, PracticeAnswer, PracticeSession, QuestionSnapshot, SessionQuestion } from '@/types/domain';

interface ResultData {
  session: PracticeSession;
  sqs: SessionQuestion[];
  answers: PracticeAnswer[];
  bankName: string;
}

export default function ResultPage() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('id') ?? '';
  const [data, setData] = useState<ResultData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        if (!sessionId) {
          setError('缺少测试 id');
          return;
        }

        const { supabase, user } = await getBrowserUser();
        if (!user) {
          window.location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/login/`);
          return;
        }

        const { data: sessionData } = await supabase
          .from('practice_sessions')
          .select('*')
          .eq('id', sessionId)
          .maybeSingle();

        const session = (sessionData ?? null) as PracticeSession | null;
        if (!session) {
          setError('这场测试不存在');
          return;
        }

        const [{ data: sqData }, { data: answerData }, { data: bankData }] = await Promise.all([
          supabase
            .from('practice_session_questions')
            .select('*')
            .eq('session_id', session.id)
            .order('position', { ascending: true }),
          supabase.from('practice_answers').select('*').eq('session_id', session.id),
          session.bank_id
            ? supabase.from('banks').select('id, name').eq('id', session.bank_id).maybeSingle()
            : Promise.resolve({ data: null }),
        ]);

        if (!alive) return;
        setData({
          session,
          sqs: (sqData ?? []) as SessionQuestion[],
          answers: (answerData ?? []) as PracticeAnswer[],
          bankName: ((bankData ?? null) as Bank | null)?.name ?? '混合题库',
        });
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : '加载失败');
      }
    })();

    return () => {
      alive = false;
    };
  }, [sessionId]);

  if (error) return <Card className="p-6 text-sm text-rose-600">{error}</Card>;

  if (!data) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-slate-500">
        <Spinner className="mr-2" /> 正在加载报告…
      </div>
    );
  }

  const { session, sqs, answers, bankName } = data;
  const answerMap = new Map<string, PracticeAnswer>(answers.map((answer) => [answer.question_id, answer]));
  const total = sqs.length;
  const accuracy = total > 0 ? Math.round((session.correct_count / total) * 100) : 0;

  const wrongQuestions = sqs.filter((sq) => answerMap.get(sq.question_id)?.is_correct === false);

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-slate-900">交卷报告</h1>
          <p className="mt-1 text-sm text-slate-500">
            {bankName} · {session.mode === 'exam' ? '考试模式' : '即时模式'} · {formatDateTime(session.submitted_at)}
          </p>
        </div>
        <Link href="/" className="text-sm text-blue-600">
          回首页
        </Link>
      </header>

      <Card className="p-5">
        <div className="flex items-center gap-5">
          <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-full bg-blue-50">
            <div className="text-2xl font-semibold text-blue-700">
              {session.score}
              <span className="text-sm font-normal text-slate-500">/{session.max_score || total}</span>
            </div>
            <div className="text-xs text-slate-500">得分</div>
          </div>

          <div className="grid flex-1 grid-cols-2 gap-y-3 text-sm sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">正确率</div>
              <div className="mt-0.5 font-semibold text-slate-900">{accuracy}%</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">答对</div>
              <div className="mt-0.5 font-semibold text-emerald-700">{session.correct_count}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">答错</div>
              <div className="mt-0.5 font-semibold text-rose-600">{session.wrong_count}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">用时</div>
              <div className="mt-0.5 font-semibold text-slate-900">{formatDuration(session.duration_seconds)}</div>
            </div>
          </div>
        </div>

        {session.wrong_count > 0 ? (
          <div className="mt-4 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
            这 {session.wrong_count} 道错题已自动加入错题本，可以专门重做一遍。
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            href="/practice"
            className="flex min-h-touch flex-1 items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-medium text-white"
          >
            再练一次
          </Link>
          {wrongQuestions.length > 0 ? (
            <Link
              href="/mistakes"
              className="flex min-h-touch flex-1 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700"
            >
              去错题本（{wrongQuestions.length}）
            </Link>
          ) : null}
        </div>
      </Card>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-slate-900">逐题回顾</h2>

        {sqs.map((sq, index) => {
          const snapshot = sq.snapshot as QuestionSnapshot;
          const answer = answerMap.get(sq.question_id);
          const userAnswer = (answer?.user_answer ?? []) as string[];
          const status = answer?.is_correct;

          return (
            <Card key={sq.id} className="p-3.5">
              <div className="flex items-start gap-2">
                <span
                  className={cn(
                    'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                    status === true
                      ? 'bg-emerald-100 text-emerald-700'
                      : status === false
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-amber-100 text-amber-700'
                  )}
                >
                  {index + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    <Badge tone="blue">{QUESTION_TYPE_LABEL[snapshot.type]}</Badge>
                    {snapshot.chapter ? <Badge tone="violet">{snapshot.chapter}</Badge> : null}
                    {status === true ? <Badge tone="green">答对</Badge> : null}
                    {status === false ? <Badge tone="rose">答错</Badge> : null}
                    {status === null || status === undefined ? <Badge tone="amber">待自评</Badge> : null}
                  </div>

                  <div className="whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-slate-900">
                    {snapshot.stem}
                  </div>

                  {snapshot.options.length > 0 ? (
                    <div className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                      {snapshot.options.map((option) => {
                        const isCorrect = (snapshot.answer ?? []).includes(option.key);
                        const picked = userAnswer.includes(option.key);
                        return (
                          <div
                            key={option.key}
                            className={cn(
                              'rounded px-1.5 py-0.5',
                              isCorrect
                                ? 'bg-emerald-50 text-emerald-700'
                                : picked
                                  ? 'bg-rose-50 text-rose-700'
                                  : ''
                            )}
                          >
                            <span className="font-medium">{option.key}.</span> {option.text}
                            {isCorrect ? ' ✓' : ''}
                            {picked && !isCorrect ? ' （你选的）' : ''}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  <div className="mt-2 space-y-1 text-xs">
                    <div className="text-slate-500">
                      你的答案：
                      <span className={cn('font-medium', status === false ? 'text-rose-600' : 'text-slate-800')}>
                        {userAnswer.join('、') || '未作答'}
                      </span>
                    </div>
                    <div className="text-slate-500">
                      正确答案：
                      <span className="font-medium text-emerald-700">{(snapshot.answer ?? []).join('、') || '—'}</span>
                    </div>
                    {(snapshot.type === 'short' || snapshot.type === 'blank') && (snapshot.answer ?? []).length > 0 ? (
                      <div className="whitespace-pre-wrap break-words text-slate-500">
                        参考答案：<span className="text-slate-700">{(snapshot.answer ?? []).join('；')}</span>
                      </div>
                    ) : null}
                    {snapshot.explanation ? (
                      <div className="whitespace-pre-wrap break-words text-slate-600">
                        解析：{snapshot.explanation}
                      </div>
                    ) : null}
                  </div>

                  {snapshot.type === 'short' ? (
                    <div className="mt-2.5">
                      <SelfAssess sessionId={session.id} questionId={sq.question_id} current={status ?? null} />
                    </div>
                  ) : null}
                </div>
              </div>
            </Card>
          );
        })}
      </section>
    </div>
  );
}
