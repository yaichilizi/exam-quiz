'use client';

import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { QUESTION_TYPE_LABEL, DIFFICULTY_LABEL } from '@/lib/utils';
import type { Question } from '@/types/domain';

export interface ExportFilters {
  bankId?: string;
  chapter?: string;
  type?: string;
  difficulty?: string;
  q?: string;
  all?: boolean;
}

export type ExportFormat = 'json' | 'csv' | 'xlsx';

function csvCell(value: string): string {
  const text = value ?? '';
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function toCsv(questions: Question[]): string {
  const header = [
    '题型',
    '题干',
    '选项',
    '正确答案',
    '解析',
    '章节',
    '知识点',
    '难度',
    '来源文件',
    '来源页码',
    '状态',
  ];
  const lines = [header.join(',')];
  questions.forEach((q) => {
    const options = (q.options ?? []).map((o) => `${o.key}. ${o.text}`).join(' / ');
    lines.push(
      [
        QUESTION_TYPE_LABEL[q.type] ?? q.type,
        q.stem,
        options,
        (q.answer ?? []).join(' / '),
        q.explanation ?? '',
        q.chapter ?? '',
        q.knowledge_point ?? '',
        DIFFICULTY_LABEL[q.difficulty] ?? q.difficulty,
        q.source_file ?? '',
        q.source_page === null || q.source_page === undefined ? '' : String(q.source_page),
        q.status === 'published' ? '已入库' : q.status === 'draft' ? '待校对' : '已归档',
      ]
        .map((cell) => csvCell(String(cell)))
        .join(',')
    );
  });
  return lines.join('\r\n');
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function fetchQuestions(filters: ExportFilters): Promise<Question[]> {
  const supabase = createSupabaseBrowserClient();
  let query = supabase.from('questions').select('*');

  if (filters.all) {
    query = query.eq('status', 'published');
  } else {
    if (!filters.bankId) return [];
    query = query.eq('status', 'published').eq('bank_id', filters.bankId);
    if (filters.chapter) query = query.eq('chapter', filters.chapter);
    if (filters.type) query = query.eq('type', filters.type);
    if (filters.difficulty) query = query.eq('difficulty', filters.difficulty);
    if (filters.q) query = query.ilike('stem', `%${filters.q}%`);
  }

  const { data, error } = await query.order('created_at', { ascending: false }).limit(5000);
  if (error) throw new Error(error.message);
  return (data ?? []) as Question[];
}

/** 纯前端导出：查询 → 生成 Blob → 触发浏览器下载，不经过任何服务端 */
export async function exportQuestions(filters: ExportFilters, format: ExportFormat): Promise<number> {
  const questions = await fetchQuestions(filters);
  const stamp = new Date().toISOString().slice(0, 10);
  const base = filters.all ? '全部题库' : '题库导出';

  if (format === 'json') {
    const json = JSON.stringify(
      questions.map((q) => ({
        type: q.type,
        stem: q.stem,
        options: q.options,
        answer: q.answer,
        explanation: q.explanation,
        chapter: q.chapter,
        knowledge_point: q.knowledge_point,
        difficulty: q.difficulty,
        source_file: q.source_file,
        source_page: q.source_page,
        tags: q.tags,
        status: q.status,
      })),
      null,
      2
    );
    download(new Blob([json], { type: 'application/json;charset=utf-8' }), `${base}-${stamp}.json`);
    return questions.length;
  }

  const csv = `\uFEFF${toCsv(questions)}`;

  if (format === 'csv') {
    download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${base}-${stamp}.csv`);
    return questions.length;
  }

  // xlsx：动态加载 exceljs，失败时自动降级为 CSV（Excel 一样能打开）
  try {
    const { Workbook } = await import('exceljs');
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('题目');
    sheet.columns = [
      { header: '题型', key: 'type', width: 10 },
      { header: '题干', key: 'stem', width: 60 },
      { header: '选项', key: 'options', width: 50 },
      { header: '正确答案', key: 'answer', width: 14 },
      { header: '解析', key: 'explanation', width: 50 },
      { header: '章节', key: 'chapter', width: 18 },
      { header: '知识点', key: 'knowledge', width: 18 },
      { header: '难度', key: 'difficulty', width: 10 },
      { header: '来源文件', key: 'source', width: 24 },
      { header: '来源页码', key: 'page', width: 10 },
    ];
    questions.forEach((q) => {
      sheet.addRow({
        type: QUESTION_TYPE_LABEL[q.type] ?? q.type,
        stem: q.stem,
        options: (q.options ?? []).map((o) => `${o.key}. ${o.text}`).join('\n'),
        answer: (q.answer ?? []).join(' / '),
        explanation: q.explanation ?? '',
        chapter: q.chapter ?? '',
        knowledge: q.knowledge_point ?? '',
        difficulty: DIFFICULTY_LABEL[q.difficulty] ?? q.difficulty,
        source: q.source_file ?? '',
        page: q.source_page ?? '',
      });
    });
    sheet.getRow(1).font = { bold: true };

    const buffer = await workbook.xlsx.writeBuffer();
    download(
      new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `${base}-${stamp}.xlsx`
    );
    return questions.length;
  } catch {
    download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${base}-${stamp}.csv`);
    return questions.length;
  }
}
