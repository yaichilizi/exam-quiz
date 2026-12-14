'use client';

import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Profile, ProfilePrefs } from '@/types/domain';
import type { SupabaseClient, User } from '@supabase/supabase-js';

export const DEFAULT_PROFILE_PREFS: ProfilePrefs = {
  instantReveal: true,
  defaultTimer: false,
  defaultTimerMinutes: 30,
  defaultOrder: 'random',
};

/** 浏览器端：拿客户端与当前用户（可能未登录） */
export async function getBrowserUser(): Promise<{ supabase: SupabaseClient; user: User | null }> {
  const supabase = createSupabaseBrowserClient();
  const { data } = await supabase.auth.getUser();
  return { supabase, user: data.user ?? null };
}

/** 需要登录的函数用：未登录直接抛错，由调用方提示“请先登录” */
export async function requireUserClient(): Promise<{ supabase: SupabaseClient; user: User }> {
  const { supabase, user } = await getBrowserUser();
  if (!user) throw new Error('登录状态已失效，请重新登录');
  return { supabase, user };
}

/** 保证 profile 存在（触发器漏执行时兜底），纯前端版 */
export async function ensureProfile(
  supabase: SupabaseClient,
  userId: string,
  email?: string | null
): Promise<Profile> {
  const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (data) return data as Profile;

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
