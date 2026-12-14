'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { SessionClient } from '@/components/practice/SessionClient';
import { Card, Spinner } from '@/components/ui';
import { getBrowserUser } from '@/lib/client-auth';
import type {
  PlayQuestion,
  PracticeAnswer,
  PracticeMode,
  PracticeSession,
  QuestionSnapshot,
  SavedAnswerState,
  SessionQuestion,
} from '@/types/domain';

interface SessionPayload {
  sessionId: string;
  mode: PracticeMode;
  totalCount: number;
  questions: PlayQuestion[];
  savedAnswers: SavedAnswerState[];
  initialIndex: number;
  remainingSeconds: number | null;
}

export default function PracticeRunPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const sessionId = searchParams.get('id') ?? '';
  const [payload, setPayload] = useState<SessionPayload | null>(null);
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
          setError('这场测试不存在，或已被删除');
          return;
        }
        if (session.status === 'submitted') {
          router.replace(`/practice/run/result/?id=${session.id}`);
          return;
        }

        const [{ data: sqData }, { data: answerData }] = await Promise.all([
          supabase
            .from('practice_session_questions')
            .select('*')
            .eq('session_id', session.id)
            .order('position', { ascending: true }),
          supabase.from('practice_answers').select('*').eq('session_id', session.id),
        ]);

        const sqs = (sqData ?? []) as SessionQuestion[];
        if (sqs.length === 0) {
          setError('这场测试没有题目');
          return;
        }

        const answers = (answerData ?? []) as PracticeAnswer[];

        const questions: PlayQuestion[] = sqs.map((sq) => {
          const snapshot = sq.snapshot as QuestionSnapshot;
          const base: PlayQuestion = {
            position: sq.position,
            questionId: sq.question_id,
            type: snapshot.type,
            stem: snapshot.stem,
            options: snapshot.options ?? [],
            points: Number(sq.points ?? 1),
            chapter: snapshot.chapter,
            knowledgePoint: snapshot.knowledge_point,
            sourceFile: snapshot.source_file,
            sourcePage: snapshot.source_page,
          };

          // 即时模式才在答题端带上答案；考试模式交卷后再看
          if (session.mode === 'instant') {
            base.answer = snapshot.answer ?? [];
            base.explanation = snapshot.explanation ?? null;
          }
          return base;
        });

        const saved: SavedAnswerState[] = answers.map((answer) => ({
          position: answer.position,
          questionId: answer.question_id,
          userAnswer: (answer.user_answer ?? []) as string[],
          isCorrect: answer.is_correct,
          isFlagged: answer.is_flagged,
        }));

        const elapsedSeconds = Math.max(0, Math.round((Date.now() - new Date(session.started_at).getTime()) / 1000));
        const remainingSeconds =
          session.time_limit_seconds !== null ? Math.max(0, session.time_limit_seconds - elapsedSeconds) : null;

        if (!alive) return;
        setPayload({
          sessionId: session.id,
          mode: session.mode,
          totalCount: session.total_count,
          questions,
          savedAnswers: saved,
          initialIndex: Math.min(session.cursor_index, questions.length - 1),
          remainingSeconds,
        });
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : '加载失败');
      }
    })();

    return () => {
      alive = false;
    };
  }, [sessionId, router]);

  if (error) return <Card className="p-6 text-sm text-rose-600">{error}</Card>;

  if (!payload) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-slate-500">
        <Spinner className="mr-2" /> 正在加载试卷…
      </div>
    );
  }

  return (
    <SessionClient
      sessionId={payload.sessionId}
      mode={payload.mode}
      totalCount={payload.totalCount}
      questions={payload.questions}
      savedAnswers={payload.savedAnswers}
      initialIndex={payload.initialIndex}
      remainingSeconds={payload.remainingSeconds}
    />
  );
}
