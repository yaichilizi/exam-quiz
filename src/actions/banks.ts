'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { bankSchema } from '@/lib/validation';
import type { ActionResult, CreateBankResult } from '@/actions/types';

export async function createBank(input: {
  name: string;
  subject?: string | null;
  description?: string | null;
  color?: string;
}): Promise<CreateBankResult> {
  const { supabase, user } = await requireUser();

  const parsed = bankSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? '输入有误' };
  }

  const { data, error } = await supabase
    .from('banks')
    .insert({
      user_id: user.id,
      name: parsed.data.name,
      subject: parsed.data.subject?.trim() || parsed.data.name,
      description: parsed.data.description?.trim() || null,
      color: parsed.data.color ?? '#2563eb',
    })
    .select('id')
    .single();

  if (error) return { ok: false, error: error.message };

  revalidatePath('/');
  revalidatePath('/bank');
  revalidatePath('/practice');
  return { ok: true, id: (data as { id: string }).id };
}

export async function updateBank(input: {
  id: string;
  name: string;
  subject?: string | null;
  description?: string | null;
  color?: string;
}): Promise<ActionResult> {
  const { supabase } = await requireUser();

  const parsed = bankSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? '输入有误' };
  }

  const { error } = await supabase
    .from('banks')
    .update({
      name: parsed.data.name,
      subject: parsed.data.subject?.trim() || parsed.data.name,
      description: parsed.data.description?.trim() || null,
      ...(parsed.data.color ? { color: parsed.data.color } : {}),
    })
    .eq('id', input.id);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/');
  revalidatePath('/bank');
  return { ok: true };
}

export async function deleteBank(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();

  const { error } = await supabase.from('banks').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };

  revalidatePath('/');
  revalidatePath('/bank');
  revalidatePath('/practice');
  revalidatePath('/mistakes');
  return { ok: true };
}
