'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { updatePassword, updateProfile } from '@/actions/profile';
import { signOutAction } from '@/actions/auth';
import { Alert, Button, Card, Field, Input, Segmented, Spinner } from '@/components/ui';
import { DEFAULT_AI_CONFIG, readAiConfig, saveAiConfig } from '@/lib/client-ai';
import { exportQuestions } from '@/lib/client-export';
import { cn } from '@/lib/utils';
import type { Profile, ProfilePrefs } from '@/types/domain';

export function SettingsClient({
  profile,
  stats,
}: {
  profile: Profile;
  stats: { banks: number; questions: number; mistakes: number; sessions: number };
}) {
  const router = useRouter();

  const [displayName, setDisplayName] = useState(profile.display_name ?? '');
  const [prefs, setPrefs] = useState<ProfilePrefs>(profile.prefs);
  const [savingName, setSavingName] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [ai, setAi] = useState(() => readAiConfig());

  async function saveName() {
    setSavingName(true);
    setError(null);
    setMessage(null);
    const result = await updateProfile({ display_name: displayName });
    setSavingName(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage('昵称已更新');
    router.refresh();
  }

  async function savePrefs(next: ProfilePrefs) {
    setPrefs(next);
    setSavingPrefs(true);
    setError(null);
    const result = await updateProfile({ prefs: next });
    setSavingPrefs(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage('偏好已保存');
  }

  async function changePassword() {
    if (password.length < 8) {
      setError('密码至少 8 位');
      return;
    }
    setSavingPassword(true);
    setError(null);
    setMessage(null);
    const result = await updatePassword(password);
    setSavingPassword(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPassword('');
    setMessage('密码已修改，下次登录用新密码');
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-[22px] font-semibold text-slate-900">账号与偏好</h1>
        <p className="mt-1 text-sm text-slate-500">同一账号在手机、平板、电脑登录，数据自动同步</p>
      </header>

      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <Card className="space-y-4 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-lg font-semibold text-white">
            {(displayName || profile.email || '我').slice(0, 1)}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-slate-900">{displayName || '未设置昵称'}</div>
            <div className="truncate text-xs text-slate-500">{profile.email ?? '—'}</div>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2 text-center">
          {[
            { label: '题库', value: stats.banks },
            { label: '题目', value: stats.questions },
            { label: '错题', value: stats.mistakes },
            { label: '测试', value: stats.sessions },
          ].map((item) => (
            <div key={item.label} className="rounded-xl bg-slate-50 py-2">
              <div className="text-base font-semibold text-slate-900">{item.value}</div>
              <div className="text-xs text-slate-500">{item.label}</div>
            </div>
          ))}
        </div>

        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="昵称">
              <Input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={40} />
            </Field>
          </div>
          <Button variant="secondary" onClick={saveName} disabled={savingName}>
            {savingName ? <Spinner className="h-3 w-3" /> : null}
            保存
          </Button>
        </div>
      </Card>

      <Card className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">刷题偏好</h2>
          {savingPrefs ? <span className="text-xs text-slate-400">保存中…</span> : null}
        </div>

        <Field label="默认答题模式" hint="即时模式适合日常刷题，考试模式适合模拟测验">
          <Segmented
            value={prefs.instantReveal ? 'instant' : 'exam'}
            onChange={(next) =>
              savePrefs({ ...prefs, instantReveal: next === 'instant' } as ProfilePrefs)
            }
            options={[
              { value: 'instant', label: '即时看答案' },
              { value: 'exam', label: '交卷后看' },
            ]}
          />
        </Field>

        <Field label="默认出题顺序">
          <Segmented
            value={prefs.defaultOrder}
            onChange={(next) => savePrefs({ ...prefs, defaultOrder: next })}
            options={[
              { value: 'random', label: '随机' },
              { value: 'sequential', label: '按原顺序' },
            ]}
          />
        </Field>

        <div className="rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-slate-800">默认限时</div>
              <div className="text-xs text-slate-500">组卷时是否默认开启计时</div>
            </div>
            <button
              type="button"
              onClick={() => savePrefs({ ...prefs, defaultTimer: !prefs.defaultTimer })}
              className={cn('relative h-7 w-12 rounded-full transition-colors', prefs.defaultTimer ? 'bg-blue-600' : 'bg-slate-300')}
              aria-label="切换默认限时"
            >
              <span
                className={cn(
                  'absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all',
                  prefs.defaultTimer ? 'left-[22px]' : 'left-0.5'
                )}
              />
            </button>
          </div>
          {prefs.defaultTimer ? (
            <div className="mt-3 flex items-center gap-2">
              <Input
                type="number"
                min={1}
                max={600}
                value={prefs.defaultTimerMinutes}
                onChange={(event) =>
                  setPrefs({ ...prefs, defaultTimerMinutes: Math.max(1, Math.min(600, Number(event.target.value) || 30)) })
                }
                onBlur={() => savePrefs(prefs)}
                className="w-24"
              />
              <span className="text-sm text-slate-500">分钟</span>
            </div>
          ) : null}
        </div>
      </Card>

      <Card className="space-y-3 p-4">
        <h2 className="text-base font-semibold text-slate-900">AI 识别设置</h2>
        <p className="text-xs leading-relaxed text-slate-500">
          Key 只保存在这台设备的浏览器里，不会上传服务器、也不会进代码仓库。换设备登录后需要再填一次。
        </p>
        <Field label="API Key（火山方舟）" hint="形如 xxxxxxxx-xxxx-…">
          <Input
            type="password"
            value={ai.apiKey}
            onChange={(event) => setAi({ ...ai, apiKey: event.target.value.trim() })}
            placeholder="填入你自己的 Key"
            autoComplete="off"
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="视觉模型 ID" hint="识别图片/截图用">
            <Input
              value={ai.visionModel}
              onChange={(event) => setAi({ ...ai, visionModel: event.target.value.trim() })}
              placeholder="例如 doubao-vision 接入点 ID"
            />
          </Field>
          <Field label="文本模型 ID" hint="拆 Word / PDF 用">
            <Input
              value={ai.textModel}
              onChange={(event) => setAi({ ...ai, textModel: event.target.value.trim() })}
              placeholder="例如 doubao-pro 接入点 ID"
            />
          </Field>
        </div>
        <Field label="接口地址" hint="默认北京区，一般不用改">
          <Input value={ai.baseUrl} onChange={(event) => setAi({ ...ai, baseUrl: event.target.value.trim() })} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              saveAiConfig(ai);
              setMessage('AI 设置已保存到本机');
              setError(null);
            }}
          >
            保存到本机
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              const cleared = { ...DEFAULT_AI_CONFIG };
              setAi(cleared);
              saveAiConfig(cleared);
              setMessage('已清除本机的 Key');
            }}
          >
            清除 Key
          </Button>
        </div>
      </Card>

      <Card className="space-y-3 p-4">
        <h2 className="text-base font-semibold text-slate-900">数据</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                await exportQuestions({ all: true }, 'json');
              } catch (e) {
                setError(e instanceof Error ? e.message : '导出失败');
              }
            }}
            className="flex min-h-touch items-center rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            导出全部题库 JSON
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await exportQuestions({ all: true }, 'xlsx');
              } catch (e) {
                setError(e instanceof Error ? e.message : '导出失败');
              }
            }}
            className="flex min-h-touch items-center rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            导出全部题库 Excel
          </button>
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          导出的文件包含题干、选项、答案、解析、章节、知识点等字段，可以随时搬到别的工具里。
        </p>
      </Card>

      <Card className="space-y-3 p-4">
        <h2 className="text-base font-semibold text-slate-900">安全</h2>
        <Field label="修改密码" hint="至少 8 位">
          <Input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="新密码"
            autoComplete="new-password"
          />
        </Field>
        <Button variant="secondary" full onClick={changePassword} disabled={savingPassword}>
          {savingPassword ? <Spinner className="h-3 w-3" /> : null}
          更新密码
        </Button>
      </Card>

      <form action={signOutAction}>
        <Button type="submit" variant="danger" full>
          退出登录
        </Button>
      </form>

      <p className="pb-2 text-center text-xs text-slate-400">期末刷题 · Next.js + Supabase</p>
    </div>
  );
}
