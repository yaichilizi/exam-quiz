import { ensureProfile, requireUser } from '@/lib/auth';
import { PracticeSetupClient, type PracticeCounts } from '@/components/practice/PracticeSetupClient';
import type { Bank } from '@/types/domain';
import type { BankBrief } from '@/types/ui';

export const dynamic = 'force-dynamic';

export default async function PracticePage() {
  const { supabase, user } = await requireUser();
  const profile = await ensureProfile(supabase, user.id, user.email);

  const [{ data: bankData }, { data: questionRows }] = await Promise.all([
    supabase.from('banks').select('*').order('created_at', { ascending: true }),
    supabase.from('questions').select('bank_id, chapter, type').eq('status', 'published'),
  ]);

  const banks: BankBrief[] = ((bankData ?? []) as Bank[]).map((bank) => ({ id: bank.id, name: bank.name }));

  const counts: PracticeCounts = { byChapterType: {}, byBank: {}, chaptersByBank: {} };

  ((questionRows ?? []) as Array<{ bank_id: string; chapter: string | null; type: string }>).forEach((row) => {
    const chapter = (row.chapter ?? '').trim();
    const key = `${row.bank_id}|${chapter}|${row.type}`;
    counts.byChapterType[key] = (counts.byChapterType[key] ?? 0) + 1;
    counts.byBank[row.bank_id] = (counts.byBank[row.bank_id] ?? 0) + 1;

    if (chapter) {
      const list = counts.chaptersByBank[row.bank_id] ?? [];
      if (!list.includes(chapter)) list.push(chapter);
      counts.chaptersByBank[row.bank_id] = list;
    }
  });

  return <PracticeSetupClient banks={banks} counts={counts} prefs={profile.prefs} />;
}
