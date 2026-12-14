import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { visionToText } from '@/lib/ai/provider';
import { extractFile } from '@/lib/parse/router';
import { MAX_PDF_PAGES } from '@/lib/validation';
import type { UploadBatch } from '@/types/domain';

export const runtime = 'nodejs';
export const maxDuration = 60;

const VISION_BATCH_SIZE = 4;

export async function POST(request: Request) {
  const { supabase, user } = await getSessionUser();
  if (!user) return NextResponse.json({ error: '未登录或登录已过期' }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { batchId?: string };
  const batchId = String(body.batchId ?? '');
  if (!batchId) return NextResponse.json({ error: '缺少 batchId' }, { status: 400 });

  const { data: batchData } = await supabase.from('upload_batches').select('*').eq('id', batchId).maybeSingle();
  const batch = (batchData ?? null) as UploadBatch | null;
  if (!batch) return NextResponse.json({ error: '批次不存在' }, { status: 404 });

  const fail = async (message: string, status = 500) => {
    await supabase
      .from('upload_batches')
      .update({ status: 'failed', error_message: message, progress: 0 })
      .eq('id', batchId);
    return NextResponse.json({ error: message }, { status });
  };

  await supabase
    .from('upload_batches')
    .update({ status: 'extracting', progress: 15, error_message: null })
    .eq('id', batchId);

  try {
    const { data: blob, error: downloadError } = await supabase.storage
      .from('uploads')
      .download(batch.file_path);

    if (downloadError || !blob) {
      return await fail(`读取文件失败：${downloadError?.message ?? '文件不存在'}`);
    }

    const buffer = Buffer.from(await blob.arrayBuffer());
    const extracted = await extractFile(buffer, batch.mime_type);

    let text = extracted.text;
    let pageCount = extracted.pageCount;

    if (extracted.images.length > 0) {
      await supabase
        .from('upload_batches')
        .update({ status: 'extracting', progress: 40 })
        .eq('id', batchId);

      const chunks: string[] = [];
      const images = extracted.images.slice(0, MAX_PDF_PAGES);

      for (let i = 0; i < images.length; i += VISION_BATCH_SIZE) {
        const group = images.slice(i, i + VISION_BATCH_SIZE);
        const chunkText = await visionToText(
          group.map((image) => ({ base64: image.base64, mime: image.mime, page: image.page })),
          batch.mime_type === 'application/pdf'
            ? '这是 PDF 的扫描页，请逐页按顺序转写'
            : '这是复习资料的截图或拍照，请完整转写'
        );
        if (chunkText.trim()) chunks.push(chunkText.trim());
      }

      if (chunks.length > 0) {
        text = [text, ...chunks].filter(Boolean).join('\n\n');
      }

      if (!text) {
        return await fail('图片没有识别出任何文字，请换一张更清晰的照片');
      }

      pageCount = Math.max(pageCount, images.length);
    }

    if (!text.trim()) {
      return await fail('没有从文件里提取到文字，请确认文件内容是否为空');
    }

    const { error: updateError } = await supabase
      .from('upload_batches')
      .update({
        status: 'structuring',
        progress: 70,
        ocr_text: text.slice(0, 200000),
        page_count: pageCount,
        error_message: null,
      })
      .eq('id', batchId);

    if (updateError) return await fail(`保存解析结果失败：${updateError.message}`);

    return NextResponse.json({ ok: true, chars: text.length, pageCount });
  } catch (error) {
    const message = error instanceof Error ? error.message : '解析失败';
    return await fail(message);
  }
}
