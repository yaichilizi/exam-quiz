'use client';

import { useEffect, useState } from 'react';
import { SettingsClient } from '@/components/settings/SettingsClient';
import { Card, Spinner } from '@/components/ui';
import { ensureProfile, getBrowserUser } from '@/lib/client-auth';
import type { Profile } from '@/types/domain';

export default function SettingsPage() {
  const [state, setState] = useState<{
    profile: Profile;
    stats: { banks: number; questions: number; mistakes: number; sessions: number };
  } | null>(null);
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

        const [banks, questions, mistakes, sessions] = await Promise.all([
          supabase.from('banks').select('id', { count: 'exact', head: true }),
          supabase.from('questions').select('id', { count: 'exact', head: true }).eq('status', 'published'),
          supabase.from('mistakes').select('id', { count: 'exact', head: true }).is('removed_at', null),
          supabase.from('practice_sessions').select('id', { count: 'exact', head: true }),
        ]);

        if (!alive) return;
        setState({
          profile,
          stats: {
            banks: banks.count ?? 0,
            questions: questions.count ?? 0,
            mistakes: mistakes.count ?? 0,
            sessions: sessions.count ?? 0,
          },
        });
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
        <Spinner className="mr-2" /> 正在加载…
      </div>
    );
  }

  return <SettingsClient profile={state.profile} stats={state.stats} />;
}
