import mammoth from 'mammoth';

export interface DocxExtract {
  text: string;
  pageCount: number;
}

/** docx 直接抽原始文本（不解析样式，够用且最稳） */
export async function extractDocx(buffer: Buffer): Promise<DocxExtract> {
  const result = await mammoth.extractRawText({ buffer });
  const text = String(result?.value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!text) {
    throw new Error('这个 Word 文档里没有可提取的文字（可能是纯图片版），请改成上传截图或导出为 PDF');
  }

  return { text, pageCount: 1 };
}
