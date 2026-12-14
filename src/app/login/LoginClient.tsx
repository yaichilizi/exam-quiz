'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { resetPasswordAction, signInAction, signUpAction } from '@/actions/auth';
import { Alert, Button, Field, Input, Spinner } from '@/components/ui';

function useSafeNext(): string {
  const searchParams = useSearchParams();
  const next = searchParams?.get('next') ?? '/';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

function AuthForm({ mode, next }: { mode: 'login' | 'signup'; next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    formData.set('next', next);

    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = mode === 'login' ? await signInAction(null, formData) : await signUpAction(null, formData);
      if (result?.error) setError(result.error);
      if (result?.message) setMessage(result.message);
    } catch (unknownError) {
      const text = unknownError instanceof Error ? unknownError.message : '';
      if (text && !text.includes('NEXT_REDIRECT')) setError(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Field label="邮箱" required>
        <Input
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          placeholder="you@example.com"
          required
        />
      </Field>

      <Field label="密码" required hint={mode === 'signup' ? '至少 8 位，建议字母 + 数字' : undefined}>
        <Input
          name="password"
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          placeholder="至少 8 位"
          minLength={8}
          required
        />
      </Field>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      <Button type="submit" full size="lg" disabled={busy}>
        {busy ? <Spinner className="border-white/40 border-t-white" /> : null}
        {mode === 'login' ? '登录' : '注册并登录'}
      </Button>
    </form>
  );
}

function ResetForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await resetPasswordAction(null, formData);
      if (result?.error) setError(result.error);
      if (result?.message) setMessage(result.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Field label="注册邮箱" required hint="我们会发一封重置密码的邮件给你">
        <Input name="email" type="email" inputMode="email" placeholder="you@example.com" required />
      </Field>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}
      <Button type="submit" full disabled={busy}>
        {busy ? <Spinner /> : null}
        发送重置邮件
      </Button>
    </form>
  );
}

export default function LoginClient() {
  const next = useSafeNext();
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-slate-50 px-5 py-10">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 text-2xl text-white shadow-sm">
            刷
          </div>
          <h1 className="text-xl font-semibold text-slate-900">期末刷题</h1>
          <p className="mt-1 text-sm text-slate-500">上传复习资料，自动生成可刷的题库</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card sm:p-6">
          {mode === 'reset' ? (
            <>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">重置密码</h2>
                <button type="button" onClick={() => setMode('login')} className="text-sm text-blue-600">
                  返回登录
                </button>
              </div>
              <ResetForm />
            </>
          ) : (
            <>
              <div className="mb-5 flex rounded-xl bg-slate-100 p-1">
                {(
                  [
                    { value: 'login', label: '登录' },
                    { value: 'signup', label: '注册' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => setMode(tab.value)}
                    className={
                      mode === tab.value
                        ? 'min-h-9 flex-1 rounded-lg bg-white text-sm font-medium text-slate-900 shadow-sm'
                        : 'min-h-9 flex-1 rounded-lg text-sm text-slate-500'
                    }
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <AuthForm mode={mode} next={next} />

              <div className="mt-4 flex items-center justify-between text-sm">
                <button type="button" onClick={() => setMode('reset')} className="text-slate-500 hover:text-slate-700">
                  忘记密码？
                </button>
                {mode === 'login' ? (
                  <button type="button" onClick={() => setMode('signup')} className="text-blue-600">
                    没有账号？注册
                  </button>
                ) : (
                  <button type="button" onClick={() => setMode('login')} className="text-blue-600">
                    已有账号？登录
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs leading-relaxed text-slate-400">
          同一账号在手机、平板、电脑登录
          <br />
          题库 / 错题本 / 测试记录自动同步
        </p>
      </div>
    </div>
  );
}
