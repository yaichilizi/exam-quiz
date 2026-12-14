// 领域类型：与 supabase/migrations/0001_init.sql 一一对应

export type QuestionType = 'single' | 'multiple' | 'judge' | 'blank' | 'short';
export type QuestionStatus = 'draft' | 'published' | 'archived';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type BatchStatus = 'queued' | 'extracting' | 'structuring' | 'review' | 'done' | 'failed';
export type SessionStatus = 'in_progress' | 'submitted' | 'abandoned';
export type PracticeMode = 'instant' | 'exam';
export type OrderMode = 'random' | 'sequential';

export interface QOption {
  key: string;
  text: string;
}

export interface Bank {
  id: string;
  user_id: string;
  name: string;
  subject: string | null;
  description: string | null;
  color: string;
  created_at: string;
  updated_at: string;
}

export interface UploadBatch {
  id: string;
  user_id: string;
  bank_id: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  size_bytes: number;
  page_count: number | null;
  status: BatchStatus;
  progress: number;
  error_message: string | null;
  ocr_text: string | null;
  question_count: number;
  created_at: string;
  updated_at: string;
}

export interface Question {
  id: string;
  user_id: string;
  bank_id: string;
  batch_id: string | null;
  type: QuestionType;
  stem: string;
  options: QOption[];
  answer: string[];
  explanation: string | null;
  chapter: string | null;
  knowledge_point: string | null;
  difficulty: Difficulty;
  tags: string[];
  source_file: string | null;
  source_page: number | null;
  source_quote: string | null;
  status: QuestionStatus;
  answer_confident: boolean;
  confidence: number | null;
  needs_manual: boolean;
  ord: number;
  created_at: string;
  updated_at: string;
}

/** 组卷快照：进库时固化，后续改题库不影响历史报告 */
export interface QuestionSnapshot {
  type: QuestionType;
  stem: string;
  options: QOption[];
  answer: string[];
  explanation: string | null;
  chapter: string | null;
  knowledge_point: string | null;
  difficulty: Difficulty;
  source_file: string | null;
  source_page: number | null;
}

export interface PracticeSession {
  id: string;
  user_id: string;
  bank_id: string | null;
  title: string;
  config: PracticeConfig | Record<string, never>;
  mode: PracticeMode;
  order_mode: OrderMode;
  total_count: number;
  time_limit_seconds: number | null;
  status: SessionStatus;
  cursor_index: number;
  score: number;
  max_score: number;
  correct_count: number;
  wrong_count: number;
  started_at: string;
  submitted_at: string | null;
  duration_seconds: number | null;
  created_at: string;
  updated_at: string;
}

export interface PracticeConfig {
  bankIds: string[];
  chapters: string[];
  types: QuestionType[];
  count: number;
  order: OrderMode;
  mode: PracticeMode;
  timeLimitMinutes: number | null;
}

export interface SessionQuestion {
  id: string;
  session_id: string;
  user_id: string;
  question_id: string;
  position: number;
  snapshot: QuestionSnapshot;
  points: number;
}

export interface PracticeAnswer {
  id: string;
  session_id: string;
  user_id: string;
  question_id: string;
  position: number;
  user_answer: string[];
  is_correct: boolean | null;
  points_earned: number;
  is_flagged: boolean;
  elapsed_ms: number;
}

export interface Mistake {
  id: string;
  user_id: string;
  question_id: string;
  bank_id: string;
  knowledge_point: string | null;
  wrong_count: number;
  last_wrong_at: string;
  mastered: boolean;
  removed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  email: string | null;
  display_name: string | null;
  prefs: ProfilePrefs;
  created_at: string;
  updated_at: string;
}

export interface ProfilePrefs {
  instantReveal: boolean;
  defaultTimer: boolean;
  defaultTimerMinutes: number;
  defaultOrder: OrderMode;
}

/** 交给答题端的题目（考试模式下 answer / explanation 会被剥掉） */
export interface PlayQuestion {
  position: number;
  questionId: string;
  type: QuestionType;
  stem: string;
  options: QOption[];
  points: number;
  chapter: string | null;
  knowledgePoint: string | null;
  sourceFile: string | null;
  sourcePage: number | null;
  answer?: string[];
  explanation?: string | null;
}

export interface SavedAnswerState {
  position: number;
  questionId: string;
  userAnswer: string[];
  isCorrect: boolean | null;
  isFlagged: boolean;
}

export type RevealResult = {
  isCorrect: boolean;
  correctAnswer: string[];
  explanation: string | null;
};
