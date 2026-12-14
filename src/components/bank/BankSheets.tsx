'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createBank, updateBank } from '@/actions/banks';
import { Alert, Button, Field, Input, Sheet, Spinner, Textarea } from '@/components/ui';

const COLORS = ['#2563eb', '#0f766e', '#7c3aed', '#b45309', '#be123c', '#334155'];

export function CreateBankButton({
  label = '新建题库',
  variant = 'primary',
  full,
}: {
  label?: string;
  variant?: 'primary' | 'secondary' | 'ghost';
  full?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(COLORS[0]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await createBank({ name, subject, description, color });
    setBusy(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setOpen(false);
    setName('');
    setSubject('');
    setDescription('');
    router.refresh();
    router.push(`/bank?bankId=${result.id}`);
  }

  return (
    <>
      <Button variant={variant} full={full} onClick={() => setOpen(true)}>
        {label}
      </Button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="新建题库"
        description="一个科目一个题库，比如「审计学 · 期末」"
        footer={
          <Button type="submit" form="create-bank-form" full disabled={busy}>
            {busy ? <Spinner className="border-white/40 border-t-white" /> : null}
            创建题库
          </Button>
        }
      >
        <form id="create-bank-form" onSubmit={handleSubmit} className="space-y-4">
          <Field label="题库名称" required hint="例如：审计学、财务管理、大学英语四级">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="审计学" required maxLength={40} />
          </Field>
          <Field label="科目" hint="不填就和题库名称一致">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="审计学" maxLength={40} />
          </Field>
          <Field label="备注" hint="选填，比如资料范围">
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="第 1-5 章，含往年真题"
              maxLength={500}
              rows={2}
            />
          </Field>
          <div>
            <div className="mb-1.5 text-sm font-medium text-slate-700">卡片颜色</div>
            <div className="flex gap-2">
              {COLORS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setColor(item)}
                  aria-label={`选择颜色 ${item}`}
                  className={
                    color === item
                      ? 'h-9 w-9 rounded-full ring-2 ring-offset-2 ring-slate-400'
                      : 'h-9 w-9 rounded-full ring-1 ring-slate-200'
                  }
                  style={{ backgroundColor: item }}
                />
              ))}
            </div>
          </div>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </form>
      </Sheet>
    </>
  );
}

export function EditBankButton({
  bank,
}: {
  bank: { id: string; name: string; subject: string | null; description: string | null; color: string };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(bank.name);
  const [subject, setSubject] = useState(bank.subject ?? '');
  const [description, setDescription] = useState(bank.description ?? '');

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await updateBank({ id: bank.id, name, subject, description });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        编辑
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="编辑题库"
        footer={
          <Button type="submit" form="edit-bank-form" full disabled={busy}>
            {busy ? <Spinner className="border-white/40 border-t-white" /> : null}
            保存
          </Button>
        }
      >
        <form id="edit-bank-form" onSubmit={handleSubmit} className="space-y-4">
          <Field label="题库名称" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} />
          </Field>
          <Field label="科目">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={40} />
          </Field>
          <Field label="备注">
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} />
          </Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </form>
      </Sheet>
    </>
  );
}
