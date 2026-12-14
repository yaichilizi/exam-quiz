import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { safeFileName } from '@/lib/utils';
import { MAX_FILES_PER_BATCH, MAX_FILE_SIZE, isAcceptedMime } from '@/lib/validation';

export const runtime = 'nodejs';
export const maxDuration = 60;

interface UploadedItem {
  batchId: string;
  fileName: string;
  ok: true;
}

interface FailedItem {
  fileName: string;
  ok: false;
  reason: string;
}

export async function POST(request: Request) {
  const { supabase, user } = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: '未登录或登录已过期' }, { status: 401 });
  }

  const form = await request.formData();
  const bankId = String(form.get('bankId') ?? '').trim();
  const files = form.getAll('files').filter((item): item is File => item instanceof File);

  if (!bankId) return NextResponse.json({ error: '缺少题库 id' }, { status: 400 });
  if (files.length === 0) return NextResponse.json({ error: '没有收到文件' }, { status: 400 });
  if (files.length > MAX_FILES_PER_BATCH) {
    return NextResponse.json(
      { error: `一次最多上传 ${MAX_FILES_PER_BATCH} 个文件，本次收到 ${files.length} 个` },
      { status: 400 }
    );
  }

  const { data: bank } = await supabase.from('banks').select('id').eq('id', bankId).maybeSingle();
  if (!bank) return NextResponse.json({ error: '题库不存在或不属于你' }, { status: 403 });

  const results: Array<UploadedItem | FailedItem> = [];

  for (const file of files) {
    if (!isAcceptedMime(file.type)) {
      results.push({
        fileName: file.name,
        ok: false,
        reason: `不支持的格式（${file.type || '未知'}），只接受 jpg / png / webp / docx / pdf`,
      });
      continue;
    }

    if (file.size > MAX_FILE_SIZE) {
      results.push({
        fileName: file.name,
        ok: false,
        reason: `文件 ${(file.size / 1024 / 1024).toFixed(1)}MB，超过单文件 20MB 上限`,
      });
      continue;
    }

    if (file.size === 0) {
      results.push({ fileName: file.name, ok: false, reason: '文件是空的' });
      continue;
    }

    const batchId = crypto.randomUUID();
    const objectPath = `${user.id}/${batchId}/${safeFileName(file.name)}`;

    const bytes = new Uint8Array(await file.arrayBuffer());
    const { error: uploadError } = await supabase.storage
      .from('uploads')
      .upload(objectPath, bytes, { contentType: file.type, upsert: false });

    if (uploadError) {
      results.push({ fileName: file.name, ok: false, reason: `上传失败：${uploadError.message}` });
      continue;
    }

    const { error: insertError } = await supabase.from('upload_batches').insert({
      id: batchId,
      user_id: user.id,
      bank_id: bankId,
      file_name: file.name,
      file_path: objectPath,
      mime_type: file.type,
      size_bytes: file.size,
      status: 'queued',
      progress: 0,
    });

    if (insertError) {
      results.push({ fileName: file.name, ok: false, reason: `建档失败：${insertError.message}` });
      continue;
    }

    results.push({ batchId, fileName: file.name, ok: true });
  }

  const successCount = results.filter((item) => item.ok).length;
  return NextResponse.json({ results, successCount });
}
