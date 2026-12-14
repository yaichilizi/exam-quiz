'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { selfAssess } from '@/actions/sessions';
import { Button, Spinner } from '@/components/ui';

export function SelfAssess({
  sessionId,
  questionId,
  current,
}: {
  sessionId: string;
  questionId: string;
  current: boolean | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<'right' | 'wrong' | null>(null);

  async function mark(correct: boolean) {
    setBusy(correct ? 'right' : 'wrong');
    const result = await selfAssess(sessionId, questionId, correct);
    setBusy(null);
    if (result.ok) router.refresh();
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-slate-500">自评：</span>
      <Button
        size="sm"
        variant={current === true ? 'success' : 'secondary'}
        onClick={() => mark(true)}
        disabled={busy !== null}
      >
        {busy === 'right' ? <Spinner className="h-3 w-3" /> : null}
        答对了
      </Button>
      <Button
        size="sm"
        variant={current === false ? 'danger' : 'secondary'}
        onClick={() => mark(false)}
        disabled={busy !== null}
      >
        {busy === 'wrong' ? <Spinner className="h-3 w-3" /> : null}
        答错了
      </Button>
    </div>
  );
}
