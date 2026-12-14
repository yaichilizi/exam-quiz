import { z } from 'zod';

export const MAX_FILES_PER_BATCH = 10;
export const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB
export const MAX_PDF_PAGES = 30;

export const ACCEPTED_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export type AcceptedMime = (typeof ACCEPTED_MIME)[number];

export const ACCEPT_ATTR = '.jpg,.jpeg,.png,.webp,.docx,.pdf';

export function isAcceptedMime(mime: string): mime is AcceptedMime {
  return (ACCEPTED_MIME as readonly string[]).includes(mime);
}

export function isAcceptedFileName(name: string): boolean {
  return /\.(jpg|jpeg|png|webp|docx|pdf)$/i.test(name);
}

export const questionTypeSchema = z.enum(['single', 'multiple', 'judge', 'blank', 'short']);
export const difficultySchema = z.enum(['easy', 'medium', 'hard']);

export const optionSchema = z.object({
  key: z.string().min(1).max(4),
  text: z.string().max(4000),
});

export const questionSchema = z.object({
  type: questionTypeSchema,
  stem: z.string().min(1, '题干不能为空').max(8000),
  options: z.array(optionSchema).max(26).default([]),
  answer: z.array(z.string().max(4000)).max(26).default([]),
  explanation: z.string().max(8000).nullable().optional(),
  chapter: z.string().max(120).nullable().optional(),
  knowledge_point: z.string().max(120).nullable().optional(),
  difficulty: difficultySchema.default('medium'),
  tags: z.array(z.string().max(40)).max(20).default([]),
  source_file: z.string().max(200).nullable().optional(),
  source_page: z.number().int().min(0).max(100000).nullable().optional(),
  source_quote: z.string().max(2000).nullable().optional(),
  needs_manual: z.boolean().optional(),
});

export const practiceConfigSchema = z.object({
  bankIds: z.array(z.string().uuid()).min(1, '至少选择一个题库'),
  chapters: z.array(z.string()).default([]),
  types: z.array(questionTypeSchema).min(1, '至少选择一种题型'),
  count: z.number().int().min(1).max(200),
  order: z.enum(['random', 'sequential']),
  mode: z.enum(['instant', 'exam']),
  timeLimitMinutes: z.number().int().min(1).max(600).nullable(),
});

export const saveAnswerSchema = z.object({
  sessionId: z.string().uuid(),
  position: z.number().int().min(0),
  questionId: z.string().uuid(),
  userAnswer: z.array(z.string().max(4000)).max(26),
  elapsedMs: z.number().int().min(0).max(86_400_000).default(0),
});

export const bankSchema = z.object({
  name: z.string().trim().min(1, '题库名称不能为空').max(40, '最多 40 个字'),
  subject: z.string().trim().max(40).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, '颜色格式不对').optional(),
});
