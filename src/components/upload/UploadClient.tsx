'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Alert, Badge, Button, Card, EmptyState, Progress, Select, Spinner } from '@/components/ui';
import { ReviewList } from '@/components/upload/ReviewList';
import { CreateBankButton } from '@/components/bank/BankSheets';
import { ingestFile, type IngestProgress } from '@/lib/client-ingest';
import { isAiReady, readAiConfig } from '@/lib/client-ai';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { formatBytes } from '@/lib/utils';
import type { BankBrief, BatchBrief } from '@/types/ui';
import type { Question } from '@/types/domain';

const MAX_FILES = 10;
const MAX_SIZE = 20 * 1024 * 1024;
const ACCEPT_ATTR = '.jpg,.jpeg,.png,.webp,.docx,.pdf';
const FILE_PATTERN = /\.(jpg|jpeg|png|webp|docx|pdf)$/i;

type QueueStatus = 'waiting' | 'reading' | 'uploading' | 'extracting' | 'structuring' | 'saving' | 'done' | 'failed';

interface QueueItem {
  key: string;
  fileName: string;
  size: number;
  status: QueueStatus;
  progress: number;
  message?: string;
}

const STATUS_TEXT: Record<QueueStatus, string> = {
  waiting: '排队中',
  reading: '读取文件',
  uploading: '上传留档',
  extracting: '提取正文',
  structuring: 'AI 拆题',
  saving: '写入待校对',
  done: '已完成',
  failed: '失败',
};

export function UploadClient({
  banks,
  batches,
  drafts,
  defaultBankId,
}: {
  banks: BankBrief[];
  batches: BatchBrief[];
  drafts: Question[];
  defaultBankId: string | null;
}) {
  const [tab, setTab] = useState<'upload' | 'review'>(drafts.length > 0 ? 'review' : 'upload');
  const [bankId, setBankId] = useState(defaultBankId ?? banks[0]?.id ?? '');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localDrafts, setLocalDrafts] = useState<Question[]>(drafts);
  const [localBatches, setLocalBatches] = useState<BatchBrief[]>(batches);
  const [aiReady] = useState(() => isAiReady(readAiConfig()));
  const [running, setRunning] = useState(false);

  function patch(key: string, next: Partial<QueueItem>) {
    setQueue((prev) => prev.map((item) => (item.key === key ? { ...item, ...next } : item)));
  }

  async function refreshDrafts() {
    const supabase = createSupabaseBrowserClient();
    const [{ data: draftData }, { data: batchData }] = await Promise.all([
      supabase.from('questions').select('*').eq('status', 'draft').order('created_at', { ascending: true }).limit(300),
      supabase
        .from('upload_batches')
        .select('id, bank_id, file_name, status, progress, error_message, question_count')
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    setLocalDrafts((draftData ?? []) as Question[]);
    setLocalBatches(
      ((batchData ?? []) as Array<{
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
      }))
    );
  }

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);

    const incoming = Array.from(files);
    if (incoming.length > MAX_FILES) {
      setError(`一次最多 ${MAX_FILES} 个文件，已忽略多余的`);
    }
    if (!bankId) {
      setError('先选一个题库');
      return;
    }

    const accepted: File[] = [];
    const rejected: QueueItem[] = [];

    incoming.slice(0, MAX_FILES).forEach((file, index) => {
      const key = `${Date.now()}-${index}-${file.name}`;
      if (!FILE_PATTERN.test(file.name)) {
        rejected.push({ key, fileName: file.name, size: file.size, status: 'failed', progress: 0, message: '不支持的格式（只收 jpg/png/webp/docx/pdf）' });
        return;
      }
      if (file.size > MAX_SIZE) {
        rejected.push({ key, fileName: file.name, size: file.size, status: 'failed', progress: 0, message: `单个文件不能超过 ${formatBytes(MAX_SIZE)}` });
        return;
      }
      accepted.push(file);
    });

    const items: QueueItem[] = accepted.map((file, index) => ({
      key: `${Date.now()}-${index}-${file.name}-ok`,
      fileName: file.name,
      size: file.size,
      status: 'waiting',
      progress: 0,
    }));

    setQueue((prev) => [...prev, ...rejected, ...items]);
    if (accepted.length === 0) return;

    if (!isAiReady(readAiConfig())) {
      setError('还没配置 AI Key，识别会立刻失败：去「我的 → AI 识别设置」填一次（只存这台设备）');
    }

    setRunning(true);
    for (let index = 0; index < accepted.length; index += 1) {
      const file = accepted[index];
      const item = items[index];
      try {
        const result = await ingestFile(file, bankId, (state: IngestProgress) => {
          patch(item.key, { status: state.stage === 'done' ? 'done' : state.stage, progress: state.progress, message: state.note });
        });
        patch(item.key, {
          status: 'done',
          progress: 100,
          message:
            result.inserted > 0
              ? `识别出 ${result.inserted} 道题${result.skipped > 0 ? `，跳过 ${result.skipped} 条残缺` : ''}`
              : result.note ?? '没有识别到题目',
        });
      } catch (e) {
        patch(item.key, { status: 'failed', progress: 100, message: e instanceof Error ? e.message : '识别失败' });
      }
    }
    setRunning(false);
    await refreshDrafts();
    setTab('review');
  }

  const doneCount = queue.filter((item) => item.status === 'done').length;

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-slate-900">上传资料</h1>
          <p className="mt-1 text-sm text-slate-500">截图 / Word / PDF → AI 拆成题目 → 校对后入库</p>
        </div>
      </header>

      <div className="flex gap-1.5">
        <Button variant={tab === 'upload' ? 'primary' : 'secondary'} onClick={() => setTab('upload')}>
          上传
        </Button>
        <Button variant={tab === 'review' ? 'primary' : 'secondary'} onClick={() => setTab('review')}>
          待校对（{localDrafts.length}）
        </Button>
      </div>

      {!aiReady ? (
        <Alert tone="info">
          还没有配置 AI Key。文字/图片识别需要调用你本人的火山方舟 Key，Key 只保存在当前设备。
          <Link href="/settings" className="ml-1 underline">
            去设置
          </Link>
        </Alert>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}

      {tab === 'upload' ? (
        <div className="space-y-4">
          {banks.length === 0 ? (
            <Card>
              <EmptyState icon="📚" title="先建一个题库" description="识别出的题目需要挂到某个题库下。" action={<CreateBankButton label="新建题库" />} />
            </Card>
          ) : (
            <Card className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-slate-600">识别到</span>
                <Select value={bankId} onChange={(event) => setBankId(event.target.value)} className="max-w-[220px]">
                  {banks.map((bank) => (
                    <option key={bank.id} value={bank.id}>
                      {bank.name}
                    </option>
                  ))}
                </Select>
              </div>

              <label
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  void handleFiles(event.dataTransfer.files);
                }}
                className={`flex min-h-[140px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                  dragging ? 'border-blue-400 bg-blue-50' : 'border-slate-300 bg-white'
                }`}
              >
                <input
                  type="file"
                  accept={ACCEPT_ATTR}
                  multiple
                  className="hidden"
                  onChange={(event) => void handleFiles(event.target.files)}
                />
                <span className="text-2xl">📎</span>
                <span className="text-sm font-medium text-slate-800">点这里选文件，或把文件拖进来</span>
                <span className="text-xs text-slate-500">
                  jpg / png / webp / docx / pdf，单个 ≤ 20MB，一次 ≤ 10 个
                </span>
              </label>

              <p className="text-xs leading-relaxed text-slate-500">
                提示：扫描版 PDF 没有文字层，请直接截图上传；带文字层的 PDF 与 Word 会先提取文字，更省额度。
              </p>
            </Card>
          )}

          {queue.length > 0 ? (
            <section className="space-y-2">
              <div className="flex items-center justify-between text-sm text-slate-600">
                <span>识别队列</span>
                <span className="text-xs text-slate-500">
                  完成 {doneCount} / {queue.length}
                  {running ? ' · 处理中…' : ''}
                </span>
              </div>
              {queue.map((item) => (
                <Card key={item.key} className="p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-slate-900">{item.fileName}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {formatBytes(item.size)} · {item.message ?? STATUS_TEXT[item.status]}
                      </div>
                    </div>
                    <Badge tone={item.status === 'failed' ? 'rose' : item.status === 'done' ? 'green' : 'blue'}>
                      {STATUS_TEXT[item.status]}
                    </Badge>
                  </div>
                  <div className="mt-2">
                    <Progress value={Math.min(100, item.progress)} />
                  </div>
                </Card>
              ))}
            </section>
          ) : null}
        </div>
      ) : (
        <ReviewList drafts={localDrafts} batches={localBatches} onFinish={() => void refreshDrafts()} />
      )}
    </div>
  );
}
