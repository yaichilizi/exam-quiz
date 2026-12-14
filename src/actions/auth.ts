'use client';

import { z } from 'zod';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import type { FormState } from '@/actions/types';

const credentialsSchema = z.object({
  email: z.string().trim().email('邮箱格式不正确'),
  password: z.string().min(8, '密码至少 8 位').max(72, '密码最长 72 位'),
});

function translateError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) return '邮箱或密码不正确';
  if (lower.includes('email not confirmed')) return '邮箱还没验证，请查收验证邮件后再登录';
  if (lower.includes('user already registered')) return '这个邮箱已经注册过了，直接登录即可';
  if (lower.includes('password should be at least')) return '密码太短，至少 8 位';
  if (lower.includes('rate limit') || lower.includes('too many')) return '尝试太频繁，请稍等一会儿再试';
  return message;
}

function safeNext(raw: FormDataEntryValue | null): string {
  const value = typeof raw === 'string' ? raw : '';
  if (!value.startsWith('/') || value.startsWith('//')) return '/';
  return value;
}

function go(path: string) {
  if (typeof window === 'undefined') return;
  const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
  if (path.startsWith('/')) {
    window.location.assign(`${base}${path}`);
  } else {
    window.location.assign(path);
  }
}

export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = credentialsSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? '请检查输入' };
  }

  const supabase = createSupabaseBrowserClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) return { error: translateError(error.message) };

  go(safeNext(formData.get('next')));
  return { message: '登录成功' };
}

export async function signUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = credentialsSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? '请检查输入' };
  }

  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) return { error: translateError(error.message) };

  // 项目开启了「邮箱验证」时不会直接返回 session，需要提示用户去收邮件
  if (!data.session) {
    return { message: '注册成功，请到邮箱点击验证链接后再回来登录' };
  }

  go(safeNext(formData.get('next')));
  return { message: '注册成功' };
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get('email') ?? '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: '邮箱格式不正确' };

  const supabase = createSupabaseBrowserClient();
  const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
  const origin = typeof window === 'undefined' ? '' : `${window.location.origin}${base}`;

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: origin ? `${origin}/login/` : undefined,
  });

  if (error) return { error: translateError(error.message) };
  return { message: '重置邮件已发送，请查收（也可能在垃圾箱里）' };
}

export async function signOutAction(): Promise<void> {
  try {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
  } finally {
    go('/login');
  }
}
