'use client';

import { useEffect, useState } from 'react';
import { MistakesClient, type MistakeItem } from '@/components/mistakes/MistakesClient';
import { Card, Spinner } from '@/components/ui';
import { getBrowserUser } from '@/lib/client-auth';
import type { Bank, Mistake, Question } from '@/types/domain';
import type { BankBrief } from '@/types/ui';

export default function MistakesPage() {
  const [state, setState] = useState<{ items: MistakeItem[]; banks: BankBrief[] } | null>(null);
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

        const [{ data: mistakeData }, { data: bankData }] = await Promise.all([
          supabase
            .from('mistakes')
            .select('*')
            .is('removed_at', null)
            .order('last_wrong_at', { ascending: false })
            .limit(300),
          supabase.from('banks').select('*').order('created_at', { ascending: true }),
        ]);

        const mistakes = (mistakeData ?? []) as Mistake[];
        const banks: BankBrief[] = ((bankData ?? []) as Bank[]).map((bank) => ({ id: bank.id, name: bank.name }));

        let questions: Question[] = [];
        if (mistakes.length > 0) {
          const { data: questionData } = await supabase
            .from('questions')
            .select('*')
            .in(
              'id',
              mistakes.map((mistake) => mistake.question_id)
            );
          questions = (questionData ?? []) as Question[];
        }

        const questionMap = new Map(questions.map((question) => [question.id, question]));

        const items: MistakeItem[] = mistakes
          .map((mistake) => {
            const question = questionMap.get(mistake.question_id);
            if (!question) return null;
            return {
              id: mistake.id,
              wrongCount: mistake.wrong_count,
              knowledgePoint: mistake.knowledge_point,
              mastered: mistake.mastered,
              removed: Boolean(mistake.removed_at),
              lastWrongAt: mistake.last_wrong_at,
              question,
            } satisfies MistakeItem;
          })
          .filter((item): item is MistakeItem => item !== null);

        if (!alive) return;
        setState({ items, banks });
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
        <Spinner className="mr-2" /> 正在加载错题…
      </div>
    );
  }

  return <MistakesClient items={state.items} banks={state.banks} />;
}
