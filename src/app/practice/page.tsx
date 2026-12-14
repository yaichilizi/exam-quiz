'use client';

import { useEffect, useState } from 'react';
import { PracticeSetupClient, type PracticeCounts } from '@/components/practice/PracticeSetupClient';
import { Card, Spinner } from '@/components/ui';
import { ensureProfile, getBrowserUser } from '@/lib/client-auth';
import type { Bank, ProfilePrefs } from '@/types/domain';
import type { BankBrief } from '@/types/ui';

export default function PracticePage() {
  const [state, setState] = useState<{ banks: BankBrief[]; counts: PracticeCounts; prefs: ProfilePrefs } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const { supabase, user } = await getBrowserUser();
        if (!user) {
          window.location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/login/`);
          return;
        }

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

        if (!alive) return;
        setState({ banks, counts, prefs: profile.prefs });
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : '加载失败');
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  if (error) return <Card className="p-6 text-sm text-rose-600">{error}</Card>;

  if (!state) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500">
        <Spinner className="mr-2" /> 正在加载题库…
      </div>
    );
  }

  return <PracticeSetupClient banks={state.banks} counts={state.counts} prefs={state.prefs} />;
}
