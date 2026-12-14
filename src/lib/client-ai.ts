'use client';

/**
 * 纯前端版 AI 调用：
 * - Key 只存在当前浏览器的 localStorage，不上传服务器、不进仓库
 * - 直接请求火山方舟（已确认其接口允许浏览器跨域：access-control-allow-origin 回显、allow-headers 含 authorization）
 */

export interface AiConfig {
  apiKey: string;
  baseUrl: string;
  visionModel: string;
  textModel: string;
}

const STORAGE_KEY = 'examquiz.ai.v1';

export const DEFAULT_AI_CONFIG: AiConfig = {
  apiKey: '',
  baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
  visionModel: '',
  textModel: '',
};

export function readAiConfig(): AiConfig {
  if (typeof window === 'undefined') return DEFAULT_AI_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_AI_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    return { ...DEFAULT_AI_CONFIG, ...parsed };
  } catch {
    return DEFAULT_AI_CONFIG;
  }
}

export function saveAiConfig(config: AiConfig) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

export function isAiReady(config: AiConfig): boolean {
  return Boolean(config.apiKey && (config.visionModel || config.textModel));
}

type ArkMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
};

export async function callArk(model: string, messages: ArkMessage[], config: AiConfig): Promise<string> {
  const response = await fetch(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.1,
      max_tokens: 8192,
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    if (response.status === 401 || response.status === 403) {
      throw new Error('API Key 无效或无权限，请到「我的 → AI 识别设置」重新填写');
    }
    if (response.status === 429) {
      throw new Error('模型调用额度用完或请求过快（免费额度超额），稍后再试或换模型');
    }
    throw new Error(`模型调用失败（HTTP ${response.status}）${text ? `：${text.slice(0, 120)}` : ''}`);
  }

  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error('模型没有返回内容，可能图片太大或提示词被拒');
  return content;
}

export const STRUCTURE_SYSTEM_PROMPT = `你是一个严谨的题库抽取器。输入是复习资料的原文（可能是 OCR 文本、Word 正文或一张试卷截图）。
请把其中每一道题拆成一条结构化记录，输出严格 JSON，不要任何解释性文字、不要 Markdown 代码块围栏。

输出格式：
{"questions":[{"type":"single|multiple|judge|blank|short","stem":"题干原文","options":[{"key":"A","text":"选项内容"}],"answer":["B"],"explanation":"解析，原文没有就留空","chapter":"所属章节，原文有就填，没有就留空","knowledge_point":"知识点，原文有就填，没有就留空","difficulty":"easy|medium|hard"}]}

规则：
1. 只抽取明确成题的内容；没有选项的问答归为 short，有下划线/括号填空归为 blank。
2. 判断题的 options 固定为 [{"key":"A","text":"正确"},{"key":"B","text":"错误"}]，answer 用 ["A"] 或 ["B"]。
3. 多选题 answer 写全部正确项，例如 ["A","C"]；单选题只写一个。
4. 答案（如「参考答案」「答案」）和解析（如「解析」「分析」）在原文里出现时务必抓取，不要自己编造。
5. 题干、选项里不要保留题号前缀（如「1.」「(1)」），但可保留编号在 stem 之外的原文顺序。
6. 章节、知识点、难度：能从标题/小标题推断就填，推断不出来就留空字符串，difficulty 给 "medium"。
7. 如果整段文字没有题目，返回 {"questions":[]}。`;

/** 从模型输出里尽量稳妥地抠出 JSON（容忍 ```json 围栏、前后寒暄） */
export function parseQuestionsJson(raw: string): unknown[] {
  let text = raw.trim();
  text = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();

  const candidates: string[] = [text];
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as { questions?: unknown[] } | unknown[];
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.questions)) return parsed.questions;
    } catch {
      // 继续尝试下一个候选
    }
  }

  const arrayStart = text.indexOf('[');
  const arrayEnd = text.lastIndexOf(']');
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    try {
      const parsed = JSON.parse(text.slice(arrayStart, arrayEnd + 1)) as unknown[];
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // 落到下面统一报错
    }
  }

  throw new Error('模型返回的不是有效 JSON，可重试一次或改用文字资料');
}
