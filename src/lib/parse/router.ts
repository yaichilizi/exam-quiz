import { extractDocx } from '@/lib/parse/docx';
import { extractPdf } from '@/lib/parse/pdf';
import { normalizeImage } from '@/lib/parse/image';

export interface ExtractImage {
  base64: string;
  mime: string;
  page?: number;
}

export interface ExtractResult {
  /** 直接抽取出的文字（docx / 文字层 PDF / 已转写的图片） */
  text: string;
  pageCount: number;
  /** 需要交给视觉模型的图片（图片文件、扫描页） */
  images: ExtractImage[];
  /** 内容类型，便于前端提示 */
  kind: 'docx' | 'pdf-text' | 'pdf-scanned' | 'pdf-mixed' | 'image';
}

export async function extractFile(buffer: Buffer, mime: string): Promise<ExtractResult> {
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const result = await extractDocx(buffer);
    return { text: result.text, pageCount: result.pageCount, images: [], kind: 'docx' };
  }

  if (mime === 'application/pdf') {
    const result = await extractPdf(buffer);
    const kind = result.images.length === 0 ? 'pdf-text' : result.text ? 'pdf-mixed' : 'pdf-scanned';
    return { text: result.text, pageCount: result.pageCount, images: result.images, kind };
  }

  if (mime.startsWith('image/')) {
    const image = await normalizeImage(buffer, mime);
    return { text: '', pageCount: 1, images: [{ ...image, page: 1 }], kind: 'image' };
  }

  throw new Error(`暂不支持的文件类型：${mime}`);
}
