-- ============================================================
-- 期末复习刷题 · 数据库初始化
-- 在 Supabase SQL Editor 里一次性执行（全新项目）
-- ============================================================

-- 0. 扩展
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ============================================================
-- 1. 工具：updated_at 自动维护
-- ============================================================
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ============================================================
-- 2. 用户资料（auth.users 的镜像表）
-- ============================================================
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text,
  display_name  text,
  prefs         jsonb not null default '{
                  "instantReveal": true,
                  "defaultTimer": false,
                  "defaultTimerMinutes": 30,
                  "defaultOrder": "random"
                }'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger trg_profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, split_part(coalesce(new.email, 'user'), '@', 1))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger trg_on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- 3. 科目 / 题库
-- ============================================================
create table public.banks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 1 and 40),
  subject     text,
  description text,
  color       text not null default '#2563eb',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index idx_banks_user on public.banks(user_id, created_at desc);
create trigger trg_banks_touch before update on public.banks
  for each row execute function public.touch_updated_at();

-- ============================================================
-- 4. 上传批次（一个文件一条，承载解析状态机）
-- ============================================================
create type public.batch_status as enum
  ('queued', 'extracting', 'structuring', 'review', 'done', 'failed');

create table public.upload_batches (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  bank_id        uuid not null references public.banks(id) on delete cascade,
  file_name      text not null,
  file_path      text not null,
  mime_type      text not null,
  size_bytes     bigint not null,
  page_count     int,
  status         public.batch_status not null default 'queued',
  progress       int not null default 0 check (progress between 0 and 100),
  error_message  text,
  ocr_text       text,
  question_count int not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index idx_batches_user on public.upload_batches(user_id, created_at desc);
create index idx_batches_bank on public.upload_batches(bank_id, status);
create trigger trg_batches_touch before update on public.upload_batches
  for each row execute function public.touch_updated_at();

-- ============================================================
-- 5. 题目
-- ============================================================
create type public.question_type as enum ('single', 'multiple', 'judge', 'blank', 'short');
create type public.question_status as enum ('draft', 'published', 'archived');
create type public.question_difficulty as enum ('easy', 'medium', 'hard');

create table public.questions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  bank_id          uuid not null references public.banks(id) on delete cascade,
  batch_id         uuid references public.upload_batches(id) on delete set null,

  type             public.question_type not null,
  stem             text not null,
  options          jsonb not null default '[]'::jsonb,
  answer           jsonb not null default '[]'::jsonb,
  explanation      text,
  chapter          text,
  knowledge_point  text,
  difficulty       public.question_difficulty not null default 'medium',
  tags             text[] not null default '{}',

  source_file      text,
  source_page      int,
  source_quote     text,

  status           public.question_status not null default 'draft',
  answer_confident boolean not null default true,
  confidence       numeric(3, 2),
  needs_manual     boolean not null default false,

  ord              int not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint chk_question_answer_is_array check (jsonb_typeof(answer) = 'array'),
  constraint chk_question_options_is_array check (jsonb_typeof(options) = 'array')
);

create index idx_questions_user_bank on public.questions(user_id, bank_id, status);
create index idx_questions_filter on public.questions(user_id, bank_id, chapter, type, difficulty)
  where status = 'published';
create index idx_questions_batch on public.questions(batch_id, ord);
create index idx_questions_stem_trgm on public.questions using gin (stem gin_trgm_ops);
create trigger trg_questions_touch before update on public.questions
  for each row execute function public.touch_updated_at();

-- ============================================================
-- 6. 选项（规范化镜像，服务统计 / 筛选 / 后续拖拽排序）
-- ============================================================
create table public.question_options (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  option_key  text not null,
  option_text text not null default '',
  sort_order  int not null default 0,
  is_correct  boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (question_id, option_key)
);
create index idx_options_question on public.question_options(question_id, sort_order);

-- ============================================================
-- 7. 题目标签
-- ============================================================
create table public.question_tags (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  tag         text not null,
  created_at  timestamptz not null default now(),
  unique (question_id, tag)
);
create index idx_qtags_user_tag on public.question_tags(user_id, tag);

-- ============================================================
-- 8. 练习记录（一次组卷 = 一个 session）
-- ============================================================
create type public.session_status as enum ('in_progress', 'submitted', 'abandoned');

create table public.practice_sessions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users(id) on delete cascade,
  bank_id            uuid references public.banks(id) on delete set null,
  title              text not null default '练习',
  config             jsonb not null default '{}'::jsonb,
  mode               text not null check (mode in ('instant', 'exam')),
  order_mode         text not null check (order_mode in ('random', 'sequential')),
  total_count        int not null check (total_count > 0),
  time_limit_seconds int,
  status             public.session_status not null default 'in_progress',
  cursor_index       int not null default 0,
  score              numeric(6, 2) not null default 0,
  max_score          numeric(6, 2) not null default 0,
  correct_count      int not null default 0,
  wrong_count        int not null default 0,
  started_at         timestamptz not null default now(),
  submitted_at       timestamptz,
  duration_seconds   int,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index idx_sessions_user on public.practice_sessions(user_id, created_at desc);
create index idx_sessions_active on public.practice_sessions(user_id, status)
  where status = 'in_progress';
create trigger trg_sessions_touch before update on public.practice_sessions
  for each row execute function public.touch_updated_at();

-- 8.1 组卷明细（含题目快照，保证历史报告不受题库后续编辑影响）
create table public.practice_session_questions (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.practice_sessions(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  question_id uuid references public.questions(id) on delete set null,
  position    int not null,
  snapshot    jsonb not null,
  points      numeric(6, 2) not null default 1,
  unique (session_id, position)
);
create index idx_ssq_session on public.practice_session_questions(session_id, position);

-- ============================================================
-- 9. 练习作答（断点续答的唯一真相源）
-- ============================================================
create table public.practice_answers (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references public.practice_sessions(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  question_id   uuid not null references public.questions(id) on delete cascade,
  position      int not null,
  user_answer   jsonb not null default '[]'::jsonb,
  is_correct    boolean,
  points_earned numeric(6, 2) not null default 0,
  is_flagged    boolean not null default false,
  elapsed_ms    int not null default 0,
  answered_at   timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (session_id, question_id)
);
create index idx_answers_session on public.practice_answers(session_id, position);
create trigger trg_answers_touch before update on public.practice_answers
  for each row execute function public.touch_updated_at();

-- ============================================================
-- 10. 错题本
-- ============================================================
create table public.mistakes (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  question_id     uuid not null references public.questions(id) on delete cascade,
  bank_id         uuid not null references public.banks(id) on delete cascade,
  knowledge_point text,
  wrong_count     int not null default 1,
  last_wrong_at   timestamptz not null default now(),
  mastered        boolean not null default false,
  removed_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, question_id)
);
create index idx_mistakes_user on public.mistakes(user_id, bank_id) where removed_at is null;
create index idx_mistakes_kp on public.mistakes(user_id, knowledge_point) where removed_at is null;
create trigger trg_mistakes_touch before update on public.mistakes
  for each row execute function public.touch_updated_at();

-- ============================================================
-- 11. 收藏
-- ============================================================
create table public.favorites (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (user_id, question_id)
);
create index idx_fav_user on public.favorites(user_id, created_at desc);

-- ============================================================
-- 12. RLS：所有业务表「仅本人可见」
-- ============================================================
alter table public.profiles enable row level security;
alter table public.banks enable row level security;
alter table public.upload_batches enable row level security;
alter table public.questions enable row level security;
alter table public.question_options enable row level security;
alter table public.question_tags enable row level security;
alter table public.practice_sessions enable row level security;
alter table public.practice_session_questions enable row level security;
alter table public.practice_answers enable row level security;
alter table public.mistakes enable row level security;
alter table public.favorites enable row level security;

create policy p_profiles_self on public.profiles
  for all to authenticated using (auth.uid() = id) with check (auth.uid() = id);

create policy p_banks_all on public.banks
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy p_batches_all on public.upload_batches
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy p_questions_all on public.questions
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy p_options_all on public.question_options
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy p_qtags_all on public.question_tags
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy p_sessions_all on public.practice_sessions
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy p_ssq_all on public.practice_session_questions
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy p_answers_all on public.practice_answers
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy p_mistakes_all on public.mistakes
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy p_favorites_all on public.favorites
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================
-- 13. Storage：私有桶 uploads，路径首段是 user_id
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'uploads',
  'uploads',
  false,
  20971520,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do nothing;

create policy p_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);

create policy p_storage_select on storage.objects
  for select to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);

create policy p_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);

create policy p_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);
