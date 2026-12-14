import type { Question } from '@/types/domain';
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL } from '@/lib/utils';

export type ExportFormat = 'json' | 'csv' | 'xlsx';

export const EXPORT_MIME: Record<ExportFormat, string> = {
  json: 'application/json; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const HEADERS = [
  'id',
  '题型',
  '题干',
  '选项',
  '答案',
  '解析',
  '章节',
  '知识点',
  '难度',
  '来源文件',
  '来源页码',
  '创建时间',
];

function optionLine(q: Question): string {
  return q.options.map((o) => `${o.key}. ${o.text.replace(/\s+/g, ' ')}`).join(' | ');
}

function rowOf(q: Question): string[] {
  return [
    q.id,
    QUESTION_TYPE_LABEL[q.type] ?? q.type,
    q.stem,
    optionLine(q),
    q.answer.join('、'),
    q.explanation ?? '',
    q.chapter ?? '',
    q.knowledge_point ?? '',
    DIFFICULTY_LABEL[q.difficulty] ?? q.difficulty,
    q.source_file ?? '',
    q.source_page !== null && q.source_page !== undefined ? String(q.source_page) : '',
    q.created_at,
  ];
}

export function toJson(questions: Question[]): string {
  return JSON.stringify(
    questions.map((q) => ({
      id: q.id,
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
      created_at: q.created_at,
    })),
    null,
    2
  );
}

export function toCsv(questions: Question[]): string {
  const escape = (value: string) => {
    const normalized = value.replace(/\r?\n/g, ' ');
    return `"${normalized.replace(/"/g, '""')}"`;
  };
  const lines = [HEADERS.map(escape).join(','), ...questions.map((q) => rowOf(q).map(escape).join(','))];
  // BOM：否则 Excel 打开中文会乱码
  return `\uFEFF${lines.join('\r\n')}`;
}

export async function toXlsx(questions: Question[]): Promise<Buffer> {
  const mod = (await import('exceljs')) as unknown as { default?: { Workbook: new () => any }; Workbook?: new () => any };
  const WorkbookCtor = mod.Workbook ?? mod.default?.Workbook;
  if (!WorkbookCtor) throw new Error('exceljs 加载失败');

  const workbook = new WorkbookCtor();
  const sheet = workbook.addWorksheet('题库');
  sheet.addRow(HEADERS);
  questions.forEach((q) => sheet.addRow(rowOf(q)));

  sheet.getRow(1).font = { bold: true };
  sheet.columns = HEADERS.map((header, index) => ({
    header,
    key: header,
    width: index === 2 || index === 3 ? 60 : index === 4 ? 18 : 22,
  }));
  sheet.eachRow((row: any) => {
    row.alignment = { vertical: 'top', wrapText: true };
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

export function exportFileName(bankName: string, format: ExportFormat): string {
  const stamp = new Date().toISOString().slice(0, 10);
  const base = bankName.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  return `${base || '题库'}_${stamp}.${format}`;
}
