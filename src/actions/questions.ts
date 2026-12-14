'use server';

import { revalidatePath } from 'next/cache';
import { requireUser, type ServerSupabase } from '@/lib/auth';
import { questionSchema } from '@/lib/validation';
import { optionKey } from '@/lib/utils';
import type { ActionResult } from '@/actions/types';
import type { Difficulty, QOption, Question, QuestionType } from '@/types/domain';

async function syncOptions(
  supabase: ServerSupabase,
  userId: string,
  questionId: string,
  options: QOption[],
  answer: string[]
) {
  await supabase.from('question_options').delete().eq('question_id', questionId);
  if (options.length === 0) return;

  await supabase.from('question_options').insert(
    options.map((option, index) => ({
      question_id: questionId,
      user_id: userId,
      option_key: option.key,
      option_text: option.text,
      sort_order: index,
      is_correct: answer.includes(option.key),
    }))
  );
}

function validateByType(
  type: QuestionType,
  options: QOption[],
  answer: string[]
): string | null {
  if (type === 'single' || type === 'multiple' || type === 'judge') {
    if (options.length < 2) return '选择题至少需要 2 个选项';
    if (answer.length === 0) return '请至少标记一个正确答案';
    if (type === 'single' && answer.length > 1) return '单选题只能有一个正确答案';
    if (type === 'judge' && options.length !== 2) return '判断题固定为「正确 / 错误」两个选项';
  }
  if (type === 'blank' && answer.length === 0) return '填空题需要填写标准答案';
  return null;
}

export async function updateQuestion(input: {
  id: string;
  type: QuestionType;
  stem: string;
  options: QOption[];
  answer: string[];
  explanation?: string | null;
  chapter?: string | null;
  knowledge_point?: string | null;
  difficulty: Difficulty;
  tags?: string[];
}): Promise<ActionResult> {
  const { supabase, user } = await requireUser();

  const parsed = questionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? '题目内容有误' };
  }

  const data = parsed.data;
  const typeError = validateByType(data.type, data.options, data.answer);
  if (typeError) return { ok: false, error: typeError };

  const { error } = await supabase
    .from('questions')
    .update({
      type: data.type,
      stem: data.stem,
      options: data.options,
      answer: data.answer,
      explanation: data.explanation ?? null,
      chapter: data.chapter?.trim() || null,
      knowledge_point: data.knowledge_point?.trim() || null,
      difficulty: data.difficulty,
      tags: data.tags ?? [],
      source_file: data.source_file ?? null,
      source_page: data.source_page ?? null,
      needs_manual: false,
      answer_confident: data.answer.length > 0,
    })
    .eq('id', input.id);

  if (error) return { ok: false, error: error.message };

  await syncOptions(supabase, user.id, input.id, data.options, data.answer);

  revalidatePath('/bank');
  revalidatePath('/upload');
  revalidatePath('/');
  return { ok: true };
}

/** 手动录题：不依赖大模型，直接入库为已发布题目 */
export async function createManualQuestion(input: {
  bankId: string;
  type: QuestionType;
  stem: string;
  options: QOption[];
  answer: string[];
  explanation?: string | null;
  chapter?: string | null;
  knowledge_point?: string | null;
  difficulty: Difficulty;
}): Promise<ActionResult> {
  const { supabase, user } = await requireUser();

  if (!input.bankId) return { ok: false, error: '请先选择题库' };

  const parsed = questionSchema.safeParse({ ...input, tags: [] });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? '题目内容有误' };
  }
  const data = parsed.data;

  const typeError = validateByType(data.type, data.options, data.answer);
  if (typeError) return { ok: false, error: typeError };

  const { data: bank } = await supabase.from('banks').select('id').eq('id', input.bankId).maybeSingle();
  if (!bank) return { ok: false, error: '题库不存在或不属于你' };

  const { data: created, error } = await supabase
    .from('questions')
    .insert({
      user_id: user.id,
      bank_id: input.bankId,
      type: data.type,
      stem: data.stem.trim(),
      options: data.options,
      answer: data.answer,
      explanation: data.explanation?.trim() || null,
      chapter: data.chapter?.trim() || null,
      knowledge_point: data.knowledge_point?.trim() || null,
      difficulty: data.difficulty,
      status: 'published',
      needs_manual: false,
      answer_confident: data.answer.length > 0,
      ord: 0,
    })
    .select('id')
    .single();

  if (error) return { ok: false, error: error.message };

  const newId = (created as { id: string }).id;
  await syncOptions(supabase, user.id, newId, data.options, data.answer);

  revalidatePath('/bank');
  revalidatePath('/practice');
  revalidatePath('/');
  return { ok: true };
}

export async function deleteQuestion(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();

  const { error } = await supabase.from('questions').update({ status: 'archived' }).eq('id', id);
  if (error) return { ok: false, error: error.message };

  revalidatePath('/bank');
  revalidatePath('/upload');
  revalidatePath('/mistakes');
  revalidatePath('/');
  return { ok: true };
}

export async function restoreQuestion(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const { error } = await supabase.from('questions').update({ status: 'published' }).eq('id', id);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/bank');
  return { ok: true };
}

/** 校对完成 → 入库；同时把空了的批次标记为 done */
export async function publishQuestions(input: { ids: string[] }): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (input.ids.length === 0) return { ok: false, error: '没有要入库的题目' };

  const { data, error } = await supabase
    .from('questions')
    .update({ status: 'published' })
    .in('id', input.ids)
    .select('id, batch_id');

  if (error) return { ok: false, error: error.message };

  const batchIds = Array.from(
    new Set(((data ?? []) as Array<{ batch_id: string | null }>).map((row) => row.batch_id).filter(Boolean))
  ) as string[];

  for (const batchId of batchIds) {
    const { count } = await supabase
      .from('questions')
      .select('id', { count: 'exact', head: true })
      .eq('batch_id', batchId)
      .eq('status', 'draft');
    if ((count ?? 0) === 0) {
      await supabase.from('upload_batches').update({ status: 'done', progress: 100 }).eq('id', batchId);
    }
  }

  revalidatePath('/upload');
  revalidatePath('/bank');
  revalidatePath('/');
  return { ok: true };
}

/**
 * 合并：把被拆散的几条草稿合并成一条。
 * 有选项的按「选项文本」去重后重新编号；没有选项的直接合并答案。
 */
export async function mergeQuestions(input: { ids: string[] }): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  if (input.ids.length < 2) return { ok: false, error: '至少选择 2 条草稿才能合并' };

  const { data, error } = await supabase
    .from('questions')
    .select('*')
    .in('id', input.ids)
    .order('ord', { ascending: true });

  if (error) return { ok: false, error: error.message };
  const rows = (data ?? []) as Question[];
  if (rows.length < 2) return { ok: false, error: '找不到要合并的题目' };

  const first = rows[0];
  const optionTexts = new Map<string, string>();
  const correctTexts = new Set<string>();
  const plainAnswers: string[] = [];
  const explanations: string[] = [];

  for (const row of rows) {
    const opts = (row.options ?? []) as QOption[];
    const ans = (row.answer ?? []) as string[];
    if (opts.length > 0) {
      for (const option of opts) {
        const text = option.text.trim();
        if (!text) continue;
        optionTexts.set(text, text);
        if (ans.includes(option.key)) correctTexts.add(text);
      }
    } else {
      plainAnswers.push(...ans);
    }
    if (row.explanation) explanations.push(row.explanation);
  }

  const useOptions = optionTexts.size >= 2 && plainAnswers.length === 0;
  const options: QOption[] = useOptions
    ? Array.from(optionTexts.values()).map((text, index) => ({ key: optionKey(index), text }))
    : [];
  const answer: string[] = useOptions
    ? options.filter((option) => correctTexts.has(option.text)).map((option) => option.key)
    : Array.from(new Set([...correctTexts, ...plainAnswers])).filter(Boolean);

  const type: QuestionType = useOptions
    ? answer.length > 1
      ? 'multiple'
      : 'single'
    : 'short';

  const mergedStem = rows
    .map((row) => row.stem.trim())
    .filter(Boolean)
    .join('\n\n');

  const { error: insertError } = await supabase.from('questions').insert({
    user_id: user.id,
    bank_id: first.bank_id,
    batch_id: first.batch_id,
    type,
    stem: mergedStem,
    options,
    answer,
    explanation: explanations.length ? Array.from(new Set(explanations)).join('\n\n') : null,
    chapter: rows.find((row) => row.chapter)?.chapter ?? null,
    knowledge_point: rows.find((row) => row.knowledge_point)?.knowledge_point ?? null,
    difficulty: first.difficulty,
    source_file: first.source_file,
    source_page: first.source_page,
    source_quote: rows.map((row) => row.source_quote).filter(Boolean).join('\n') || null,
    status: 'draft',
    needs_manual: answer.length === 0,
    answer_confident: answer.length > 0,
    ord: Math.min(...rows.map((row) => row.ord)),
  });

  if (insertError) return { ok: false, error: insertError.message };

  const { error: archiveError } = await supabase
    .from('questions')
    .update({ status: 'archived' })
    .in('id', input.ids);

  if (archiveError) return { ok: false, error: archiveError.message };

  revalidatePath('/upload');
  revalidatePath('/bank');
  return { ok: true };
}
