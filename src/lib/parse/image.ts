export interface NormalizedImage {
  base64: string;
  mime: string;
}

const MAX_SIDE = 2000;
const JPEG_QUALITY = 82;

/**
 * 图片统一压到长边 ≤2000px / JPEG 82，既省 token 也避免超出模型输入上限。
 * 压缩失败时退回原图（宁可慢一点，也不要让用户上传失败）。
 */
export async function normalizeImage(buffer: Buffer, mime: string): Promise<NormalizedImage> {
  const original: NormalizedImage = { base64: buffer.toString('base64'), mime };

  try {
    const { loadImage, createCanvas } = await import('@napi-rs/canvas');
    const image = await loadImage(buffer);
    const width = image.width;
    const height = image.height;
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height, 1));

    if (scale >= 1 && buffer.length < 1_200_000) {
      return original;
    }

    const canvas = createCanvas(Math.round(width * scale), Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    const jpeg = canvas.toBuffer('image/jpeg', JPEG_QUALITY);
    return { base64: jpeg.toString('base64'), mime: 'image/jpeg' };
  } catch {
    return original;
  }
}
