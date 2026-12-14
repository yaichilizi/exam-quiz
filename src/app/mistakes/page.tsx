import { requireUser } from '@/lib/auth';
import { MistakesClient, type MistakeItem } from '@/components/mistakes/MistakesClient';
import type { Bank, Mistake, Question } from '@/types/domain';
import type { BankBrief } from '@/types/ui';

export const dynamic = 'force-dynamic';

export default async function MistakesPage() {
  const { supabase } = await requireUser();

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

  return <MistakesClient items={items} banks={banks} />;
}
