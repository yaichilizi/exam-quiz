/**
 * 供应商适配层：业务代码只认这两个函数。
 * 想换百度 OCR / 通义 / OpenAI，只改本文件的实现，不动任何页面与 API。
 */
import * as volcengine from '@/lib/ai/volcengine';
import { normalizeAiQuestions, type NormalizedQuestion } from '@/lib/ai/schema';

export interface VisionImage {
  base64: string;
  mime: string;
  page?: number;
}

export interface StructureDefaults {
  sourceFile?: string | null;
  chapter?: string | null;
}

/** 图片 / 扫描页 → 纯文本 */
export async function visionToText(images: VisionImage[], hint?: string): Promise<string> {
  return volcengine.visionTranscribe(images, hint);
}

/** 原始文本 → 结构化题目 */
export async function textToQuestions(
  rawText: string,
  defaults: StructureDefaults = {}
): Promise<NormalizedQuestion[]> {
  const raws = await volcengine.structureText(rawText, defaults.sourceFile);
  return normalizeAiQuestions(raws, defaults);
}
