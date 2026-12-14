import { z } from 'zod';
import type { Difficulty, QOption, QuestionType } from '@/types/domain';
import { optionKey } from '@/lib/utils';

/**
 * 大模型输出天然不规范，所以这一层用「宽松 schema + 代码归一化」，
 * 而不是直接对 LLM 输出做严格校验——严格校验的失败率会高到不可用。
 */
export const aiRawOptionSchema = z.union([
  z.string(),
  z.object({
    key: z.string().nullish(),
    label: z.string().nullish(),
    text: z.string().nullish(),
    content: z.string().nullish(),
  }),
]);

export const aiRawQuestionSchema = z.object({
  type: z.string().nullish(),
  stem: z.string().nullish(),
  options: z.array(aiRawOptionSchema).nullish(),
  answer: z.union([z.string(), z.array(z.string())]).nullish(),
  explanation: z.string().nullish(),
  chapter: z.string().nullish(),
  knowledge_point: z.string().nullish(),
  difficulty: z.string().nullish(),
  source_page: z.union([z.number(), z.string()]).nullish(),
  confidence: z.number().nullish(),
});

export const aiRawResponseSchema = z.object({
  questions: z.array(aiRawQuestionSchema),
});

export type AiRawQuestion = z.infer<typeof aiRawQuestionSchema>;

export interface NormalizedQuestion {
  type: QuestionType;
  stem: string;
  options: QOption[];
  answer: string[];
  explanation: string | null;
  chapter: string | null;
  knowledge_point: string | null;
  difficulty: Difficulty;
  source_page: number | null;
  confidence: number | null;
  needs_manual: boolean;
}

const TYPE_MAP: Record<string, QuestionType> = {
  单选: 'single',
  单选题: 'single',
  单项选择: 'single',
  单项选择题: 'single',
  single: 'single',
  choice: 'single',
  多选: 'multiple',
  多选题: 'multiple',
  多项选择: 'multiple',
  多项选择题: 'multiple',
  multiple: 'multiple',
  判断: 'judge',
  判断题: 'judge',
  truefalse: 'judge',
  'true/false': 'judge',
  judge: 'judge',
  填空: 'blank',
  填空题: 'blank',
  blank: 'blank',
  简答: 'short',
  简答题: 'short',
  问答: 'short',
  short: 'short',
  essay: 'short',
};

const DIFFICULTY_MAP: Record<string, Difficulty> = {
  简单: 'easy',
  容易: 'easy',
  easy: 'easy',
  中等: 'medium',
  普通: 'medium',
  medium: 'medium',
  困难: 'hard',
  难: 'hard',
  hard: 'hard',
};

function normalizeType(raw: string | null | undefined, options: QOption[]): QuestionType {
  const key = (raw ?? '').trim().toLowerCase();
  if (key && TYPE_MAP[key]) return TYPE_MAP[key];
  if (key && TYPE_MAP[(raw ?? '').trim()]) return TYPE_MAP[(raw ?? '').trim()];
  // 猜：4 个以上选项 → 单选；选项只有「对/错」 → 判断
  const texts = options.map((o) => o.text.trim());
  if (texts.length === 2 && /^(对|错|正确|错误|是|否|true|false|√|×)$/i.test(texts[0]) && /^(对|错|正确|错误|是|否|true|false|√|×)$/i.test(texts[1])) {
    return 'judge';
  }
  return 'single';
}

function normalizeDifficulty(raw: string | null | undefined): Difficulty {
  const key = (raw ?? '').trim().toLowerCase();
  if (DIFFICULTY_MAP[key]) return DIFFICULTY_MAP[key];
  if (DIFFICULTY_MAP[(raw ?? '').trim()]) return DIFFICULTY_MAP[(raw ?? '').trim()];
  return 'medium';
}

function cleanAnswer(raw: string[]): string[] {
  return raw
    .map((a) => a.trim())
    .filter(Boolean)
    .map((a) => a.replace(/^答案[:：]/, '').trim())
    .filter(Boolean);
}

/** 把 "A、C" / "AC" / "A,C" 这类答案串拆成数组 */
function splitAnswerString(input: string): string[] {
  const s = input.replace(/^答案[:：]/, '').trim();
  if (!s) return [];
  // 全大写字母串，如 ABC / AC
  if (/^[A-Za-z]{1,8}$/.test(s) && s.length > 1) {
    return s.toUpperCase().split('');
  }
  const parts = s.split(/[、,，;；/\s]+/).filter(Boolean);
  return parts.map((p) => p.trim());
}

export function normalizeOptions(raw: unknown, type: QuestionType): QOption[] {
  if (type === 'judge') {
    return [
      { key: 'A', text: '正确' },
      { key: 'B', text: '错误' },
    ];
  }
  if (type === 'blank' || type === 'short') return [];
  if (!Array.isArray(raw)) return [];

  const result: QOption[] = [];
  raw.forEach((item) => {
    if (typeof item === 'string') {
      const cleaned = item.trim().replace(/^[A-Za-z][.、)）:：]\s*/, '');
      if (!cleaned) return;
      result.push({ key: optionKey(result.length), text: cleaned });
      return;
    }
    if (item && typeof item === 'object') {
      const obj = item as { key?: string | null; label?: string | null; text?: string | null; content?: string | null };
      const text = (obj.text ?? obj.content ?? obj.label ?? '').trim();
      if (!text) return;
      const key = (obj.key ?? '').trim().toUpperCase();
      result.push({
        key: /^[A-Z]{1,2}$/.test(key) ? key : optionKey(result.length),
        text: text.replace(/^[A-Za-z][.、)）:：]\s*/, ''),
      });
    }
  });
  return result;
}

export function normalizeAnswers(raw: unknown, type: QuestionType, options: QOption[]): string[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = cleanAnswer(raw.map((x) => String(x ?? '')));
  } else if (typeof raw === 'string') {
    list = cleanAnswer(splitAnswerString(raw));
  }

  if (type === 'judge') {
    const first = (list[0] ?? '').trim();
    if (!first) return [];
    if (/^(对|正确|是|true|√|t|a)$/i.test(first)) return ['A'];
    if (/^(错|错误|否|false|×|f|b)$/i.test(first)) return ['B'];
    return [];
  }

  if (type === 'single' || type === 'multiple') {
    return list
      .flatMap((item) => (/^[A-Za-z]{2,8}$/.test(item) ? item.toUpperCase().split('') : item.split('')))
      .map((x) => x.trim().toUpperCase())
      .filter((x) => options.some((o) => o.key === x))
      .filter((x, i, arr) => arr.indexOf(x) === i);
  }

  return list;
}

export function normalizeAiQuestions(
  raws: AiRawQuestion[],
  defaults: { sourceFile?: string | null; chapter?: string | null }
): NormalizedQuestion[] {
  const out: NormalizedQuestion[] = [];

  for (const raw of raws) {
    const stem = (raw.stem ?? '').trim();
    if (!stem) continue;

    const preOptions = normalizeOptions(raw.options, 'single');
    const type = normalizeType(raw.type, preOptions);
    const options = normalizeOptions(raw.options, type);
    const answer = normalizeAnswers(raw.answer, type, options);

    const pageRaw = raw.source_page;
    const page = typeof pageRaw === 'number' ? pageRaw : pageRaw ? Number.parseInt(pageRaw, 10) : NaN;

    out.push({
      type,
      stem,
      options,
      answer,
      explanation: (raw.explanation ?? '').trim() || null,
      chapter: (raw.chapter ?? '').trim() || defaults.chapter || null,
      knowledge_point: (raw.knowledge_point ?? '').trim() || null,
      difficulty: normalizeDifficulty(raw.difficulty),
      source_page: Number.isFinite(page) ? page : null,
      confidence: typeof raw.confidence === 'number' ? raw.confidence : null,
      needs_manual:
        answer.length === 0 ||
        (type !== 'blank' && type !== 'short' && options.length === 0) ||
        (typeof raw.confidence === 'number' && raw.confidence < 0.6),
    });
  }

  return out;
}
