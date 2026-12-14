'use client';

import { useEffect, useState } from 'react';
import { UploadClient } from '@/components/upload/UploadClient';
import { Card, Spinner } from '@/components/ui';
import { getBrowserUser } from '@/lib/client-auth';
import type { BankBrief, BatchBrief } from '@/types/ui';
import type { Question } from '@/types/domain';

export default function UploadPage() {
  const [state, setState] = useState<{
    banks: BankBrief[];
    batches: BatchBrief[];
    drafts: Question[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const { supabase, user } = await getBrowserUser();
        if (!user) {
          window.location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/login/`);
          return;
        }

        const [{ data: bankData }, { data: batchData }, { data: draftData }] = await Promise.all([
          supabase.from('banks').select('id, name').order('created_at', { ascending: true }),
          supabase
            .from('upload_batches')
            .select('id, bank_id, file_name, status, progress, error_message, question_count')
            .order('created_at', { ascending: false })
            .limit(30),
          supabase
            .from('questions')
            .select('*')
            .eq('status', 'draft')
            .order('created_at', { ascending: true })
            .limit(300),
        ]);

        if (!alive) return;

        setState({
          banks: ((bankData ?? []) as Array<{ id: string; name: string }>).map((bank) => ({
            id: bank.id,
            name: bank.name,
          })),
          batches: ((batchData ?? []) as Array<{
            id: string;
            bank_id: string;
            file_name: string;
            status: string;
            progress: number;
            error_message: string | null;
            question_count: number;
          }>).map((batch) => ({
            id: batch.id,
            bankId: batch.bank_id,
            fileName: batch.file_name,
            status: batch.status,
            progress: batch.progress,
            errorMessage: batch.error_message,
            questionCount: batch.question_count,
          })),
          drafts: (draftData ?? []) as Question[],
        });
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : '加载失败');
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  if (error) return <Card className="p-6 text-sm text-rose-600">{error}</Card>;

  if (!state) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500">
        <Spinner className="mr-2" /> 正在加载…
      </div>
    );
  }

  return (
    <UploadClient
      banks={state.banks}
      batches={state.batches}
      drafts={state.drafts}
      defaultBankId={state.banks[0]?.id ?? null}
    />
  );
}
