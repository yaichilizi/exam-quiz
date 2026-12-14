/** 视觉模型：只做「忠实转写」，不做结构化判断，降低幻觉 */
export const VISION_TRANSCRIBE_PROMPT = `你是一个严谨的试卷数字化助手。请把图片中的试题内容完整、忠实地转写为纯文本。

要求：
1. 按原图顺序逐题输出，保留题号。
2. 每题格式固定为：
   【题目】
   题干原文
   【选项】
   A. ...
   B. ...
   C. ...
   D. ...
   【答案】
   （如果图中出现答案或答案页，原样抄录；如果图中没有答案，写"未提供"）
   【解析】
   （如果图中有解析，原样抄录；没有就写"未提供"）
3. 题干中的公式、数字、符号必须逐字保留，不要改写、不要总结、不要补充图中不存在的内容。
4. 如果某处字迹模糊，用「[不清晰]」标记，不要猜测。
5. 只输出转写结果，不要任何解释性前后缀。`;

/** 文本模型：把原始文本结构化，强制 JSON */
export const STRUCTURE_PROMPT = `你是一个题库结构化抽取引擎。输入是一段从复习资料中提取的原始文本（可能来自 Word、PDF 或试卷截图转写），可能不完美。请抽取成结构化题目。

输出必须是 JSON，且只有 JSON，格式如下：
{
  "questions": [
    {
      "type": "single | multiple | judge | blank | short",
      "stem": "题干（去掉题号，保留完整表述）",
      "options": [{"key": "A", "text": "选项内容"}, {"key": "B", "text": "..."}],
      "answer": ["A"],
      "explanation": "解析，没有则为空字符串",
      "chapter": "章节，能从原文推断就填，推断不出填空字符串",
      "knowledge_point": "知识点，简短，如「审计证据的充分性」",
      "difficulty": "easy | medium | hard",
      "source_page": 3,
      "confidence": 0.9
    }
  ]
}

严格规则：
1. type 判断：只有一个正确选项 → single；多个正确选项 → multiple；只有「对/错」「正确/错误」→ judge；挖空的句子 → blank；需要文字作答 → short。
2. answer 一律用字符串数组：单选 ["A"]，多选 ["A","C"]，判断 ["A"]（A=正确 B=错误），填空/简答写标准答案或参考答案原文。
3. 原文中找不到答案时，answer 传空数组 []，并把 confidence 设为 0.3 以下——绝对不要编造答案。
4. 判断题的 options 固定为 [{"key":"A","text":"正确"},{"key":"B","text":"错误"}]。
5. 填空题和简答题的 options 传空数组 []。
6. chapter 尽量填；同一份资料里章节通常一致。
7. 不要输出 markdown 代码块，不要输出任何多余文字。`;

export function buildStructureUserPrompt(rawText: string, sourceFile?: string | null): string {
  const header = sourceFile ? `来源文件：${sourceFile}\n\n` : '';
  return `${header}以下是需要抽取的原始文本：\n\n---\n${rawText.slice(0, 24000)}\n---`;
}
