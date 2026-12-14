import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const { supabase, user } = await getSessionUser();
  if (!user) return NextResponse.json({ error: '未登录或登录已过期' }, { status: 401 });

  const { data, error } = await supabase
    .from('upload_batches')
    .select('id, bank_id, file_name, status, progress, error_message, question_count, page_count, updated_at')
    .eq('id', params.id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: '批次不存在' }, { status: 404 });

  return NextResponse.json({ batch: data });
}
