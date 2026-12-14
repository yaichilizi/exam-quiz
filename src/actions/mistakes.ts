'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import type { ActionResult } from '@/actions/types';

export async function removeMistake(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const { error } = await supabase.from('mistakes').update({ removed_at: new Date().toISOString() }).eq('id', id);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/mistakes');
  revalidatePath('/');
  return { ok: true };
}

export async function restoreMistake(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const { error } = await supabase.from('mistakes').update({ removed_at: null }).eq('id', id);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/mistakes');
  revalidatePath('/');
  return { ok: true };
}

export async function toggleMastered(id: string, mastered: boolean): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const { error } = await supabase.from('mistakes').update({ mastered }).eq('id', id);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/mistakes');
  return { ok: true };
}

export async function toggleFavorite(questionId: string, next: boolean): Promise<ActionResult> {
  const { supabase, user } = await requireUser();

  if (next) {
    const { error } = await supabase.from('favorites').upsert(
      { user_id: user.id, question_id: questionId },
      { onConflict: 'user_id,question_id' }
    );
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase.from('favorites').delete().eq('question_id', questionId);
    if (error) return { ok: false, error: error.message };
  }

  return { ok: true };
}
