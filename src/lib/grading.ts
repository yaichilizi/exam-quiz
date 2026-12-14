import type { QuestionType } from '@/types/domain';

/** 全角转半角 + 去空白 + 小写，用于填空比对 */
export function normalizeText(input: string): string {
  return input
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, '')
    .replace(/\s+/g, '')
    .replace(/[，。；：、（）【】""''!?.,;:()[\]]/g, '')
    .toLowerCase();
}

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].map((x) => x.trim().toUpperCase()).sort();
  const sb = [...b].map((x) => x.trim().toUpperCase()).sort();
  return sa.every((v, i) => v === sb[i]);
}

export interface GradeResult {
  /** null 表示需要人工自评（简答题） */
  isCorrect: boolean | null;
  earned: number;
  maxPoints: number;
}

/**
 * 判分规则（与 README 一致）：
 * - 单选 / 判断：唯一答案完全一致
 * - 多选：集合完全相等才得分，不设部分分
 * - 填空：忽略空白、全半角、常见标点、大小写后比对
 * - 简答：不自动判，返回 null 交给自评
 */
export function gradeQuestion(
  type: QuestionType,
  correctAnswer: string[],
  userAnswer: string[],
  points = 1
): GradeResult {
  const maxPoints = points;

  if (type === 'short') {
    return { isCorrect: null, earned: 0, maxPoints };
  }

  if (!userAnswer || userAnswer.length === 0) {
    return { isCorrect: false, earned: 0, maxPoints };
  }

  if (type === 'single' || type === 'judge') {
    const ok = (userAnswer[0] ?? '').trim().toUpperCase() === (correctAnswer[0] ?? '').trim().toUpperCase();
    return { isCorrect: ok, earned: ok ? maxPoints : 0, maxPoints };
  }

  if (type === 'multiple') {
    const ok = sameSet(correctAnswer, userAnswer);
    return { isCorrect: ok, earned: ok ? maxPoints : 0, maxPoints };
  }

  // blank：多个空时逐空比对，单个空时命中任一标准答案即可
  const filled = userAnswer.filter((x) => x.trim().length > 0);
  if (filled.length === 0) {
    return { isCorrect: false, earned: 0, maxPoints };
  }

  const expected = correctAnswer.map(normalizeText).filter(Boolean);
  if (expected.length === 0) {
    return { isCorrect: false, earned: 0, maxPoints };
  }

  const ok =
    filled.length === correctAnswer.length && correctAnswer.length > 1
      ? filled.every((v, i) => normalizeText(v) === normalizeText(correctAnswer[i] ?? ''))
      : expected.includes(normalizeText(filled[0]));

  return { isCorrect: ok, earned: ok ? maxPoints : 0, maxPoints };
}
