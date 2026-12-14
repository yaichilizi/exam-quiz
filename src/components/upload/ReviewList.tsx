'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { deleteQuestion, mergeQuestions, publishQuestions, updateQuestion } from '@/actions/questions';
import { Alert, Badge, Button, Field, Input, Select, Sheet, Spinner, Textarea } from '@/components/ui';
import { DIFFICULTY_LABEL, DIFFICULTY_ORDER, QUESTION_TYPE_LABEL, optionKey } from '@/lib/utils';
import type { Difficulty, QOption, Question, QuestionType } from '@/types/domain';
import type { BatchBrief } from '@/types/ui';

const TYPES: QuestionType[] = ['single', 'multiple', 'judge', 'blank', 'short'];

function judgeOptions(): QOption[] {
  return [
    { key: 'A', text: '正确' },
    { key: 'B', text: '错误' },
  ];
}

export function ReviewList({
  drafts,
  batches,
  onFinish,
}: {
  drafts: Question[];
  batches: BatchBrief[];
  onFinish: () => void;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const batchNameById = new Map(batches.map((batch) => [batch.id, batch.fileName]));
  const allIds = drafts.map((draft) => draft.id);

  function toggleSelect(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function handlePublish(ids: string[]) {
    if (ids.length === 0) return;
    setBusy(true);
    setError(null);
    const result = await publishQuestions({ ids });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSelected([]);
    router.refresh();
    onFinish();
  }

  async function handleMerge() {
    setBusy(true);
    setError(null);
    const result = await mergeQuestions({ ids: selected });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSelected([]);
    router.refresh();
  }

  async function handleDelete(id: string) {
    if (!window.confirm('删除后这道题不会进入题库（可在题库回收站范围外恢复需重新解析），确定删除？')) return;
    setBusy(true);
    const result = await deleteQuestion(id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  const grouped = new Map<string, Question[]>();
  drafts.forEach((draft) => {
    const key = draft.batch_id ?? 'manual';
    const list = grouped.get(key) ?? [];
    list.push(draft);
    grouped.set(key, list);
  });

  if (drafts.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-12 text-center">
        <div className="text-3xl">✅</div>
        <div className="mt-2 text-base font-semibold text-slate-800">没有待校对的题目</div>
        <div className="mt-1 text-sm text-slate-500">上传资料解析完成后，结果会出现在这里，确认入库后就能刷题。</div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 -mx-4 border-b border-slate-200 bg-slate-50/95 px-4 py-2.5 backdrop-blur md:-mx-6 md:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelected(selected.length === allIds.length ? [] : allIds)}
            className="flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <span className={selected.length === allIds.length ? 'text-blue-600' : 'text-slate-400'}>
              {selected.length === allIds.length ? '☑' : '☐'}
            </span>
            全选（{drafts.length}）
          </button>
          <span className="text-xs text-slate-500">已选 {selected.length} 题</span>
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="secondary" disabled={selected.length < 2 || busy} onClick={handleMerge}>
              合并所选
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => handlePublish(selected.length > 0 ? selected : allIds)}
            >
              入库{selected.length > 0 ? `所选 ${selected.length}` : '全部'}
            </Button>
          </div>
        </div>
        {error ? (
          <div className="mt-2">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}
      </div>

      {Array.from(grouped.entries()).map(([batchId, list]) => (
        <section key={batchId} className="space-y-2">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="truncate">{batchNameById.get(batchId) ?? '手工新建'}</span>
            <span>·</span>
            <span>{list.length} 题待校对</span>
          </div>

          {list.map((draft) => (
            <div
              key={draft.id}
              className={
                selected.includes(draft.id)
                  ? 'rounded-2xl border-2 border-blue-300 bg-blue-50/40 p-3.5'
                  : 'rounded-2xl border border-slate-200 bg-white p-3.5 shadow-card'
              }
            >
              <div className="flex items-start gap-2.5">
                <button
                  type="button"
                  onClick={() => toggleSelect(draft.id)}
                  aria-label="选择这道题"
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-300 text-sm text-blue-600"
                >
                  {selected.includes(draft.id) ? '✓' : ''}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    <Badge tone="blue">{QUESTION_TYPE_LABEL[draft.type]}</Badge>
                    <Badge tone="slate">{DIFFICULTY_LABEL[draft.difficulty]}</Badge>
                    {draft.chapter ? <Badge tone="violet">{draft.chapter}</Badge> : null}
                    {draft.needs_manual || draft.answer.length === 0 ? <Badge tone="amber">需人工确认</Badge> : null}
                  </div>

                  <div className="whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-slate-900">
                    {draft.stem.length > 160 ? `${draft.stem.slice(0, 160)}…` : draft.stem}
                  </div>

                  {draft.options.length > 0 ? (
                    <div className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                      {draft.options.slice(0, 4).map((option) => (
                        <div key={option.key} className="truncate">
                          <span className="font-medium">{option.key}.</span> {option.text}
                        </div>
                      ))}
                      {draft.options.length > 4 ? <div className="text-slate-400">…共 {draft.options.length} 个选项</div> : null}
                    </div>
                  ) : null}

                  <div className="mt-1.5 text-xs">
                    <span className="text-slate-500">答案：</span>
                    <span className={draft.answer.length === 0 ? 'font-medium text-rose-600' : 'font-medium text-emerald-700'}>
                      {draft.answer.length === 0 ? '未识别到答案' : draft.answer.join('、')}
                    </span>
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(draft)} disabled={busy}>
                      编辑
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => handlePublish([draft.id])} disabled={busy}>
                      入库
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleDelete(draft.id)} disabled={busy}>
                      删除
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </section>
      ))}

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

export function QuestionEditor({
  question,
  onClose,
  onSaved,
}: {
  question: Question;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [type, setType] = useState<QuestionType>(question.type);
  const [stem, setStem] = useState(question.stem);
  const [options, setOptions] = useState<QOption[]>(
    question.options.length > 0 ? question.options : judgeOptions()
  );
  const [answer, setAnswer] = useState<string[]>(question.answer);
  const [explanation, setExplanation] = useState(question.explanation ?? '');
  const [chapter, setChapter] = useState(question.chapter ?? '');
  const [knowledgePoint, setKnowledgePoint] = useState(question.knowledge_point ?? '');
  const [difficulty, setDifficulty] = useState<Difficulty>(question.difficulty);
  const [plainAnswer, setPlainAnswer] = useState(question.answer.join('\n'));

  function changeType(next: QuestionType) {
    setType(next);
    if (next === 'judge') {
      setOptions(judgeOptions());
      setAnswer((current) => current.filter((item) => item === 'A' || item === 'B'));
    } else if (next === 'blank' || next === 'short') {
      setOptions([]);
      setAnswer([]);
    } else if (options.length === 0) {
      setOptions([
        { key: 'A', text: '' },
        { key: 'B', text: '' },
        { key: 'C', text: '' },
        { key: 'D', text: '' },
      ]);
    }
  }

  function updateOption(index: number, patch: Partial<QOption>) {
    setOptions((current) => current.map((option, i) => (i === index ? { ...option, ...patch } : option)));
  }

  function removeOption(index: number) {
    setOptions((current) => {
      const next = current.filter((_, i) => i !== index).map((option, i) => ({ ...option, key: optionKey(i) }));
      setAnswer((currentAnswer) => currentAnswer.filter((key) => next.some((option) => option.key === key)));
      return next;
    });
  }

  function addOption() {
    setOptions((current) => [...current, { key: optionKey(current.length), text: '' }]);
  }

  function toggleAnswer(key: string) {
    if (type === 'single' || type === 'judge') {
      setAnswer([key]);
      return;
    }
    setAnswer((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }

  async function handleSave() {
    setBusy(true);
    setError(null);

    const finalAnswer = type === 'blank' || type === 'short' ? plainAnswer.split('\n').map((s) => s.trim()).filter(Boolean) : answer;
    const finalOptions = type === 'blank' || type === 'short' ? [] : options.filter((option) => option.text.trim());

    const result = await updateQuestion({
      id: question.id,
      type,
      stem,
      options: finalOptions,
      answer: finalAnswer,
      explanation: explanation.trim() || null,
      chapter: chapter.trim() || null,
      knowledge_point: knowledgePoint.trim() || null,
      difficulty,
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="校对题目"
      description={question.source_file ? `来源：${question.source_file}${question.source_page ? ` 第 ${question.source_page} 页` : ''}` : undefined}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" full onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button full onClick={handleSave} disabled={busy}>
            {busy ? <Spinner className="border-white/40 border-t-white" /> : null}
            保存
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="题型">
          <Select value={type} onChange={(event) => changeType(event.target.value as QuestionType)}>
            {TYPES.map((item) => (
              <option key={item} value={item}>
                {QUESTION_TYPE_LABEL[item]}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="题干" required>
          <Textarea value={stem} onChange={(event) => setStem(event.target.value)} rows={4} />
        </Field>

        {type === 'single' || type === 'multiple' || type === 'judge' ? (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">选项</span>
              {type !== 'judge' ? (
                <button type="button" onClick={addOption} className="text-sm text-blue-600">
                  + 加一项
                </button>
              ) : null}
            </div>
            <div className="space-y-2">
              {options.map((option, index) => (
                <div key={`${option.key}-${index}`} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleAnswer(option.key)}
                    className={
                      answer.includes(option.key)
                        ? 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-sm font-semibold text-white'
                        : 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-600'
                    }
                    aria-label={`把 ${option.key} 标为正确答案`}
                  >
                    {option.key}
                  </button>
                  <Input
                    value={option.text}
                    onChange={(event) => updateOption(index, { text: event.target.value })}
                    placeholder={`选项 ${option.key} 的内容`}
                  />
                  {type !== 'judge' && options.length > 2 ? (
                    <button
                      type="button"
                      onClick={() => removeOption(index)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
                      aria-label="删除选项"
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">点左侧字母即可标记正确答案（绿色=正确）</div>
          </div>
        ) : (
          <Field label="标准答案" required hint="多个空/多个要点时，一行一个">
            <Textarea value={plainAnswer} onChange={(event) => setPlainAnswer(event.target.value)} rows={3} />
          </Field>
        )}

        <Field label="解析">
          <Textarea value={explanation} onChange={(event) => setExplanation(event.target.value)} rows={3} />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="章节">
            <Input value={chapter} onChange={(event) => setChapter(event.target.value)} placeholder="第三章 审计证据" />
          </Field>
          <Field label="知识点">
            <Input value={knowledgePoint} onChange={(event) => setKnowledgePoint(event.target.value)} placeholder="审计证据充分性" />
          </Field>
        </div>

        <Field label="难度">
          <Select value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty)}>
            {DIFFICULTY_ORDER.map((item) => (
              <option key={item} value={item}>
                {DIFFICULTY_LABEL[item]}
              </option>
            ))}
          </Select>
        </Field>

        {question.source_quote ? (
          <div className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
            <div className="mb-1 font-medium text-slate-600">原文片段</div>
            <div className="whitespace-pre-wrap break-words">{question.source_quote.slice(0, 400)}</div>
          </div>
        ) : null}

        {error ? <Alert tone="error">{error}</Alert> : null}
      </div>
    </Sheet>
  );
}
