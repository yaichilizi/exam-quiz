import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { Profile, ProfilePrefs } from '@/types/domain';

export type ServerSupabase = ReturnType<typeof createSupabaseServerClient>;

export const DEFAULT_PROFILE_PREFS: ProfilePrefs = {
  instantReveal: true,
  defaultTimer: false,
  defaultTimerMinutes: 30,
  defaultOrder: 'random',
};

/** 页面 / Route Handler 通用：拿到客户端与用户（可能为 null） */
export async function getSessionUser() {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/** 受保护页面用：未登录直接跳登录页 */
export async function requireUser() {
  const { supabase, user } = await getSessionUser();
  if (!user) redirect('/login');
  return { supabase, user };
}

/** 取资料；触发器漏执行时兜底补建，保证任何页面都不会因为缺 profile 崩掉 */
export async function ensureProfile(
  supabase: ServerSupabase,
  userId: string,
  email?: string | null
): Promise<Profile> {
  const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (data) {
    return data as Profile;
  }

  const fallback: Profile = {
    id: userId,
    email: email ?? null,
    display_name: email ? email.split('@')[0] : '同学',
    prefs: DEFAULT_PROFILE_PREFS,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  await supabase.from('profiles').insert({
    id: userId,
    email: email ?? null,
    display_name: fallback.display_name,
    prefs: DEFAULT_PROFILE_PREFS,
  });

  return fallback;
}
