'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createManualQuestion } from '@/actions/questions';
import { Alert, Button, Field, Input, Segmented, Select, Sheet, Spinner, Textarea } from '@/components/ui';
import { cn, optionKey } from '@/lib/utils';
import type { Difficulty, QOption, QuestionType } from '@/types/domain';

const TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: 'single', label: '单选' },
  { value: 'multiple', label: '多选' },
  { value: 'judge', label: '判断' },
  { value: 'blank', label: '填空' },
  { value: 'short', label: '简答' },
];

function defaultOptions(keys: string[]): QOption[] {
  return keys.map((key) => ({ key, text: '' }));
}

const DEFAULT_KEYS = ['A', 'B', 'C', 'D'];

export function ManualQuestionButton({ bankId }: { bankId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<QuestionType>('single');
  const [stem, setStem] = useState('');
  const [opts, setOpts] = useState<QOption[]>(defaultOptions(DEFAULT_KEYS));
  const [answerKeys, setAnswerKeys] = useState<string[]>([]);
  const [freeAnswer, setFreeAnswer] = useState('');
  const [explanation, setExplanation] = useState('');
  const [chapter, setChapter] = useState('');
  const [knowledgePoint, setKnowledgePoint] = useState('');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function resetAll() {
    setStem('');
    setExplanation('');
    setFreeAnswer('');
    setAnswerKeys([]);
    setChapter('');
    setKnowledgePoint('');
    setDifficulty('medium');
    setType('single');
    setOpts(defaultOptions(DEFAULT_KEYS));
  }

  function switchType(next: QuestionType) {
    setType(next);
    setAnswerKeys([]);
    if (next === 'judge') {
      setOpts([
        { key: 'A', text: '正确' },
        { key: 'B', text: '错误' },
      ]);
    } else if (next === 'single' || next === 'multiple') {
      setOpts((prev) => (prev.length >= 2 && prev[0]?.text !== '正确' ? prev : defaultOptions(DEFAULT_KEYS)));
    }
  }

  function toggleAnswer(key: string) {
    if (type === 'single' || type === 'judge') {
      setAnswerKeys([key]);
      return;
    }
    setAnswerKeys((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  }

  function updateOption(index: number, text: string) {
    setOpts((prev) => prev.map((option, i) => (i === index ? { ...option, text } : option)));
  }

  function addOption() {
    if (opts.length >= 8) return;
    const key = optionKey(opts.length);
    setOpts((prev) => [...prev, { key, text: '' }]);
  }

  function removeOption(index: number) {
    if (opts.length <= 2) return;
    const removedKey = opts[index]?.key;
    const next = opts.filter((_, i) => i !== index).map((option, i) => ({ key: optionKey(i), text: option.text }));
    setOpts(next);
    if (removedKey) setAnswerKeys((prev) => prev.filter((key) => key !== removedKey));
  }

  async function submit() {
    setBusy(true);
    setError(null);

    const isChoice = type === 'single' || type === 'multiple' || type === 'judge';
    const payloadOptions = isChoice ? opts.filter((option) => option.text.trim() || type === 'judge') : [];
    const answer = isChoice ? answerKeys : freeAnswer.split('\n').map((item) => item.trim()).filter(Boolean);

    const result = await createManualQuestion({
      bankId,
      type,
      stem: stem.trim(),
      options: payloadOptions,
      answer,
      explanation,
      chapter,
      knowledge_point: knowledgePoint,
      difficulty,
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    resetAll();
    setOpen(false);
    router.refresh();
  }

  const isChoice = type === 'single' || type === 'multiple' || type === 'judge';

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} disabled={!bankId}>
        + 手动录题
      </Button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="手动录一道题"
        description="没有 API Key 也能用：自己敲题，直接入库"
        footer={
          <Button full size="lg" onClick={submit} disabled={busy}>
            {busy ? <Spinner className="border-white/40 border-t-white" /> : null}
            保存并入库
          </Button>
        }
      >
        <div className="space-y-4">
          <Field label="题型">
            <Segmented value={type} onChange={switchType} options={TYPES} />
          </Field>

          <Field label="题干" required>
            <Textarea
              value={stem}
              onChange={(event) => setStem(event.target.value)}
              rows={3}
              placeholder="例：下列关于审计独立性的说法，正确的是？"
            />
          </Field>

          {isChoice ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-700">
                  选项 <span className="text-xs font-normal text-slate-400">点右侧字母标记正确答案</span>
                </span>
                {type !== 'judge' && opts.length < 8 ? (
                  <button type="button" onClick={addOption} className="text-xs text-blue-600">
                    + 加一项
                  </button>
                ) : null}
              </div>

              {opts.map((option, index) => {
                const correct = answerKeys.includes(option.key);
                return (
                  <div key={option.key} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleAnswer(option.key)}
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-sm font-semibold',
                        correct ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-500'
                      )}
                    >
                      {option.key}
                    </button>
                    <Input
                      value={option.text}
                      onChange={(event) => updateOption(index, event.target.value)}
                      placeholder={`选项 ${option.key}`}
                      disabled={type === 'judge'}
                    />
                    {type !== 'judge' && opts.length > 2 ? (
                      <button
                        type="button"
                        onClick={() => removeOption(index)}
                        className="shrink-0 px-1 text-slate-400"
                        aria-label="删除该选项"
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                );
              })}
              {answerKeys.length === 0 ? <p className="text-xs text-amber-600">还没标记正确答案</p> : null}
            </div>
          ) : (
            <Field label="标准答案" required hint="多个空按行填写，答出任意一个即算对">
              <Textarea
                value={freeAnswer}
                onChange={(event) => setFreeAnswer(event.target.value)}
                rows={type === 'short' ? 3 : 2}
                placeholder={type === 'blank' ? '第一空\n第二空' : '参考要点，交卷后自己评判'}
              />
            </Field>
          )}

          <Field label="解析" hint="可选，答题后会展示">
            <Textarea
              value={explanation}
              onChange={(event) => setExplanation(event.target.value)}
              rows={2}
              placeholder="为什么选它，考点是什么"
            />
          </Field>

          <div className="grid grid-cols-2 gap-2.5">
            <Field label="章节">
              <Input value={chapter} onChange={(event) => setChapter(event.target.value)} placeholder="如：第三章" />
            </Field>
            <Field label="知识点">
              <Input
                value={knowledgePoint}
                onChange={(event) => setKnowledgePoint(event.target.value)}
                placeholder="如：审计独立性"
              />
            </Field>
          </div>

          <Field label="难度">
            <Select value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty)}>
              <option value="easy">简单</option>
              <option value="medium">中等</option>
              <option value="hard">困难</option>
            </Select>
          </Field>

          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Sheet>
    </>
  );
}
