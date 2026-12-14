import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { textToQuestions } from '@/lib/ai/provider';
import type { QOption, UploadBatch } from '@/types/domain';

export const runtime = 'nodejs';
export const maxDuration = 60;

const INSERT_CHUNK = 20;

export async function POST(request: Request) {
  const { supabase, user } = await getSessionUser();
  if (!user) return NextResponse.json({ error: '未登录或登录已过期' }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { batchId?: string };
  const batchId = String(body.batchId ?? '');
  if (!batchId) return NextResponse.json({ error: '缺少 batchId' }, { status: 400 });

  const { data: batchData } = await supabase.from('upload_batches').select('*').eq('id', batchId).maybeSingle();
  const batch = (batchData ?? null) as UploadBatch | null;
  if (!batch) return NextResponse.json({ error: '批次不存在' }, { status: 404 });
  if (!batch.ocr_text || !batch.ocr_text.trim()) {
    return NextResponse.json({ error: '这个批次还没有提取到文本，请先执行解析' }, { status: 400 });
  }

  const fail = async (message: string, status = 500) => {
    await supabase
      .from('upload_batches')
      .update({ status: 'failed', error_message: message })
      .eq('id', batchId);
    return NextResponse.json({ error: message }, { status });
  };

  await supabase
    .from('upload_batches')
    .update({ status: 'structuring', progress: 80, error_message: null })
    .eq('id', batchId);

  try {
    const questions = await textToQuestions(batch.ocr_text, {
      sourceFile: batch.file_name,
      chapter: null,
    });

    if (questions.length === 0) {
      return await fail(
        '没有从文本里识别出题目。可能是原文排版特殊，或这份资料不是试题。可以检查原始文本后重试，或换一份资料上传。'
      );
    }

    const rows = questions.map((question, index) => ({
      user_id: user.id,
      bank_id: batch.bank_id,
      batch_id: batch.id,
      type: question.type,
      stem: question.stem,
      options: question.options,
      answer: question.answer,
      explanation: question.explanation,
      chapter: question.chapter,
      knowledge_point: question.knowledge_point,
      difficulty: question.difficulty,
      source_file: batch.file_name,
      source_page: question.source_page,
      status: 'draft' as const,
      answer_confident: question.answer.length > 0,
      confidence: question.confidence,
      needs_manual: question.needs_manual,
      ord: index,
    }));

    let inserted = 0;

    for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
      const chunk = rows.slice(start, start + INSERT_CHUNK);
      const { data: created, error } = await supabase
        .from('questions')
        .insert(chunk)
        .select('id, options, answer');

      if (error) return await fail(`写入题目失败：${error.message}`);

      const createdRows = (created ?? []) as Array<{ id: string; options: QOption[]; answer: string[] }>;
      inserted += createdRows.length;

      const optionRows = createdRows.flatMap((row) =>
        ((row.options ?? []) as QOption[]).map((option, index) => ({
          question_id: row.id,
          user_id: user.id,
          option_key: option.key,
          option_text: option.text,
          sort_order: index,
          is_correct: ((row.answer ?? []) as string[]).includes(option.key),
        }))
      );

      if (optionRows.length > 0) {
        const { error: optionError } = await supabase.from('question_options').insert(optionRows);
        if (optionError) return await fail(`写入选项失败：${optionError.message}`);
      }
    }

    await supabase
      .from('upload_batches')
      .update({
        status: 'review',
        progress: 100,
        question_count: inserted,
        error_message: null,
      })
      .eq('id', batchId);

    return NextResponse.json({ ok: true, inserted });
  } catch (error) {
    const message = error instanceof Error ? error.message : '结构化失败';
    return await fail(message);
  }
}
