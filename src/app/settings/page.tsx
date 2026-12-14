import { ensureProfile, requireUser } from '@/lib/auth';
import { SettingsClient } from '@/components/settings/SettingsClient';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const { supabase, user } = await requireUser();
  const profile = await ensureProfile(supabase, user.id, user.email);

  const [banks, questions, mistakes, sessions] = await Promise.all([
    supabase.from('banks').select('id', { count: 'exact', head: true }),
    supabase.from('questions').select('id', { count: 'exact', head: true }).eq('status', 'published'),
    supabase.from('mistakes').select('id', { count: 'exact', head: true }).is('removed_at', null),
    supabase.from('practice_sessions').select('id', { count: 'exact', head: true }),
  ]);

  return (
    <SettingsClient
      profile={profile}
      stats={{
        banks: banks.count ?? 0,
        questions: questions.count ?? 0,
        mistakes: mistakes.count ?? 0,
        sessions: sessions.count ?? 0,
      }}
    />
  );
}
