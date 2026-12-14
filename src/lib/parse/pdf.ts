import { MAX_PDF_PAGES } from '@/lib/validation';

export interface PdfImage {
  base64: string;
  mime: string;
  page: number;
}

export interface PdfExtract {
  text: string;
  pageCount: number;
  /** 没有文字层、需要 OCR 的页码 */
  scannedPages: number[];
  /** 已渲染成图片的扫描页（受页数上限保护） */
  images: PdfImage[];
}

const MAX_SIDE = 2000;
const MAX_IMAGE_BASE64_BYTES = 3_800_000;

async function renderPageToPng(doc: unknown, pageNumber: number): Promise<PdfImage> {
  const { createCanvas } = await import('@napi-rs/canvas');
  const page = await (doc as { getPage: (n: number) => Promise<unknown> }).getPage(pageNumber);

  const pageAny = page as {
    getViewport: (o: { scale: number }) => { width: number; height: number };
    render: (o: { canvasContext: unknown; viewport: unknown }) => { promise: Promise<void> };
  };

  const base = pageAny.getViewport({ scale: 1 });
  const scale = Math.min(2.2, MAX_SIDE / Math.max(base.width, base.height, 1));
  const viewport = pageAny.getViewport({ scale });

  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, Math.ceil(viewport.width), Math.ceil(viewport.height));

  await pageAny.render({ canvasContext: ctx, viewport }).promise;
  const png = canvas.toBuffer('image/png');

  return { base64: png.toString('base64'), mime: 'image/png', page: pageNumber };
}

/**
 * PDF 解析：先吃文字层，每页字符过少判定为扫描页，扫描页再渲染成图交给视觉模型。
 * 页数超过 MAX_PDF_PAGES 只处理前 N 页，避免单次请求超时。
 */
export async function extractPdf(buffer: Buffer): Promise<PdfExtract> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.js')) as any;

  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;

  const totalPages = Math.min(doc.numPages as number, MAX_PDF_PAGES);
  const textChunks: string[] = [];
  const scannedPages: number[] = [];

  for (let i = 1; i <= totalPages; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const pageText = (content.items as Array<{ str?: string }>)
      .map((item) => item.str ?? '')
      .join(' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{2,}/g, '\n')
      .trim();

    if (pageText.length < 40) {
      scannedPages.push(i);
    } else {
      textChunks.push(`【第 ${i} 页】\n${pageText}`);
    }
  }

  const images: PdfImage[] = [];
  for (const pageNumber of scannedPages.slice(0, 15)) {
    try {
      const image = await renderPageToPng(doc, pageNumber);
      if (image.base64.length <= MAX_IMAGE_BASE64_BYTES) images.push(image);
    } catch {
      // 单页渲染失败不影响其他页，最终如果整份都渲染失败会由上层给出明确提示
    }
  }

  const text = textChunks.join('\n\n');
  if (!text && images.length === 0) {
    throw new Error('这个 PDF 既没有文字层也无法渲染成图片，请检查文件是否损坏');
  }

  return { text, pageCount: doc.numPages as number, scannedPages, images };
}
