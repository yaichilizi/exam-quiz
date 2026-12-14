'use server';

import { revalidatePath } from 'next/cache';
import { requireUser, type ServerSupabase } from '@/lib/auth';
import { gradeQuestion } from '@/lib/grading';
import { practiceConfigSchema, saveAnswerSchema } from '@/lib/validation';
import type { ActionResult, CreateSessionResult, SaveAnswerResult } from '@/actions/types';
import type {
  PracticeAnswer,
  PracticeSession,
  Question,
  QuestionSnapshot,
  SessionQuestion,
} from '@/types/domain';

function shuffled<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function snapshotOf(question: Question): QuestionSnapshot {
  return {
    type: question.type,
    stem: question.stem,
    options: question.options ?? [],
    answer: question.answer ?? [],
    explanation: question.explanation,
    chapter: question.chapter,
    knowledge_point: question.knowledge_point,
    difficulty: question.difficulty,
    source_file: question.source_file,
    source_page: question.source_page,
  };
}

async function bumpMistake(
  supabase: ServerSupabase,
  userId: string,
  questionId: string,
  bankId: string | null,
  knowledgePoint: string | null
) {
  if (!bankId) return;

  const { data: existing } = await supabase
    .from('mistakes')
    .select('id, wrong_count')
    .eq('user_id', userId)
    .eq('question_id', questionId)
    .maybeSingle();

  if (existing) {
    await supabase
      .from('mistakes')
      .update({
        wrong_count: Number((existing as { wrong_count: number }).wrong_count ?? 0) + 1,
        last_wrong_at: new Date().toISOString(),
        bank_id: bankId,
        knowledge_point: knowledgePoint,
        removed_at: null,
      })
      .eq('id', (existing as { id: string }).id);
    return;
  }

  await supabase.from('mistakes').insert({
    user_id: userId,
    question_id: questionId,
    bank_id: bankId,
    knowledge_point: knowledgePoint,
  });
}

/** 组卷：按条件抽题 → 建 session → 固化题目快照 */
export async function createSession(input: unknown): Promise<CreateSessionResult> {
  const { supabase, user } = await requireUser();

  const parsed = practiceConfigSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? '组卷参数有误' };
  }
  const config = parsed.data;

  let query = supabase
    .from('questions')
    .select('*')
    .eq('status', 'published')
    .in('bank_id', config.bankIds);

  if (config.chapters.length > 0) query = query.in('chapter', config.chapters);
  if (config.types.length > 0) query = query.in('type', config.types);

  const { data, error } = await query.limit(2000);
  if (error) return { ok: false, error: error.message };

  const rows = (data ?? []) as Question[];
  if (rows.length === 0) {
    return { ok: false, error: '当前筛选条件下没有已入库的题目，请先上传并校对入库，或放宽条件' };
  }
  if (rows.length < config.count) {
    return {
      ok: false,
      error: `当前条件只有 ${rows.length} 道可用题目，请把题量改成 ${rows.length} 或放宽筛选条件`,
    };
  }

  const picked =
    config.order === 'random'
      ? shuffled(rows).slice(0, config.count)
      : rows
          .slice()
          .sort((a, b) => (a.ord === b.ord ? a.created_at.localeCompare(b.created_at) : a.ord - b.ord))
          .slice(0, config.count);

  const { data: sessionRow, error: sessionError } = await supabase
    .from('practice_sessions')
    .insert({
      user_id: user.id,
      bank_id: config.bankIds.length === 1 ? config.bankIds[0] : null,
      title: config.mode === 'exam' ? '模拟测试' : '练习',
      config,
      mode: config.mode,
      order_mode: config.order,
      total_count: picked.length,
      max_score: picked.length,
      time_limit_seconds: config.timeLimitMinutes ? config.timeLimitMinutes * 60 : null,
    })
    .select('id')
    .single();

  if (sessionError) return { ok: false, error: sessionError.message };
  const sessionId = (sessionRow as { id: string }).id;

  const { error: insertError } = await supabase.from('practice_session_questions').insert(
    picked.map((question, index) => ({
      session_id: sessionId,
      user_id: user.id,
      question_id: question.id,
      position: index,
      snapshot: snapshotOf(question),
      points: 1,
    }))
  );

  if (insertError) return { ok: false, error: insertError.message };

  revalidatePath('/');
  revalidatePath('/practice');
  return { ok: true, sessionId };
}

async function loadSession(supabase: ServerSupabase, sessionId: string) {
  const { data } = await supabase.from('practice_sessions').select('*').eq('id', sessionId).maybeSingle();
  return (data ?? null) as PracticeSession | null;
}

/** 保存单题作答：即时模式顺手判分并返回答案与解析 */
export async function saveAnswer(input: unknown): Promise<SaveAnswerResult> {
  const { supabase, user } = await requireUser();

  const parsed = saveAnswerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: '作答数据有误' };
  const payload = parsed.data;

  const session = await loadSession(supabase, payload.sessionId);
  if (!session) return { ok: false, error: '找不到这次练习' };
  if (session.status !== 'in_progress') return { ok: false, error: '这次练习已经交卷，不能再作答' };

  const { data: sqData } = await supabase
    .from('practice_session_questions')
    .select('*')
    .eq('session_id', payload.sessionId)
    .eq('position', payload.position)
    .maybeSingle();

  const sq = (sqData ?? null) as SessionQuestion | null;
  if (!sq) return { ok: false, error: '题目位置不匹配，请刷新页面' };
  if (sq.question_id !== payload.questionId) return { ok: false, error: '题目已变化，请刷新页面' };

  const snapshot = sq.snapshot as QuestionSnapshot;
  const savedAt = new Date().toISOString();

  const { error } = await supabase.from('practice_answers').upsert(
    {
      session_id: payload.sessionId,
      user_id: user.id,
      question_id: payload.questionId,
      position: payload.position,
      user_answer: payload.userAnswer,
      elapsed_ms: payload.elapsedMs,
      answered_at: savedAt,
      is_correct: null,
      points_earned: 0,
    },
    { onConflict: 'session_id,question_id' }
  );

  if (error) return { ok: false, error: error.message };

  await supabase
    .from('practice_sessions')
    .update({ cursor_index: payload.position })
    .eq('id', payload.sessionId);

  if (session.mode === 'instant' && snapshot.type !== 'short') {
    const graded = gradeQuestion(
      snapshot.type,
      snapshot.answer ?? [],
      payload.userAnswer,
      Number(sq.points)
    );

    await supabase
      .from('practice_answers')
      .update({ is_correct: graded.isCorrect, points_earned: graded.earned })
      .eq('session_id', payload.sessionId)
      .eq('question_id', payload.questionId);

    return {
      ok: true,
      savedAt,
      reveal: {
        isCorrect: graded.isCorrect ?? false,
        correctAnswer: snapshot.answer ?? [],
        explanation: snapshot.explanation ?? null,
      },
    };
  }

  return { ok: true, savedAt };
}

export async function setCursor(sessionId: string, index: number): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const { error } = await supabase
    .from('practice_sessions')
    .update({ cursor_index: Math.max(0, index) })
    .eq('id', sessionId)
    .eq('status', 'in_progress');
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function toggleFlag(
  sessionId: string,
  questionId: string,
  position: number,
  flagged: boolean
): Promise<ActionResult> {
  const { supabase, user } = await requireUser();

  const { error } = await supabase.from('practice_answers').upsert(
    {
      session_id: sessionId,
      user_id: user.id,
      question_id: questionId,
      position,
      is_flagged: flagged,
    },
    { onConflict: 'session_id,question_id' }
  );

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** 交卷：逐题服务端判分、错题入错题本、写回 session 汇总 */
export async function submitSession(sessionId: string): Promise<ActionResult> {
  const { supabase, user } = await requireUser();

  const session = await loadSession(supabase, sessionId);
  if (!session) return { ok: false, error: '找不到这次练习' };
  if (session.status === 'submitted') return { ok: true };

  const { data: sqData } = await supabase
    .from('practice_session_questions')
    .select('*')
    .eq('session_id', sessionId)
    .order('position', { ascending: true });
  const sqs = (sqData ?? []) as SessionQuestion[];

  const { data: ansData } = await supabase
    .from('practice_answers')
    .select('*')
    .eq('session_id', sessionId);
  const answers = new Map<string, PracticeAnswer>(
    ((ansData ?? []) as PracticeAnswer[]).map((a) => [a.question_id, a])
  );

  const { data: qData } = await supabase
    .from('questions')
    .select('id, bank_id')
    .in(
      'id',
      sqs.map((sq) => sq.question_id)
    );
  const bankMap = new Map<string, string>(
    ((qData ?? []) as Array<{ id: string; bank_id: string }>).map((q) => [q.id, q.bank_id])
  );

  let score = 0;
  let maxScore = 0;
  let correctCount = 0;
  let wrongCount = 0;

  for (const sq of sqs) {
    const snapshot = sq.snapshot as QuestionSnapshot;
    const existing = answers.get(sq.question_id);
    const userAnswer = (existing?.user_answer ?? []) as string[];
    const points = Number(sq.points ?? 1);
    maxScore += points;

    const graded = gradeQuestion(snapshot.type, snapshot.answer ?? [], userAnswer, points);
    let isCorrect: boolean | null = graded.isCorrect;
    let earned = graded.earned;

    if (snapshot.type === 'short') {
      const self = existing?.is_correct;
      if (self === true) {
        isCorrect = true;
        earned = points;
      } else if (self === false) {
        isCorrect = false;
        earned = 0;
      } else {
        isCorrect = null;
        earned = 0;
      }
    }

    if (isCorrect === true) correctCount += 1;
    if (isCorrect === false) wrongCount += 1;
    score += earned;

    await supabase.from('practice_answers').upsert(
      {
        session_id: sessionId,
        user_id: user.id,
        question_id: sq.question_id,
        position: sq.position,
        user_answer: userAnswer,
        is_correct: isCorrect,
        points_earned: earned,
      },
      { onConflict: 'session_id,question_id' }
    );

    if (isCorrect === false) {
      await bumpMistake(
        supabase,
        user.id,
        sq.question_id,
        bankMap.get(sq.question_id) ?? session.bank_id,
        snapshot.knowledge_point ?? null
      );
    }
  }

  const startedAt = new Date(session.started_at).getTime();
  const durationSeconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));

  const { error } = await supabase
    .from('practice_sessions')
    .update({
      status: 'submitted',
      submitted_at: new Date().toISOString(),
      duration_seconds: durationSeconds,
      score,
      max_score: maxScore,
      correct_count: correctCount,
      wrong_count: wrongCount,
    })
    .eq('id', sessionId);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/');
  revalidatePath('/mistakes');
  revalidatePath(`/practice/${sessionId}`);
  revalidatePath(`/practice/${sessionId}/result`);
  return { ok: true };
}

/** 简答自评：改完重算整场汇总 */
export async function selfAssess(
  sessionId: string,
  questionId: string,
  isCorrect: boolean
): Promise<ActionResult> {
  const { supabase } = await requireUser();

  const { error } = await supabase
    .from('practice_answers')
    .update({ is_correct: isCorrect })
    .eq('session_id', sessionId)
    .eq('question_id', questionId);

  if (error) return { ok: false, error: error.message };

  const { data: sqData } = await supabase
    .from('practice_session_questions')
    .select('*')
    .eq('session_id', sessionId);
  const sqs = (sqData ?? []) as SessionQuestion[];

  const { data: ansData } = await supabase.from('practice_answers').select('*').eq('session_id', sessionId);
  const answers = ((ansData ?? []) as PracticeAnswer[]).map((a) => ({ ...a }));

  let score = 0;
  let maxScore = 0;
  let correctCount = 0;
  let wrongCount = 0;

  for (const sq of sqs) {
    const points = Number(sq.points ?? 1);
    maxScore += points;
    const answer = answers.find((a) => a.question_id === sq.question_id);
    const isCorrect = answer?.is_correct ?? null;

    let earned = 0;
    if (isCorrect === true) {
      earned = points;
      correctCount += 1;
    } else if (isCorrect === false) {
      wrongCount += 1;
    }
    score += earned;

    const { error: updateError } = await supabase
      .from('practice_answers')
      .update({ points_earned: earned })
      .eq('session_id', sessionId)
      .eq('question_id', sq.question_id);
    if (updateError) return { ok: false, error: updateError.message };
  }

  await supabase
    .from('practice_sessions')
    .update({ score, max_score: maxScore, correct_count: correctCount, wrong_count: wrongCount })
    .eq('id', sessionId);

  revalidatePath(`/practice/${sessionId}/result`);
  return { ok: true };
}
