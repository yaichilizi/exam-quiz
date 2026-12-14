'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { deleteQuestion } from '@/actions/questions';
import { CreateBankButton, EditBankButton } from '@/components/bank/BankSheets';
import { ManualQuestionButton } from '@/components/bank/ManualQuestionSheet';
import { QuestionEditor } from '@/components/upload/ReviewList';
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Select } from '@/components/ui';
import { exportQuestions } from '@/lib/client-export';
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL, QUESTION_TYPE_SHORT } from '@/lib/utils';
import type { Bank, Question, QuestionType } from '@/types/domain';

const TYPES: QuestionType[] = ['single', 'multiple', 'judge', 'blank', 'short'];

export interface BankFilters {
  bankId: string;
  chapter: string;
  type: string;
  difficulty: string;
  q: string;
}

export function BankClient({
  banks,
  filters,
  questions,
  chapters,
  total,
  page,
  pageSize,
}: {
  banks: Bank[];
  filters: BankFilters;
  questions: Question[];
  chapters: string[];
  total: number;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [chapter, setChapter] = useState(filters.chapter);
  const [type, setType] = useState(filters.type);
  const [difficulty, setDifficulty] = useState(filters.difficulty);
  const [keyword, setKeyword] = useState(filters.q);
  const [bankId, setBankId] = useState(filters.bankId);

  const activeBank = useMemo(() => banks.find((bank) => bank.id === bankId) ?? null, [banks, bankId]);

  function push(next: Partial<BankFilters> & { page?: number }) {
    const params = new URLSearchParams();
    const merged: BankFilters = { ...filters, bankId, chapter, type, difficulty, q: keyword, ...next };
    if (merged.bankId) params.set('bankId', merged.bankId);
    if (merged.chapter) params.set('chapter', merged.chapter);
    if (merged.type) params.set('type', merged.type);
    if (merged.difficulty) params.set('difficulty', merged.difficulty);
    if (merged.q) params.set('q', merged.q);
    if (next.page && next.page > 1) params.set('page', String(next.page));
    router.push(`/bank?${params.toString()}`);
  }

  function reset() {
    setChapter('');
    setType('');
    setDifficulty('');
    setKeyword('');
    const params = new URLSearchParams();
    if (bankId) params.set('bankId', bankId);
    router.push(`/bank?${params.toString()}`);
  }

  async function handleDelete(id: string) {
    if (!window.confirm('删除后这道题不再出现在练习中（可在数据库层面恢复），确定删除？')) return;
    setBusy(true);
    const result = await deleteQuestion(id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const exportBase = (() => {
    const params = new URLSearchParams();
    if (bankId) params.set('bankId', bankId);
    if (chapter) params.set('chapter', chapter);
    if (type) params.set('type', type);
    if (keyword) params.set('q', keyword);
    return params;
  })();

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold text-slate-900">题库管理</h1>
          <p className="mt-1 text-sm text-slate-500">
            {activeBank ? `${activeBank.name} · 共 ${total} 道已入库题目` : `共 ${total} 道已入库题目`}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {banks.length > 0 ? <ManualQuestionButton bankId={bankId} /> : null}
          {activeBank ? <EditBankButton bank={activeBank} /> : null}
          <CreateBankButton label="+ 题库" variant="secondary" />
        </div>
      </header>

      {banks.length === 0 ? (
        <Card>
          <EmptyState
            icon="📚"
            title="还没有题库"
            description="先建一个科目题库，再上传资料生成题目。"
            action={<CreateBankButton label="创建题库" />}
          />
        </Card>
      ) : (
        <>
          <Card className="space-y-3 p-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <Field label="题库">
                <Select
                  value={bankId}
                  onChange={(event) => {
                    setBankId(event.target.value);
                    setChapter('');
                    push({ bankId: event.target.value, chapter: '', page: 1 });
                  }}
                >
                  {banks.map((bank) => (
                    <option key={bank.id} value={bank.id}>
                      {bank.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="题型">
                <Select
                  value={type}
                  onChange={(event) => {
                    setType(event.target.value);
                    push({ type: event.target.value, page: 1 });
                  }}
                >
                  <option value="">全部</option>
                  {TYPES.map((item) => (
                    <option key={item} value={item}>
                      {QUESTION_TYPE_LABEL[item]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="难度">
                <Select
                  value={difficulty}
                  onChange={(event) => {
                    setDifficulty(event.target.value);
                    push({ difficulty: event.target.value, page: 1 });
                  }}
                >
                  <option value="">全部</option>
                  <option value="easy">简单</option>
                  <option value="medium">中等</option>
                  <option value="hard">困难</option>
                </Select>
              </Field>
              <Field label="章节">
                <Select
                  value={chapter}
                  onChange={(event) => {
                    setChapter(event.target.value);
                    push({ chapter: event.target.value, page: 1 });
                  }}
                >
                  <option value="">全部</option>
                  {chapters.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                push({ q: keyword, page: 1 });
              }}
              className="flex gap-2"
            >
              <Input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="搜索题干关键词"
                inputMode="search"
              />
              <Button type="submit" variant="secondary" className="shrink-0">
                搜索
              </Button>
              <Button type="button" variant="ghost" className="shrink-0" onClick={reset}>
                重置
              </Button>
            </form>
          </Card>

          {error ? <Alert tone="error">{error}</Alert> : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-500">
              第 {page} / {totalPages} 页 · 本页 {questions.length} 题
            </div>
            <div className="flex gap-1.5">
              {(['json', 'csv', 'xlsx'] as const).map((format) => (
                <button
                  key={format}
                  type="button"
                  onClick={async () => {
                    setError(null);
                    try {
                      await exportQuestions(
                        { bankId, chapter, type, difficulty, q: keyword },
                        format
                      );
                    } catch (e) {
                      setError(e instanceof Error ? e.message : '导出失败');
                    }
                  }}
                  className="flex min-h-9 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 hover:bg-slate-50"
                >
                  导出 {format.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          {questions.length === 0 ? (
            <Card>
              <EmptyState
                icon="🔍"
                title="没有符合条件的题目"
                description="换个筛选条件试试；如果题库还是空的，先去上传资料并校对入库。"
              />
            </Card>
          ) : (
            <div className="space-y-2">
              {questions.map((question) => (
                <Card key={question.id} className="p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone="blue">{QUESTION_TYPE_SHORT[question.type]}</Badge>
                        {question.chapter ? <Badge tone="violet">{question.chapter}</Badge> : null}
                        {question.knowledge_point ? <Badge tone="slate">{question.knowledge_point}</Badge> : null}
                        <Badge tone={question.difficulty === 'hard' ? 'rose' : question.difficulty === 'easy' ? 'green' : 'amber'}>
                          {DIFFICULTY_LABEL[question.difficulty]}
                        </Badge>
                      </div>

                      <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-900">
                        {question.stem}
                      </div>

                      {question.options.length > 0 ? (
                        <div className="mt-1.5 grid gap-0.5 text-xs text-slate-600 sm:grid-cols-2">
                          {question.options.map((option) => (
                            <div
                              key={option.key}
                              className={
                                question.answer.includes(option.key)
                                  ? 'rounded px-1 text-emerald-700'
                                  : 'truncate px-1'
                              }
                            >
                              <span className="font-medium">{option.key}.</span> {option.text}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <div className="mt-1.5 text-xs text-slate-500">
                        答案：<span className="font-medium text-slate-800">{question.answer.join('、') || '—'}</span>
                        </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(question)} disabled={busy}>
                      编辑
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleDelete(question.id)} disabled={busy}>
                      删除
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {totalPages > 1 ? (
            <div className="flex items-center justify-between">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => push({ page: page - 1 })}
              >
                上一页
              </Button>
              <span className="text-xs text-slate-500">
                {page} / {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => push({ page: page + 1 })}
              >
                下一页
              </Button>
            </div>
          ) : null}
        </>
      )}

      {editing ? (
        <QuestionEditor
          question={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
