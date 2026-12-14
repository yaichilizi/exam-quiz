import { requireUser } from '@/lib/auth';
import { BankClient } from '@/components/bank/BankClient';
import type { Bank, Question } from '@/types/domain';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 30;

function readParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default async function BankPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const { supabase } = await requireUser();

  const { data: bankData } = await supabase.from('banks').select('*').order('created_at', { ascending: true });
  const banks = (bankData ?? []) as Bank[];

  const bankId = readParam(searchParams.bankId) || banks[0]?.id || '';
  const chapter = readParam(searchParams.chapter);
  const type = readParam(searchParams.type);
  const difficulty = readParam(searchParams.difficulty);
  const keyword = readParam(searchParams.q).trim();
  const page = Math.max(1, Number.parseInt(readParam(searchParams.page) || '1', 10) || 1);

  if (!bankId) {
    return (
      <BankClient
        banks={[]}
        filters={{ bankId: '', chapter: '', type: '', difficulty: '', q: '' }}
        questions={[]}
        chapters={[]}
        total={0}
        page={1}
        pageSize={PAGE_SIZE}
      />
    );
  }

  let query = supabase
    .from('questions')
    .select('*', { count: 'exact' })
    .eq('status', 'published')
    .eq('bank_id', bankId);

  if (chapter) query = query.eq('chapter', chapter);
  if (type) query = query.eq('type', type);
  if (difficulty) query = query.eq('difficulty', difficulty);
  if (keyword) query = query.ilike('stem', `%${keyword}%`);

  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const [{ data: questionData, count }, { data: chapterData }] = await Promise.all([
    query.order('created_at', { ascending: false }).range(from, to),
    supabase
      .from('questions')
      .select('chapter')
      .eq('status', 'published')
      .eq('bank_id', bankId)
      .not('chapter', 'is', null)
      .limit(2000),
  ]);

  const chapters = Array.from(
    new Set(
      ((chapterData ?? []) as Array<{ chapter: string | null }>)
        .map((row) => (row.chapter ?? '').trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, 'zh-CN'));

  return (
    <BankClient
      banks={banks}
      filters={{ bankId, chapter, type, difficulty, q: keyword }}
      questions={(questionData ?? []) as Question[]}
      chapters={chapters}
      total={count ?? 0}
      page={page}
      pageSize={PAGE_SIZE}
    />
  );
}
