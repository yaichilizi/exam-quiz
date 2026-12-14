'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BankClient } from '@/components/bank/BankClient';
import { Card, Spinner } from '@/components/ui';
import { getBrowserUser } from '@/lib/client-auth';
import type { Bank, Question } from '@/types/domain';

const PAGE_SIZE = 30;

export default function BankPage() {
  const searchParams = useSearchParams();
  const [state, setState] = useState<{
    banks: Bank[];
    questions: Question[];
    chapters: string[];
    total: number;
    bankId: string;
    chapter: string;
    type: string;
    difficulty: string;
    q: string;
    page: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bankIdParam = searchParams.get('bankId') ?? '';
  const chapter = searchParams.get('chapter') ?? '';
  const type = searchParams.get('type') ?? '';
  const difficulty = searchParams.get('difficulty') ?? '';
  const keyword = (searchParams.get('q') ?? '').trim();
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const { supabase, user } = await getBrowserUser();
        if (!user) {
          window.location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/login/`);
          return;
        }

        const { data: bankData } = await supabase.from('banks').select('*').order('created_at', { ascending: true });
        const banks = (bankData ?? []) as Bank[];

        const bankId = bankIdParam || banks[0]?.id || '';
        if (!bankId) {
          if (alive) {
            setState({ banks: [], questions: [], chapters: [], total: 0, bankId: '', chapter, type, difficulty, q: keyword, page });
          }
          return;
        }

        let query = supabase
          .from('questions')
          .select('*', { count: 'exact' })
          .eq('status', 'published')
          .eq('bank_id', bankId);

        if (chapter) query = query.eq('chapter', chapter);
        if (type) query = query.eq('type', type);
        if (difficulty) query = query.eq('difficulty', difficulty);
        if (keyword) query = query.ilike('stem', `%${keyword}%`);

        const from = (page - 1) * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;

        const [{ data: questionData, count }, { data: chapterData }] = await Promise.all([
          query.order('created_at', { ascending: false }).range(from, to),
          supabase
            .from('questions')
            .select('chapter')
            .eq('status', 'published')
            .eq('bank_id', bankId)
            .not('chapter', 'is', null)
            .limit(2000),
        ]);

        const chapters = Array.from(
          new Set(
            ((chapterData ?? []) as Array<{ chapter: string | null }>)
              .map((row) => (row.chapter ?? '').trim())
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b, 'zh-CN'));

        if (!alive) return;
        setState({
          banks,
          questions: (questionData ?? []) as Question[],
          chapters,
          total: count ?? 0,
          bankId,
          chapter,
          type,
          difficulty,
          q: keyword,
          page,
        });
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : '加载失败');
      }
    })();

    return () => {
      alive = false;
    };
  }, [bankIdParam, chapter, type, difficulty, keyword, page]);

  if (error) {
    return <Card className="p-6 text-sm text-rose-600">{error}</Card>;
  }

  if (!state) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500">
        <Spinner className="mr-2" /> 正在加载题目…
      </div>
    );
  }

  return (
    <BankClient
      banks={state.banks}
      filters={{
        bankId: state.bankId,
        chapter: state.chapter,
        type: state.type,
        difficulty: state.difficulty,
        q: state.q,
      }}
      questions={state.questions}
      chapters={state.chapters}
      total={state.total}
      page={state.page}
      pageSize={PAGE_SIZE}
    />
  );
}
