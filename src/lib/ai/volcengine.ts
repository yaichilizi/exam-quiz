import { VISION_TRANSCRIBE_PROMPT, STRUCTURE_PROMPT, buildStructureUserPrompt } from '@/lib/ai/prompts';
import { aiRawResponseSchema, type AiRawQuestion } from '@/lib/ai/schema';

type ImagePart = { type: 'image_url'; image_url: { url: string } };
type TextPart = { type: 'text'; text: string };

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | Array<TextPart | ImagePart>;
}

const DEFAULT_BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const REQUEST_TIMEOUT_MS = 55_000;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `未配置环境变量 ${name}。请在 .env.local 里填入火山方舟 API Key 后重启服务（解析功能才会生效）。`
    );
  }
  return value;
}

function extractText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text?: unknown }).text ?? '');
        }
        return '';
      })
      .join('');
  }
  return '';
}

async function chat(messages: ChatMessage[], options: { model: string; json?: boolean; temperature?: number }): Promise<string> {
  const apiKey = requireEnv('ARK_API_KEY');
  const base = (process.env.ARK_BASE_URL || DEFAULT_BASE).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: options.model,
        messages,
        temperature: options.temperature ?? 0.2,
        ...(options.json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`大模型接口返回 ${response.status}：${detail.slice(0, 300)}`);
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const text = extractText(payload?.choices?.[0]?.message?.content).trim();
    if (!text) throw new Error('大模型返回内容为空');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/** 图片 → 纯文本转写（多图一次请求，按页附带页码提示） */
export async function visionTranscribe(
  images: Array<{ base64: string; mime: string; page?: number }>,
  hint?: string
): Promise<string> {
  if (images.length === 0) return '';
  const model = process.env.ARK_VISION_MODEL || 'doubao-seed-1-6-vision-250815';

  const parts: Array<TextPart | ImagePart> = [];
  parts.push({
    type: 'text',
    text: `${VISION_TRANSCRIBE_PROMPT}\n\n${hint ? `补充说明：${hint}` : ''}`,
  });
  images.forEach((img, index) => {
    if (img.page) {
      parts.push({ type: 'text', text: `（第 ${img.page} 页）` });
    } else if (images.length > 1) {
      parts.push({ type: 'text', text: `（第 ${index + 1} 张图）` });
    }
    parts.push({
      type: 'image_url',
      image_url: { url: `data:${img.mime};base64,${img.base64}` },
    });
  });

  return chat([{ role: 'user', content: parts }], { model, temperature: 0.1 });
}

function stripJsonFence(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text.trim();
}

/** 原始文本 → 结构化题目（含一次「回灌错误」的重试） */
export async function structureText(
  rawText: string,
  sourceFile?: string | null
): Promise<AiRawQuestion[]> {
  const model = process.env.ARK_TEXT_MODEL || 'doubao-seed-1-6-250615';
  const userPrompt = buildStructureUserPrompt(rawText, sourceFile);

  const attempt = async (extra?: string): Promise<AiRawQuestion[]> => {
    const content = await chat(
      [
        { role: 'system', content: STRUCTURE_PROMPT },
        { role: 'user', content: extra ? `${userPrompt}\n\n上一次输出的问题：${extra}\n请重新输出严格符合要求的 JSON。` : userPrompt },
      ],
      { model, json: true, temperature: 0.2 }
    );

    const parsed = JSON.parse(stripJsonFence(content)) as unknown;
    const result = aiRawResponseSchema.safeParse(parsed);
    if (!result.success) {
      throw new Error(`JSON 结构不符合要求：${result.error.issues[0]?.message ?? 'unknown'}`);
    }
    return result.data.questions;
  };

  try {
    return await attempt();
  } catch (error) {
    const reason = error instanceof Error ? error.message : '解析失败';
    return await attempt(reason);
  }
}
