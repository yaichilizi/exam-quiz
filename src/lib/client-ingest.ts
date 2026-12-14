'use client';

import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { callArk, parseQuestionsJson, readAiConfig, STRUCTURE_SYSTEM_PROMPT } from '@/lib/client-ai';
import { extractFromFile } from '@/lib/client-parse';
import type { QOption, QuestionType } from '@/types/domain';

export interface IngestProgress {
  stage: 'reading' | 'uploading' | 'extracting' | 'structuring' | 'saving' | 'done';
  progress: number;
  note?: string;
}

const VALID_TYPES: QuestionType[] = ['single', 'multiple', 'judge', 'blank', 'short'];

function normalizeOptions(raw: unknown): QOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((option, index) => {
      if (typeof option === 'string') {
        return { key: String.fromCharCode(65 + index), text: option.trim() };
      }
      const record = option as { key?: unknown; text?: unknown; label?: unknown; content?: unknown };
      const key = String(record.key ?? record.label ?? String.fromCharCode(65 + index)).trim().replace(/[.．、:：]/g, '');
      const text = String(record.text ?? record.content ?? '').trim();
      return { key: key.toUpperCase().slice(0, 2), text };
    })
    .filter((option) => option.text.length > 0);
}

function normalizeAnswer(raw: unknown, options: QOption[], type: QuestionType): string[] {
  const list: string[] = [];

  if (Array.isArray(raw)) {
    raw.forEach((item) => {
      const value = String(item ?? '').trim();
      if (value) list.push(value);
    });
  } else if (typeof raw === 'string') {
    const value = raw.trim();
    if (value) {
      // “A、C”“A,C”“AC” 都拆成数组
      if (/^[A-Ha-h][、,，\s]*[A-Ha-h]+$/.test(value)) {
        value.replace(/[、,，\s]/g, '').split('').forEach((ch) => list.push(ch.toUpperCase()));
      } else if (/^[A-Ha-h]$/.test(value)) {
        list.push(value.toUpperCase());
      } else {
        list.push(value);
      }
    }
  }

  const keys = options.map((option) => option.key);
  const mapped = list
    .map((item) => {
      const upper = item.toUpperCase();
      if (keys.includes(upper)) return upper;
      if (type === 'judge') {
        if (/^(正确|对|true|t|√|是)$/i.test(item)) return 'A';
        if (/^(错误|错|false|f|×|否)$/i.test(item)) return 'B';
      }
      return item;
    })
    .filter(Boolean);

  if (type === 'judge' && mapped.length === 0) return [];
  return Array.from(new Set(mapped));
}

interface NormalizedQuestion {
  type: QuestionType;
  stem: string;
  options: QOption[];
  answer: string[];
  explanation: string | null;
  chapter: string | null;
  knowledge_point: string | null;
  difficulty: 'easy' | 'medium' | 'hard';
}

export function normalizeQuestion(raw: unknown): NormalizedQuestion | null {
  const record = raw as {
    type?: unknown;
    stem?: unknown;
    question?: unknown;
    options?: unknown;
    answer?: unknown;
    correct_answer?: unknown;
    explanation?: unknown;
    analysis?: unknown;
    chapter?: unknown;
    knowledge_point?: unknown;
    knowledge?: unknown;
    difficulty?: unknown;
  };

  const stem = String(record.stem ?? record.question ?? '').trim();
  if (!stem) return null;

  let type = String(record.type ?? '').trim().toLowerCase() as QuestionType;
  if (!VALID_TYPES.includes(type)) {
    const options = normalizeOptions(record.options);
    type = options.length >= 3 ? 'single' : 'blank';
  }

  let options = normalizeOptions(record.options);
  if (type === 'judge' && options.length === 0) {
    options = [
      { key: 'A', text: '正确' },
      { key: 'B', text: '错误' },
    ];
  }
  if ((type === 'single' || type === 'multiple') && options.length < 2) {
    return null;
  }
  if (type === 'blank' || type === 'short') {
    options = [];
  }

  const answer = normalizeAnswer(record.answer ?? record.correct_answer, options, type);
  if ((type === 'single' || type === 'multiple' || type === 'judge') && answer.length === 0) {
    // 没有答案的选择题仍然入库，但标成待人工补答案（answer 空 → 校对时高亮）
  }

  const difficultyRaw = String(record.difficulty ?? 'medium').toLowerCase();
  const difficulty = (['easy', 'medium', 'hard'].includes(difficultyRaw) ? difficultyRaw : 'medium') as
    | 'easy'
    | 'medium'
    | 'hard';

  return {
    type,
    stem,
    options,
    answer,
    explanation: String(record.explanation ?? record.analysis ?? '').trim() || null,
    chapter: String(record.chapter ?? '').trim() || null,
    knowledge_point: String(record.knowledge_point ?? record.knowledge ?? '').trim() || null,
    difficulty,
  };
}

export interface IngestResult {
  batchId: string;
  inserted: number;
  skipped: number;
  note?: string;
}

/** 单个文件的全链路：建批次 → 传 Storage → 提文本/图 → 调模型 → 结构化入库（待校对） */
export async function ingestFile(
  file: File,
  bankId: string,
  onProgress: (state: IngestProgress) => void
): Promise<IngestResult> {
  const supabase = createSupabaseBrowserClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error('登录状态已失效，请重新登录');

  const aiConfig = readAiConfig();
  if (!aiConfig.apiKey) {
    throw new Error('还没有配置 AI Key：去「我的 → AI 识别设置」填一次（只存这台设备）');
  }

  onProgress({ stage: 'reading', progress: 5 });

  const { data: batch, error: batchError } = await supabase
    .from('upload_batches')
    .insert({
      user_id: user.id,
      bank_id: bankId,
      file_name: file.name,
      file_path: '',
      mime_type: file.type || 'application/octet-stream',
      size_bytes: file.size,
      status: 'extracting',
      progress: 10,
    })
    .select('id')
    .single();

  if (batchError || !batch) throw new Error(batchError?.message ?? '创建上传批次失败');
  const batchId = (batch as { id: string }).id;

  try {
    // 原文件留档（失败不影响识别）
    onProgress({ stage: 'uploading', progress: 15 });
    const path = `${user.id}/${batchId}/${file.name}`;
    const uploadResult = await supabase.storage.from('uploads').upload(path, file, { upsert: true });
    if (!uploadResult.error) {
      await supabase.from('upload_batches').update({ file_path: path }).eq('id', batchId);
    }

    onProgress({ stage: 'extracting', progress: 30 });
    const extracted = await extractFromFile(file);

    let rawQuestions: unknown[] = [];

    if (extracted.kind === 'text') {
      onProgress({ stage: 'structuring', progress: 55, note: '文本模型正在拆题…' });
      if (!aiConfig.textModel) throw new Error('还没填「文本模型 ID」，去设置页补上');
      const text = (extracted.text ?? '').slice(0, 20000);
      const content = await callArk(
        aiConfig.textModel,
        [
          { role: 'system', content: STRUCTURE_SYSTEM_PROMPT },
          { role: 'user', content: `资料原文如下，请抽取题目：\n\n${text}` },
        ],
        aiConfig
      );
      rawQuestions = parseQuestionsJson(content);
      await supabase
        .from('upload_batches')
        .update({ ocr_text: extracted.text ?? null, page_count: extracted.pageCount ?? null })
        .eq('id', batchId);
    } else {
      onProgress({ stage: 'structuring', progress: 55, note: '视觉模型正在读图…' });
      if (!aiConfig.visionModel) throw new Error('还没填「视觉模型 ID」，去设置页补上');
      const content = await callArk(
        aiConfig.visionModel,
        [
          { role: 'system', content: STRUCTURE_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: '这是复习资料的一张截图/照片，请识别并抽取其中的题目，严格按系统提示输出 JSON。' },
              { type: 'image_url', image_url: { url: extracted.dataUrl ?? '' } },
            ],
          },
        ],
        aiConfig
      );
      rawQuestions = parseQuestionsJson(content);
    }

    onProgress({ stage: 'saving', progress: 85 });

    const normalized = rawQuestions
      .map((item) => normalizeQuestion(item))
      .filter((item): item is NormalizedQuestion => item !== null);

    if (normalized.length === 0) {
      await supabase
        .from('upload_batches')
        .update({ status: 'review', progress: 100, error_message: '没有识别到题目，请检查资料是否清晰' })
        .eq('id', batchId);
      return { batchId, inserted: 0, skipped: rawQuestions.length, note: '没有识别到题目' };
    }

    const rows = normalized.map((question, index) => ({
      user_id: user.id,
      bank_id: bankId,
      batch_id: batchId,
      type: question.type,
      stem: question.stem,
      options: question.options,
      answer: question.answer,
      explanation: question.explanation,
      chapter: question.chapter,
      knowledge_point: question.knowledge_point,
      difficulty: question.difficulty,
      source_file: file.name,
      source_page: extracted.pageCount ? 1 : null,
      status: 'draft',
      answer_confident: question.answer.length > 0,
      needs_manual: question.answer.length === 0,
      ord: index,
    }));

    const { error: insertError, data: inserted } = await supabase
      .from('questions')
      .insert(rows)
      .select('id');

    if (insertError) throw new Error(insertError.message);

    await supabase
      .from('upload_batches')
      .update({
        status: 'review',
        progress: 100,
        question_count: (inserted ?? []).length,
        error_message: null,
      })
      .eq('id', batchId);

    onProgress({ stage: 'done', progress: 100 });
    return {
      batchId,
      inserted: (inserted ?? []).length,
      skipped: rawQuestions.length - normalized.length,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : '识别失败';
    await supabase
      .from('upload_batches')
      .update({ status: 'failed', progress: 100, error_message: message })
      .eq('id', batchId);
    throw new Error(message);
  }
}
