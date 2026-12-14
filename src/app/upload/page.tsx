import { requireUser } from '@/lib/auth';
import { UploadClient } from '@/components/upload/UploadClient';
import type { Question } from '@/types/domain';
import type { BankBrief, BatchBrief } from '@/types/ui';

export const dynamic = 'force-dynamic';

export default async function UploadPage() {
  const { supabase } = await requireUser();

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

  const banks: BankBrief[] = ((bankData ?? []) as Array<{ id: string; name: string }>).map((bank) => ({
    id: bank.id,
    name: bank.name,
  }));

  const batches: BatchBrief[] = (
    (batchData ?? []) as Array<{
      id: string;
      bank_id: string;
      file_name: string;
      status: string;
      progress: number;
      error_message: string | null;
      question_count: number;
    }>
  ).map((batch) => ({
    id: batch.id,
    bankId: batch.bank_id,
    fileName: batch.file_name,
    status: batch.status,
    progress: batch.progress,
    errorMessage: batch.error_message,
    questionCount: batch.question_count,
  }));

  const drafts = (draftData ?? []) as Question[];

  return <UploadClient banks={banks} batches={batches} drafts={drafts} defaultBankId={banks[0]?.id ?? null} />;
}
