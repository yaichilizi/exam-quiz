'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { removeMistake, restoreMistake, toggleMastered } from '@/actions/mistakes';
import { Badge, Button, Card, EmptyState, Select } from '@/components/ui';
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL, cn, formatDateTime } from '@/lib/utils';
import type { Question } from '@/types/domain';
import type { BankBrief } from '@/types/ui';

export interface MistakeItem {
  id: string;
  wrongCount: number;
  knowledgePoint: string | null;
  mastered: boolean;
  removed: boolean;
  lastWrongAt: string;
  question: Question;
}

export function MistakesClient({ items, banks }: { items: MistakeItem[]; banks: BankBrief[] }) {
  const router = useRouter();
  const [bankId, setBankId] = useState('');
  const [knowledgePoint, setKnowledgePoint] = useState('');
  const [type, setType] = useState('');
  const [showMastered, setShowMastered] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const knowledgePoints = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      const point = item.knowledgePoint || item.question.knowledge_point;
      if (point) set.add(point);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [items]);

  const filtered = items.filter((item) => {
    if (!showMastered && item.mastered) return false;
    if (bankId && item.question.bank_id !== bankId) return false;
    if (knowledgePoint && (item.knowledgePoint || item.question.knowledge_point) !== knowledgePoint) return false;
    if (type && item.question.type !== type) return false;
    return true;
  });

  async function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true);
    setError(null);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? '操作失败');
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-[22px] font-semibold text-slate-900">错题本</h1>
        <p className="mt-1 text-sm text-slate-500">
          {items.length} 道错题 · 答错自动收进来，可以重做、移除或标记已掌握
        </p>
      </header>

      <Card className="grid grid-cols-2 gap-2.5 p-3.5 sm:grid-cols-3">
        <Select value={bankId} onChange={(event) => setBankId(event.target.value)}>
          <option value="">全部题库</option>
          {banks.map((bank) => (
            <option key={bank.id} value={bank.id}>
              {bank.name}
            </option>
          ))}
        </Select>
        <Select value={knowledgePoint} onChange={(event) => setKnowledgePoint(event.target.value)}>
          <option value="">全部知识点</option>
          {knowledgePoints.map((point) => (
            <option key={point} value={point}>
              {point}
            </option>
          ))}
        </Select>
        <Select value={type} onChange={(event) => setType(event.target.value)}>
          <option value="">全部题型</option>
          {(['single', 'multiple', 'judge', 'blank', 'short'] as const).map((item) => (
            <option key={item} value={item}>
              {QUESTION_TYPE_LABEL[item]}
            </option>
          ))}
        </Select>
      </Card>

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>共 {filtered.length} 题</span>
        <button type="button" onClick={() => setShowMastered((current) => !current)} className="text-blue-600">
          {showMastered ? '隐藏已掌握' : '显示已掌握'}
        </button>
      </div>

      {error ? <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</div> : null}

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon="🎉"
            title="没有需要处理的错题"
            description="做错的题会自动进这里。想加练的话，去组卷页选题库开始一轮。"
          />
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((item) => {
            const question = item.question;
            const isOpen = expanded === item.id;

            return (
              <Card key={item.id} className="p-3.5">
                <div className="mb-1 flex flex-wrap items-center gap-1.5">
                  <Badge tone="blue">{QUESTION_TYPE_LABEL[question.type]}</Badge>
                  {question.chapter ? <Badge tone="violet">{question.chapter}</Badge> : null}
                  {(item.knowledgePoint || question.knowledge_point) ? (
                    <Badge tone="slate">{item.knowledgePoint || question.knowledge_point}</Badge>
                  ) : null}
                  <Badge tone="rose">错 {item.wrongCount} 次</Badge>
                  {item.mastered ? <Badge tone="green">已掌握</Badge> : null}
                </div>

                <div className="whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-slate-900">
                  {question.stem}
                </div>

                <div className="mt-1 text-xs text-slate-400">
                  最近答错：{formatDateTime(item.lastWrongAt)} · 难度 {DIFFICULTY_LABEL[question.difficulty]}
                </div>

                {isOpen ? <InlinePractice question={question} /> : null}

                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setExpanded(isOpen ? null : item.id)}
                  >
                    {isOpen ? '收起' : '重做'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => run(() => toggleMastered(item.id, !item.mastered))}
                  >
                    {item.mastered ? '取消已掌握' : '标记已掌握'}
                  </Button>
                  {item.removed ? (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => restoreMistake(item.id))}>
                      放回错题本
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => removeMistake(item.id))}>
                      移出错题本
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function InlinePractice({ question }: { question: Question }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);

  const isChoice = question.type === 'single' || question.type === 'multiple' || question.type === 'judge';

  if (!isChoice) {
    return (
      <div className="mt-2.5 rounded-xl bg-slate-50 p-3 text-sm">
        {showAnswer ? (
          <div className="whitespace-pre-wrap break-words text-slate-700">
            <span className="font-medium">参考答案：</span>
            {question.answer.join('；') || '暂无'}
            {question.explanation ? (
              <div className="mt-1.5 text-slate-600">
                <span className="font-medium">解析：</span>
                {question.explanation}
              </div>
            ) : null}
          </div>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setShowAnswer(true)}>
            看参考答案
          </Button>
        )}
      </div>
    );
  }

  function choose(key: string) {
    if (checked) return;
    if (question.type === 'multiple') {
      setPicked((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
      return;
    }
    setPicked([key]);
  }

  return (
    <div className="mt-2.5 space-y-1.5">
      {question.options.map((option) => {
        const correct = question.answer.includes(option.key);
        const selected = picked.includes(option.key);
        return (
          <button
            key={option.key}
            type="button"
            onClick={() => choose(option.key)}
            className={cn(
              'flex w-full items-start gap-2 rounded-lg border p-2.5 text-left text-sm',
              checked
                ? correct
                  ? 'border-emerald-300 bg-emerald-50'
                  : selected
                    ? 'border-rose-300 bg-rose-50'
                    : 'border-slate-200 bg-white'
                : selected
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-slate-200 bg-white'
            )}
          >
            <span className="font-medium">{option.key}.</span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{option.text}</span>
            {checked && correct ? <span className="text-emerald-600">✓</span> : null}
          </button>
        );
      })}

      {!checked ? (
        <Button
          size="sm"
          full
          variant="secondary"
          disabled={picked.length === 0}
          onClick={() => setChecked(true)}
        >
          提交，看答案
        </Button>
      ) : (
        <div className="rounded-xl bg-slate-50 p-2.5 text-xs text-slate-600">
          <div>
            正确答案：<span className="font-medium text-emerald-700">{question.answer.join('、')}</span>
          </div>
          {question.explanation ? (
            <div className="mt-1 whitespace-pre-wrap break-words">
              <span className="font-medium">解析：</span>
              {question.explanation}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
