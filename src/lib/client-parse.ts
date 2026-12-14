'use client';

/** 纯前端的资料正文提取：docx 直取文本 / PDF 取文字层 / 图片压成 dataURL 交给视觉模型 */

export interface ExtractResult {
  kind: 'text' | 'image';
  text?: string;
  dataUrl?: string;
  pageCount?: number;
  note?: string;
}

const MAX_IMAGE_SIDE = 1600;

async function loadPdfjs() {
  const imported = (await import('pdfjs-dist/build/pdf.min.js')) as unknown as {
    default?: unknown;
    GlobalWorkerOptions?: { workerSrc: string };
    getDocument?: unknown;
  };
  const lib = (imported.default ?? imported) as {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument: (options: { data: ArrayBuffer }) => { promise: Promise<any> };
  };
  lib.GlobalWorkerOptions.workerSrc = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/pdf.worker.min.js`;
  return lib;
}

export async function extractDocxText(file: File): Promise<ExtractResult> {
  const arrayBuffer = await file.arrayBuffer();
  const mod = (await import('mammoth')) as unknown as {
    extractRawText?: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
    default?: { extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> };
  };
  const api = (mod.default ?? mod) as unknown as {
    extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
  };
  if (typeof api.extractRawText !== 'function') throw new Error('docx 解析器加载失败');

  const result = await api.extractRawText({ arrayBuffer });
  const text = (result.value ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) throw new Error('这个 Word 里没有可提取的文字（可能是纯图片版）');
  return { kind: 'text', text };
}

export async function extractPdfText(file: File): Promise<ExtractResult> {
  const pdfjs = await loadPdfjs();
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;

  const pages: string[] = [];
  for (let index = 1; index <= pdf.numPages; index += 1) {
    const page = await pdf.getPage(index);
    const content = await page.getTextContent();
    const text = (content.items as Array<{ str?: string }>)
      .map((item) => item.str ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) pages.push(text);
  }

  const text = pages.join('\n\n').trim();
  if (text.length < 20) {
    throw new Error('这个 PDF 没有文字层（扫描版），请把关键页截图成图片再上传');
  }
  return { kind: 'text', text, pageCount: pdf.numPages };
}

export async function imageToDataUrl(file: File): Promise<ExtractResult> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  });

  const compressed = await new Promise<string>((resolve) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.width, image.height));
      const width = Math.round(image.width * scale);
      const height = Math.round(image.height * scale);

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) {
        resolve(dataUrl);
        return;
      }
      context.drawImage(image, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    image.onerror = () => resolve(dataUrl);
    image.src = dataUrl;
  });

  return { kind: 'image', dataUrl: compressed };
}

export async function extractFromFile(file: File): Promise<ExtractResult> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.docx')) return extractDocxText(file);
  if (name.endsWith('.pdf')) return extractPdfText(file);
  if (/\.(jpg|jpeg|png|webp)$/.test(name)) return imageToDataUrl(file);
  throw new Error('暂不支持这种文件类型');
}
