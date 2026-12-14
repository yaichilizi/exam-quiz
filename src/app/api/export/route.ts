import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { EXPORT_MIME, exportFileName, toCsv, toJson, toXlsx, type ExportFormat } from '@/lib/export';
import type { Bank, Question } from '@/types/domain';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const FORMATS: ExportFormat[] = ['json', 'csv', 'xlsx'];

export async function GET(request: Request) {
  const { supabase, user } = await getSessionUser();
  if (!user) return NextResponse.json({ error: '未登录或登录已过期' }, { status: 401 });

  const url = new URL(request.url);
  const bankId = url.searchParams.get('bankId') ?? '';
  const all = url.searchParams.get('all') === '1';
  const formatRaw = (url.searchParams.get('format') ?? 'json') as ExportFormat;
  const format = FORMATS.includes(formatRaw) ? formatRaw : 'json';

  if (!bankId && !all) return NextResponse.json({ error: '缺少题库 id' }, { status: 400 });

  let bank: Pick<Bank, 'id' | 'name'> = { id: '', name: '全部题库' };
  if (bankId) {
    const { data: bankData } = await supabase.from('banks').select('id, name').eq('id', bankId).maybeSingle();
    if (!bankData) return NextResponse.json({ error: '题库不存在或不属于你' }, { status: 403 });
    bank = bankData as Pick<Bank, 'id' | 'name'>;
  }

  let query = supabase
    .from('questions')
    .select('*')
    .eq('status', 'published')
    .order('created_at', { ascending: true });

  if (bankId) query = query.eq('bank_id', bankId);

  const type = url.searchParams.get('type');
  const chapter = url.searchParams.get('chapter');
  const keyword = url.searchParams.get('q');
  if (type) query = query.eq('type', type);
  if (chapter) query = query.eq('chapter', chapter);
  if (keyword) query = query.ilike('stem', `%${keyword}%`);

  const { data, error } = await query.limit(5000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const questions = (data ?? []) as Question[];
  if (questions.length === 0) {
    return NextResponse.json({ error: '这个题库还没有已入库的题目，先在校对页确认入库' }, { status: 404 });
  }

  let body: Buffer | string;
  if (format === 'json') {
    body = toJson(questions);
  } else if (format === 'csv') {
    body = toCsv(questions);
  } else {
    body = await toXlsx(questions);
  }

  const fileName = exportFileName(bank.name, format);
  const encoded = encodeURIComponent(fileName);

  return new Response(body as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': EXPORT_MIME[format],
      'Content-Disposition': `attachment; filename="export.${format}"; filename*=UTF-8''${encoded}`,
      'Cache-Control': 'no-store',
    },
  });
}
