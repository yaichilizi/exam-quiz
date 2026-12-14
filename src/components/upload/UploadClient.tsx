'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Badge, Button, Card, EmptyState, Field, Progress, Select, Spinner } from '@/components/ui';
import { ReviewList } from '@/components/upload/ReviewList';
import { CreateBankButton } from '@/components/bank/BankSheets';
import { formatBytes } from '@/lib/utils';
import type { BatchBrief, BankBrief } from '@/types/ui';
import type { Question } from '@/types/domain';

const MAX_FILES = 10;
const MAX_SIZE = 20 * 1024 * 1024;
const ACCEPT_ATTR = '.jpg,.jpeg,.png,.webp,.docx,.pdf';
const FILE_PATTERN = /\.(jpg|jpeg|png|webp|docx|pdf)$/i;

type QueueStatus = 'waiting' | 'uploading' | 'parsing' | 'structuring' | 'done' | 'failed';

interface QueueItem {
  key: string;
  file?: File;
  fileName: string;
  size: number;
  status: QueueStatus;
  progress: number;
  message?: string;
  batchId?: string;
}

const STATUS_TEXT: Record<QueueStatus, string> = {
  waiting: '排队中',
  uploading: '上传中',
  parsing: '识别文字',
  structuring: '抽取题目',
  done: '已完成',
  failed: '失败',
};

function uploadFile(file: File, bankId: string, onProgress: (percent: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = () => reject(new Error('网络中断，上传失败'));
    xhr.onload = () => {
      let json: { results?: Array<{ ok: boolean; batchId?: string; reason?: string }>; error?: string } = {};
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        reject(new Error(`上传失败（HTTP ${xhr.status}）`));
        return;
      }
      const first = json.results?.[0];
      if (xhr.status >= 200 && xhr.status < 300 && first?.ok && first.batchId) {
        resolve(first.batchId);
        return;
      }
      reject(new Error(first?.reason ?? json.error ?? `上传失败（HTTP ${xhr.status}）`));
    };

    const formData = new FormData();
    formData.append('bankId', bankId);
    formData.append('files', file);
    xhr.send(formData);
  });
}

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
  const router = useRouter();
  const [tab, setTab] = useState<'upload' | 'review'>(drafts.length > 0 ? 'review' : 'upload');
  const [bankId, setBankId] = useState(defaultBankId ?? banks[0]?.id ?? '');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const queueRef = useRef<QueueItem[]>([]);
  const runningRef = useRef(false);

  const commit = useCallback((updater: (prev: QueueItem[]) => QueueItem[]) => {
    queueRef.current = updater(queueRef.current);
    setQueue(queueRef.current);
  }, []);

  const patchItem = useCallback(
    (key: string, patch: Partial<QueueItem>) => {
      commit((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
    },
    [commit]
  );

  const pollBatch = useCallback(
    async (batchId: string, key: string) => {
      try {
        const response = await fetch(`/api/batch/${batchId}`, { cache: 'no-store' });
        if (!response.ok) return;
        const json = (await response.json()) as { batch?: { status: string; progress: number } };
        if (!json.batch) return;
        if (json.batch.status === 'extracting') {
          patchItem(key, { status: 'parsing', progress: Math.max(15, json.batch.progress) });
        }
        if (json.batch.status === 'structuring') {
          patchItem(key, { status: 'structuring', progress: Math.max(70, json.batch.progress) });
        }
      } catch {
        // 轮询失败不打断主流程
      }
    },
    [patchItem]
  );

  const runPipeline = useCallback(
    async (batchId: string, key: string) => {
      const timer = window.setInterval(() => {
        void pollBatch(batchId, key);
      }, 1500);

      try {
        const parseResponse = await fetch('/api/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ batchId }),
        });
        if (!parseResponse.ok) {
          const json = (await parseResponse.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? '识别文字失败');
        }

        patchItem(key, { status: 'structuring', progress: 70 });

        const structureResponse = await fetch('/api/structure', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ batchId }),
        });
        if (!structureResponse.ok) {
          const json = (await structureResponse.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? '抽取题目失败');
        }

        patchItem(key, { status: 'done', progress: 100, message: undefined });
        router.refresh();
      } catch (unknownError) {
        const message = unknownError instanceof Error ? unknownError.message : '处理失败';
        patchItem(key, { status: 'failed', message });
      } finally {
        window.clearInterval(timer);
      }
    },
    [patchItem, pollBatch, router]
  );

  const processQueue = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;

    try {
      for (;;) {
        const next = queueRef.current.find((item) => item.status === 'waiting');
        if (!next) break;

        if (next.batchId) {
          patchItem(next.key, { status: 'parsing', progress: 15, message: undefined });
          await runPipeline(next.batchId, next.key);
          continue;
        }

        patchItem(next.key, { status: 'uploading', progress: 0, message: undefined });

        try {
          if (!next.file) throw new Error('文件已失效，请重新选择');
          const uploadedBatchId = await uploadFile(next.file, bankId, (percent) =>
            patchItem(next.key, { progress: percent })
          );
          patchItem(next.key, { status: 'parsing', progress: 15, batchId: uploadedBatchId });
          await runPipeline(uploadedBatchId, next.key);
        } catch (unknownError) {
          const message = unknownError instanceof Error ? unknownError.message : '上传失败';
          patchItem(next.key, { status: 'failed', message });
        }
      }
    } finally {
      runningRef.current = false;
    }
  }, [bankId, patchItem, runPipeline]);

  const pendingCount = queue.filter((item) => item.status === 'waiting').length;
  const busyCount = queue.filter(
    (item) => item.status === 'uploading' || item.status === 'parsing' || item.status === 'structuring'
  ).length;

  useEffect(() => {
    if (pendingCount > 0) void processQueue();
  }, [pendingCount, processQueue]);

  function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);

    const existing = queueRef.current.filter((item) => item.status !== 'failed').length;
    const incoming = Array.from(files);

    if (existing + incoming.length > MAX_FILES) {
      setError(`一次最多上传 ${MAX_FILES} 个文件，当前队列已有 ${existing} 个`);
      return;
    }

    const accepted: QueueItem[] = [];
    const rejected: string[] = [];

    incoming.forEach((file) => {
      if (!FILE_PATTERN.test(file.name)) {
        rejected.push(`${file.name}：格式不支持`);
        return;
      }
      if (file.size > MAX_SIZE) {
        rejected.push(`${file.name}：${formatBytes(file.size)}，超过 20MB`);
        return;
      }
      if (file.size === 0) {
        rejected.push(`${file.name}：文件是空的`);
        return;
      }
      accepted.push({
        key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        fileName: file.name,
        size: file.size,
        status: 'waiting',
        progress: 0,
      });
    });

    if (rejected.length > 0) setError(rejected.join('；'));
    if (accepted.length === 0) return;

    commit((prev) => [...prev, ...accepted]);
  }

  const reviewCount = drafts.length;

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-[22px] font-semibold text-slate-900">上传资料</h1>
        <p className="mt-1 text-sm text-slate-500">截图 / 拍照 / Word / PDF，自动识别题目，校对后入库</p>
      </header>

      <div className="flex rounded-xl bg-slate-100 p-1">
        {(
          [
            { value: 'upload', label: `上传资料${busyCount > 0 ? ` · ${busyCount}` : ''}` },
            { value: 'review', label: `待校对${reviewCount > 0 ? ` · ${reviewCount}` : ''}` },
          ] as const
        ).map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setTab(item.value)}
            className={
              tab === item.value
                ? 'min-h-touch flex-1 rounded-lg bg-white text-sm font-medium text-slate-900 shadow-sm'
                : 'min-h-touch flex-1 rounded-lg text-sm text-slate-500'
            }
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'upload' ? (
        banks.length === 0 ? (
          <Card>
            <EmptyState
              icon="📚"
              title="先建一个题库"
              description="上传的资料要归到一个科目下，比如「审计学」。"
              action={<CreateBankButton label="创建题库" />}
            />
          </Card>
        ) : (
          <Card className="space-y-4 p-4">
            <Field label="上传到哪个题库">
              <Select value={bankId} onChange={(event) => setBankId(event.target.value)}>
                {banks.map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.name}
                  </option>
                ))}
              </Select>
            </Field>

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                addFiles(event.dataTransfer.files);
              }}
              onClick={() => inputRef.current?.click()}
              className={
                dragging
                  ? 'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-400 bg-blue-50/60 px-4 py-9 text-center'
                  : 'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-4 py-9 text-center'
              }
            >
              <div className="text-3xl">📄</div>
              <div className="mt-2 text-sm font-medium text-slate-800">点这里选择文件，或直接拖进来</div>
              <div className="mt-1 text-xs text-slate-500">
                支持 jpg / png / webp / docx / pdf，单个 ≤ 20MB，一次最多 {MAX_FILES} 个
              </div>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept={ACCEPT_ATTR}
                className="hidden"
                onChange={(event) => {
                  addFiles(event.target.files);
                  event.target.value = '';
                }}
              />
            </div>

            {error ? <Alert tone="error">{error}</Alert> : null}

            {queue.length > 0 ? (
              <div className="space-y-2">
                {queue.map((item) => (
                  <div key={item.key} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-800">{item.fileName}</div>
                        <div className="break-words text-xs text-slate-500">
                          {formatBytes(item.size)}
                          {item.message ? ` · ${item.message}` : ''}
                        </div>
                      </div>
                      <div className="shrink-0">
                        {item.status === 'done' ? (
                          <Badge tone="green">完成</Badge>
                        ) : item.status === 'failed' ? (
                          <Badge tone="rose">失败</Badge>
                        ) : (
                          <span className="flex items-center gap-1.5 text-xs text-slate-500">
                            {item.status !== 'waiting' ? <Spinner className="h-3 w-3" /> : null}
                            {STATUS_TEXT[item.status]}
                          </span>
                        )}
                      </div>
                    </div>

                    {item.status !== 'waiting' && item.status !== 'done' && item.status !== 'failed' ? (
                      <Progress value={item.progress} className="mt-2" />
                    ) : null}

                    {item.status === 'failed' ? (
                      <div className="mt-2 flex gap-2">
                        {item.batchId ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              patchItem(item.key, { status: 'waiting', progress: 0, message: undefined });
                              void processQueue();
                            }}
                          >
                            重试解析
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            commit((prev) => prev.filter((queueItem) => queueItem.key !== item.key))
                          }
                        >
                          移除
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}

            {queue.some((item) => item.status === 'done') ? (
              <Button full onClick={() => setTab('review')}>
                去校对（{queue.filter((item) => item.status === 'done').length} 个文件已完成）
              </Button>
            ) : null}
          </Card>
        )
      ) : (
        <ReviewList drafts={drafts} batches={batches} onFinish={() => setTab('review')} />
      )}
    </div>
  );
}
