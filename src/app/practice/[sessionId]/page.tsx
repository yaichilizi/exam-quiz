import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { SessionClient } from '@/components/practice/SessionClient';
import type { PlayQuestion, PracticeAnswer, PracticeSession, QuestionSnapshot, SessionQuestion } from '@/types/domain';

export const dynamic = 'force-dynamic';

export default async function PracticeSessionPage({ params }: { params: { sessionId: string } }) {
  const { supabase } = await requireUser();

  const { data: sessionData } = await supabase
    .from('practice_sessions')
    .select('*')
    .eq('id', params.sessionId)
    .maybeSingle();

  const session = (sessionData ?? null) as PracticeSession | null;
  if (!session) notFound();
  if (session.status === 'submitted') redirect(`/practice/${session.id}/result`);

  const [{ data: sqData }, { data: answerData }] = await Promise.all([
    supabase
      .from('practice_session_questions')
      .select('*')
      .eq('session_id', session.id)
      .order('position', { ascending: true }),
    supabase.from('practice_answers').select('*').eq('session_id', session.id),
  ]);

  const sqs = (sqData ?? []) as SessionQuestion[];
  if (sqs.length === 0) notFound();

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

    // 考试模式绝不下发答案，避免前端被改分或提前泄题
    if (session.mode === 'instant') {
      base.answer = snapshot.answer ?? [];
      base.explanation = snapshot.explanation ?? null;
    }
    return base;
  });

  const saved = answers.map((answer) => ({
    position: answer.position,
    questionId: answer.question_id,
    userAnswer: (answer.user_answer ?? []) as string[],
    isCorrect: answer.is_correct,
    isFlagged: answer.is_flagged,
  }));

  const elapsedSeconds = Math.max(0, Math.round((Date.now() - new Date(session.started_at).getTime()) / 1000));
  const remainingSeconds =
    session.time_limit_seconds !== null ? Math.max(0, session.time_limit_seconds - elapsedSeconds) : null;

  return (
    <SessionClient
      sessionId={session.id}
      mode={session.mode}
      totalCount={session.total_count}
      questions={questions}
      savedAnswers={saved}
      initialIndex={Math.min(session.cursor_index, questions.length - 1)}
      remainingSeconds={remainingSeconds}
    />
  );
}
