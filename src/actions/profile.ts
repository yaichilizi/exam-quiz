'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import type { ActionResult } from '@/actions/types';

const profileSchema = z.object({
  display_name: z.string().trim().max(40).optional(),
  prefs: z
    .object({
      instantReveal: z.boolean().optional(),
      defaultTimer: z.boolean().optional(),
      defaultTimerMinutes: z.number().int().min(1).max(600).optional(),
      defaultOrder: z.enum(['random', 'sequential']).optional(),
    })
    .optional(),
});

export async function updateProfile(input: unknown): Promise<ActionResult> {
  const { supabase, user } = await requireUser();

  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? '输入有误' };

  const { data: current } = await supabase.from('profiles').select('prefs').eq('id', user.id).maybeSingle();
  const currentPrefs = ((current ?? {}) as { prefs?: Record<string, unknown> }).prefs ?? {};

  const { error } = await supabase
    .from('profiles')
    .upsert(
      {
        id: user.id,
        email: user.email ?? null,
        ...(parsed.data.display_name ? { display_name: parsed.data.display_name } : {}),
        prefs: { ...currentPrefs, ...(parsed.data.prefs ?? {}) },
      },
      { onConflict: 'id' }
    );

  if (error) return { ok: false, error: error.message };

  revalidatePath('/settings');
  revalidatePath('/practice');
  return { ok: true };
}

export async function updatePassword(password: string): Promise<ActionResult> {
  if (password.length < 8) return { ok: false, error: '密码至少 8 位' };
  if (password.length > 72) return { ok: false, error: '密码最长 72 位' };

  const { supabase } = await requireUser();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
