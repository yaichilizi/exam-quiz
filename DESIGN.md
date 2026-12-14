# 期末复习刷题 Web 应用 — 设计方案（M0：只做设计，不写代码）

> 技术栈：Next.js 14（App Router）+ TypeScript + Tailwind CSS + Supabase（Postgres / Auth / Storage）
> 部署形态：单仓库、前后端同仓，API Route 在服务端调 OCR / 多模态大模型
> 版本：v1（待用户确认后进入编码）

---

## 一、需求拆解与范围

### P0（必须做，缺一不可上线）

| 模块 | 范围 | 关键约束 |
|---|---|---|
| 账号 | 邮箱 + 密码 注册 / 登录 / 退出 / 忘记密码；Session 走 Cookie（`@supabase/ssr`） | 密码由 Supabase Auth 用 bcrypt 加盐存储，应用侧不存明文、不存密码字段 |
| 科目 / 题库 | 新建、重命名、删除（级联二次确认）、列表卡片 | 一个科目 = 一个 bank，可再建多个 bank 承载不同资料批次 |
| 上传 | jpg / png / webp / docx / pdf；多选、批量、拖拽、进度条、失败原因逐条展示 | 白名单校验；单文件 ≤ 20MB；单批 ≤ 10 个文件；服务端二次校验，不只靠前端 |
| 解析 | docx → 文本；PDF → 先抽文字层，判定"扫描版"再转图识别；图片 → 多模态视觉模型；文本 → LLM 结构化抽取 | 全部在服务端执行，Key 只在服务端环境变量 |
| 待校对 | 解析结果进"待校对"列表：逐题编辑、删除、合并（多题合成一题 / 一题拆多题）、确认入库 | 入库前 `status = draft`，不入练习池 |
| 题库管理 | 按科目 / 章节 / 题型 / 难度筛选，关键词搜索，单题编辑删除，导出 JSON / CSV / Excel | 导出在服务端流式生成，不把全库拉到前端 |
| 组卷 | 选题库、章节、题型、题量、顺序（随机 / 顺序）、模式（即时 / 交卷后）、计时（可选） | 组卷时按条件抽题，题量不足要给出明确提示而非静默少出题 |
| 答题 | 一次一题、上一题 / 下一题、答题卡跳转、即时模式选完立即判 + 展示解析、考试模式交卷统一判 | 375px 起适配；触控目标 ≥ 44px；底部固定操作区，单手可达 |
| 断点续答 | 每次作答立刻落库（Server Action），刷新 / 换设备后从 `practice_answers` 恢复进度与当前题号 | 不依赖 localStorage 作为唯一存储 |
| 交卷报告 | 得分、正确率、用时、逐题回顾（含我的答案 / 正确答案 / 解析）、错题自动进错题本 | 判分在服务端，防前端改分 |
| 错题本 | 按科目 / 知识点 / 题型筛选，单题重做、批量重做、移出错题本、标记已掌握 | 每次答错累加 `wrong_count`，答对不自动移除（尊重用户判断） |
| 多端同步 | 题库 / 错题本 / 练习记录 / 收藏全部落 Postgres，客户端不持有唯一副本 | 无本地库，登录即拉取 |
| 数据隔离 | 每张业务表带 `user_id`，全部开 RLS；Storage 走私有桶 + 用户前缀 + 签名 URL | A 用户既看不到 B 的题库，也拿不到 B 的文件链接 |
| 工程化 | `npm run build` 通过；README 含 30 分钟本地跑通 + 部署步骤；`.env.example` | 不允许把 Key 提交进仓库 |

### P1（本轮做"半成品"，接口和字段先留好）

- **填空题 / 简答题**：只做展示 + 自评（用户点"我答对了 / 我答错了"），不做自动判分；`type` 枚举和判分分支先写好，避免后期改表。
- **收藏**：`favorites` 表和 RLS 先建好，UI 只在详情页放一个星标按钮。
- **PWA**：`manifest.json` + 可安装，不做离线缓存题目（离线与"多端同步 + 断点续答"冲突，收益低）。
- **深色模式**、**答题页手势滑动切题**：低风险增强，M4 有余量再做。

### 明确不做（Out of Scope）

1. **不做微信 / 手机号 / 第三方登录**：只做邮箱密码，减少一个外部依赖与审核链路。
2. **不做题库分享 / 公开市场 / 多人协作编辑**：数据全部私有，无社交属性。
3. **不做付费、会员、额度体系**：解析消耗的 API 成本由用户自己的 Key 承担。
4. **不做自动"从答案页反推题目"之外的智能补全**：LLM 抽不出答案就标记 `answer_confident = false` 交给人校对，绝不编造答案。
5. **不做原生 App / 小程序**：只做响应式 Web。
6. **不做离线刷题、不做本地优先同步（CRDT）**：与"换设备进度一致"相比，复杂度和风险都不划算。
7. **不做题目富文本 / 公式排版（LaTeX 渲染）**：纯文本 + 换行 + 图片题面（题干可附原图裁剪）。数学公式排版列为 v2。
8. **不做批量自动判分的简答题 AI 评分**：P1 只做自评，避免误判影响复习判断。

---

## 二、技术方案与选型理由

### 2.1 总体架构

```
浏览器 (PWA-ready, Tailwind, 375px→桌面)
   │  Server Components 读数据 / Server Actions 写数据
   ▼
Next.js 14 App Router (Node Runtime)
   ├── /api/upload        接收 multipart，落 Storage + 建 batch
   ├── /api/parse         抽取文本（docx/pdf/图片）
   ├── /api/structure     LLM 结构化 → questions(draft)
   ├── /api/export        JSON / CSV / XLSX 流式下载
   └── lib/ai/*           供应商适配层（可换）
   ▼
Supabase: Auth (邮箱密码) · Postgres (RLS) · Storage (私有桶)
   ▲
火山方舟（豆包视觉 / 豆包文本）
```

### 2.2 登录：为什么是 Supabase Auth + `@supabase/ssr`

- **选型**：Supabase Auth 邮箱密码模式，`@supabase/ssr` 把 JWT 放 HttpOnly Cookie，Server Component / Route Handler / RLS 三方共用同一身份。
- **理由**：① 密码哈希、重置邮件、会话刷新、限流都由托管服务处理，我不需要在应用层实现 crypto 细节，也就不会写出"自己 md5 存密码"这种错；② RLS 策略直接吃 `auth.uid()`，天然做到"用户 A 看不到用户 B"，比在每个 API 里手写权限判断更不容易漏；③ 关闭"邮箱必须验证"开关即可本地快速跑通，开启后生产环境自动生效，无需改代码。
- **取舍**：不用 NextAuth。NextAuth 的凭据模式要自己接数据库和密码哈希，等于把 Supabase 已经做好的部分重做一遍，还会让 RLS 失去统一身份来源。

### 2.3 解析：为什么"文字层优先 + 视觉模型兜底 + 文本模型结构化"三段式

解析是这类产品最容易翻车的地方，所以按成本从低到高分层：

1. **docx**：`mammoth` 抽 `raw text`（保留段落换行），不解析样式。90% 的复习资料题干是纯文本。
2. **PDF**：`pdfjs-dist`（legacy build，Node runtime）逐页 `getTextContent()`。
   - 判定规则：整文件平均每页有效字符 < 40，或某页字符数为 0 → 视为扫描页。
   - 文字页直接拼文本；扫描页渲染成 PNG（`@napi-rs/canvas`，150 DPI，长边 ≤ 2000px）走视觉模型。
   - 上限保护：单文件最多解析 30 页，超出提示用户拆分，避免超时和费用失控。
3. **图片**：压缩到长边 ≤ 2000px / JPEG q=82 后送视觉模型，减少 token 与延迟。
4. **视觉模型**：火山方舟豆包视觉（`/api/v3/chat/completions`，OpenAI 兼容协议），提示词要求"逐题输出，含题干、选项、答案、解析、题号、页码；无法确定的字段置空并在 `confidence` 标低"。
5. **结构化**：文本模型 + JSON 输出，`response_format: json_object` + zod 校验。校验失败自动重试一次（把错误信息回灌给模型），仍失败则整批标记 `failed` 并保留原始文本供人工查看。
6. **幂等与可重试**：`upload_batches` 记录 `status / progress / error_message / ocr_text`。任何一步失败可对同一 batch 单独重跑，不重复计费已有结果。
7. **可替换性**：`lib/ai/provider.ts` 定义 `visionExtract()` / `structureQuestions()` 两个接口，实现在 `volcengine.ts`；换百度 OCR / 通义 / OpenAI 只改一个文件，不动业务代码。

**为什么图片优先多模态而不是传统 OCR**：复习截图常带手写标注、双栏排版、答案在页脚，传统 OCR 出的是"散字流"，还要靠规则拼题目和选项；多模态模型能直接按"题—选项—答案"语义切分，省掉一大坨脆弱的正则。

**成本与体验权衡**：解析是异步长任务。设计为"上传即返回 batch id，前端轮询 batch 状态"，不在一次 HTTP 请求里阻塞 30 秒以上（Vercel serverless 函数有超时，阻塞式实现必然在真实文件上炸）。

### 2.4 部署：为什么默认 Vercel，并把"自托管"作为一等方案

- **默认 Vercel**：Next.js 原生宿主，`git push` 即部署，环境变量管理、Preview 环境、日志都现成；Supabase 在云端，零运维。
- **风险点已在代码层规避**：`pdfjs-dist` + `@napi-rs/canvas` 是原生依赖，serverless 环境要显式配 `serverComponentsExternalPackages`，并把解析函数设为 `maxDuration = 60`、`runtime = 'nodejs'`。
- **备选自托管**：仓库同时提供 `Dockerfile`（`next start` 单容器）+ README 的 `docker compose` 说明，用户若已有服务器或想连自建 Supabase，可 30 分钟内切过去。这也是"30 分钟跑起来"承诺的兜底。
- **不选** Cloudflare Pages：`@napi-rs/canvas` 与 pdf 渲染在 edge runtime 不可用，会直接砍掉扫描版 PDF 能力。

---

## 三、数据库表结构与 SQL

设计要点：

- 每张业务表都有 `user_id`（`practice_session_questions` / `practice_answers` 也冗余一份，换取 RLS 策略简单可靠），全部开启 RLS，策略一律 `auth.uid() = user_id`。
- 题目同时存 `options JSONB`（渲染用，一次查询拿到全部）和 `question_options` 表（规范化，用于统计/筛选/未来排序拖拽）。写入时用同一个 Server Action 保持两边一致，`options` 是唯一真相源。
- `status` 用 `draft / published / archived` 三态：`draft` = 待校对，`published` = 已入库，`archived` = 软删除（可恢复，防止误删丢题）。
- 判分快照：组卷时把题目内容快照进 `practice_session_questions.snapshot`，之后编辑/删除题库不会改变历史报告。

```sql
-- ============================================================
-- 0. 扩展
-- ============================================================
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

-- 注册即建资料（避免前端漏写）
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, split_part(coalesce(new.email,'user'), '@', 1))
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
  subject     text,                        -- 科目，如"审计学"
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
  ('queued','extracting','structuring','review','done','failed');

create table public.upload_batches (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  bank_id       uuid not null references public.banks(id) on delete cascade,
  file_name     text not null,
  file_path     text not null,            -- Storage 对象路径：{user_id}/{batch_id}/{file_name}
  mime_type     text not null,
  size_bytes    bigint not null,
  page_count    int,
  status        public.batch_status not null default 'queued',
  progress      int not null default 0 check (progress between 0 and 100),
  error_message text,
  ocr_text      text,                     -- 抽取出的原始文本，便于人工排查/重跑结构化
  question_count int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index idx_batches_user on public.upload_batches(user_id, created_at desc);
create index idx_batches_bank on public.upload_batches(bank_id, status);
create trigger trg_batches_touch before update on public.upload_batches
  for each row execute function public.touch_updated_at();

-- ============================================================
-- 5. 题目
-- ============================================================
create type public.question_type as enum
  ('single','multiple','judge','blank','short');
create type public.question_status as enum ('draft','published','archived');
create type public.question_difficulty as enum ('easy','medium','hard');

create table public.questions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  bank_id         uuid not null references public.banks(id) on delete cascade,
  batch_id        uuid references public.upload_batches(id) on delete set null,

  type            public.question_type not null,
  stem            text not null,
  options         jsonb not null default '[]'::jsonb,
                  -- [{"key":"A","text":"..."}, ...]；判断题固定 A=对 B=错
  answer          jsonb not null default '[]'::jsonb,
                  -- 单选 ["A"]；多选 ["A","C"]；判断 ["A"]；填空 ["答案1","答案2"]；简答 ["参考要点"]
  explanation     text,
  chapter         text,
  knowledge_point text,
  difficulty      public.question_difficulty not null default 'medium',
  tags            text[] not null default '{}',

  source_file     text,
  source_page     int,
  source_quote    text,                   -- 原文片段，供校对时比对

  status          public.question_status not null default 'draft',
  answer_confident boolean not null default true,  -- 答案是否高置信，低置信在校对列表高亮
  confidence      numeric(3,2),           -- 0.00~1.00，解析置信度
  needs_manual    boolean not null default false,

  ord             int not null default 0, -- 同批次内原始顺序
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint chk_answer_not_empty check (jsonb_typeof(answer) = 'array')
);
create index idx_questions_user_bank on public.questions(user_id, bank_id, status);
create index idx_questions_filter  on public.questions(user_id, bank_id, chapter, type, difficulty) where status = 'published';
create index idx_questions_batch   on public.questions(batch_id, ord);
create index idx_questions_stem_trgm on public.questions using gin (stem gin_trgm_ops);
create trigger trg_questions_touch before update on public.questions
  for each row execute function public.touch_updated_at();

-- ============================================================
-- 6. 选项（规范化镜像，服务于统计与未来拖拽排序）
-- ============================================================
create table public.question_options (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  option_key  text not null,              -- 'A' / 'B' / ...
  option_text text not null default '',
  sort_order  int not null default 0,
  is_correct  boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (question_id, option_key)
);
create index idx_options_question on public.question_options(question_id, sort_order);

-- ============================================================
-- 7. 题目标签（自由标签，与 chapter/knowledge_point 并存）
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
create type public.session_status as enum ('in_progress','submitted','abandoned');

create table public.practice_sessions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  bank_id        uuid references public.banks(id) on delete set null,  -- null = 跨题库组卷
  title          text not null default '练习',
  config         jsonb not null default '{}'::jsonb,
                 -- {bankIds, chapters, types, count, order, mode, timeLimitSeconds}
  mode           text not null check (mode in ('instant','exam')),
  order_mode     text not null check (order_mode in ('random','sequential')),
  total_count    int not null check (total_count > 0),
  time_limit_seconds int,                 -- null = 不限时
  status         public.session_status not null default 'in_progress',
  cursor_index   int not null default 0,   -- 当前题号，用于断点续答
  score          numeric(6,2) not null default 0,
  max_score      numeric(6,2) not null default 0,
  correct_count  int not null default 0,
  wrong_count    int not null default 0,
  started_at     timestamptz not null default now(),
  submitted_at   timestamptz,
  duration_seconds int,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index idx_sessions_user on public.practice_sessions(user_id, created_at desc);
create index idx_sessions_active on public.practice_sessions(user_id, status) where status = 'in_progress';
create trigger trg_sessions_touch before update on public.practice_sessions
  for each row execute function public.touch_updated_at();

-- 8.1 组卷明细（含题目快照，保证历史报告不被后续编辑影响）
create table public.practice_session_questions (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.practice_sessions(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  question_id uuid references public.questions(id) on delete set null,
  position    int not null,
  snapshot    jsonb not null,             -- {type, stem, options, answer, explanation, chapter, knowledge_point, difficulty}
  points      numeric(6,2) not null default 1,   -- 每题分值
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
  is_correct    boolean,                  -- null = 未判（简答自评前）
  points_earned numeric(6,2) not null default 0,
  is_flagged    boolean not null default false,  -- 答题卡"标记待看"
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
  removed_at      timestamptz,            -- 软移除，可在设置里恢复
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, question_id)
);
create index idx_mistakes_user on public.mistakes(user_id, bank_id) where removed_at is null;
create index idx_mistakes_kp   on public.mistakes(user_id, knowledge_point) where removed_at is null;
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
-- 12. RLS：所有业务表"仅本人可见"
-- ============================================================
alter table public.profiles                enable row level security;
alter table public.banks                   enable row level security;
alter table public.upload_batches          enable row level security;
alter table public.questions               enable row level security;
alter table public.question_options        enable row level security;
alter table public.question_tags           enable row level security;
alter table public.practice_sessions       enable row level security;
alter table public.practice_session_questions enable row level security;
alter table public.practice_answers        enable row level security;
alter table public.mistakes                enable row level security;
alter table public.favorites               enable row level security;

-- profiles：本人可读写自己的资料
create policy p_profiles_self on public.profiles
  for all to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- 其余表统一策略（示例：banks / questions / options / tags / sessions / ssq / answers / mistakes / favorites / batches）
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
values ('uploads', 'uploads', false, 20971520,
        array['image/jpeg','image/png','image/webp',
              'application/pdf',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

create policy p_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'uploads'
              and (storage.foldername(name))[1] = auth.uid()::text);

create policy p_storage_select on storage.objects
  for select to authenticated
  using (bucket_id = 'uploads'
         and (storage.foldername(name))[1] = auth.uid()::text);

create policy p_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'uploads'
         and (storage.foldername(name))[1] = auth.uid()::text);

create policy p_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'uploads'
         and (storage.foldername(name))[1] = auth.uid()::text);
```

### 判分规则（写在服务端 `lib/grading.ts`）

| 题型 | 判分 | 分值 |
|---|---|---|
| 单选 / 判断 | `userAnswer[0] === answer[0]` | 1 |
| 多选 | 集合完全相等才得分（不设部分分，复习场景更贴近真实考试） | 1 |
| 填空 | 忽略首尾空格、全半角、大小写后与任一答案条目相同 | 1 |
| 简答 | 不自动判，交卷后进入"自评"，默认按未得分计，用户可改 | 1 |

---

## 四、页面清单与核心交互

| 路由 | 页面 | 核心内容 | 关键交互 |
|---|---|---|---|
| `/login` | 登录 / 注册 | 单页 tab 切换；邮箱 + 密码；忘记密码 | 表单校验（邮箱格式、密码 ≥ 8 位）；提交后回跳 `next` 参数；错误用行内提示不用弹窗（移动端弹窗遮挡键盘） |
| `/` | 首页 | 顶部问候 + 今日统计；题库卡片列表；最近 3 次测试；错题本入口（带数量角标） | 卡片点击进 `/bank?bankId=`；"开始测试"进 `/practice`；空态引导"新建第一个题库"；底部 Tab 栏（移动端） |
| `/upload` | 上传 + 待校对 | 两段式：① 上传区（拖拽 / 选择文件，文件队列含单项进度与失败原因）② 待校对列表（按 batch 分组） | 拖拽高亮；单文件进度条 + 取消；失败原因逐条文案（"格式不支持""超过 20MB""超过单批 10 个"）；轮询 batch 状态（2s，页面隐藏时暂停）；待校对项点击展开编辑器 |
| `/bank` | 题库管理 | 顶部筛选栏（科目 / 章节 / 题型 / 难度 / 关键词）；题目列表（虚拟滚动） | 筛选条件写进 URL query（可分享/刷新不丢）；单题编辑抽屉（题干、选项增删、答案点选、解析、章节、知识点、难度）；删除二次确认；导出下拉（JSON / CSV / Excel） |
| `/practice` | 组卷设置 | 选题库（多选）、章节、题型、题量滑块、顺序、模式、计时开关 | 实时显示"当前条件下可用题数"，超出即禁用开始按钮并提示；"上次配置"记忆在 `profiles.prefs` |
| `/practice/[sessionId]` | 答题页 | 进度条 + 题号 + 计时；题干；选项；底部"上一题/下一题/交卷"；答题卡抽屉 | 单选点击即选中（即时模式 300ms 后揭晓并锁定）；多选需点"确认"；即时模式揭晓后下方展开解析；答题卡显示已答/未答/标记；选项按钮最小高度 44px、间距 ≥ 8px；左右滑动手势（P1）；进入页面即从服务端恢复 cursor 与已答 |
| `/practice/[sessionId]/result` | 交卷报告 | 得分环、正确率、用时、错题数；"逐题回顾"列表；"错题重做"按钮 | 逐题回顾可展开每题（我的答案/正确答案/解析）；错题自动进错题本并提示"已加入错题本（N 题）"；提供"再来一次（仅错题）" |
| `/mistakes` | 错题本 | 按科目 / 知识点 / 题型筛选；列表含错误次数 | 单题重做（就地展开作答 + 即时揭晓）；批量重做（跳 `/practice` 并预置错题集）；移出错题本（软移除）；标记已掌握 |
| `/settings` | 账号与偏好 | 邮箱、昵称、默认模式/计时/顺序、数据导出、退出登录 | 修改昵称即存 `profiles`；导出全库 JSON；退出后清 Cookie 跳 `/login` |

**导航与适配**

- 移动端（< 768px）：底部 Tab 栏（首页 / 上传 / 题库 / 错题 / 我的），答题页隐藏 Tab 栏，改为全屏沉浸 + 底部固定操作条。
- 平板（768–1024px）：左侧窄图标栏。
- 桌面（> 1024px）：左侧 240px 侧边栏 + 内容区最大宽 1100px；题库管理用表格布局，答题页居中 720px 卡片。
- 字体、行高、圆角统一走 Tailwind theme，`text-base` 起，避免小屏正文过小。

---

## 五、项目目录结构

```
刷题/
├─ README.md
├─ .env.example
├─ Dockerfile
├─ docker-compose.yml
├─ next.config.mjs
├─ tailwind.config.ts
├─ postcss.config.mjs
├─ tsconfig.json
├─ package.json
├─ public/
│  ├─ manifest.webmanifest
│  └─ icons/…
├─ supabase/
│  ├─ migrations/0001_init.sql        # 上面第三节的完整 SQL
│  └─ seed.sql                        # 可选：演示题库
├─ src/
│  ├─ app/
│  │  ├─ layout.tsx                   # 根布局：字体、Toast、Providers
│  │  ├─ globals.css
│  │  ├─ page.tsx                     # 首页
│  │  ├─ login/page.tsx
│  │  ├─ upload/page.tsx
│  │  ├─ bank/page.tsx
│  │  ├─ practice/page.tsx
│  │  ├─ practice/[sessionId]/page.tsx
│  │  ├─ practice/[sessionId]/result/page.tsx
│  │  ├─ mistakes/page.tsx
│  │  ├─ settings/page.tsx
│  │  ├─ auth/
│  │  │  ├─ callback/route.ts         # 邮件确认/重置回跳
│  │  │  └─ signout/route.ts
│  │  └─ api/
│  │     ├─ upload/route.ts           # 接收文件 → Storage + batch
│  │     ├─ parse/route.ts            # 抽文本/OCR，写 ocr_text
│  │     ├─ structure/route.ts        # LLM 结构化 → draft 题目
│  │     ├─ batch/[id]/route.ts       # 轮询 batch 状态
│  │     ├─ export/route.ts           # JSON / CSV / XLSX
│  │     └─ practice/[id]/submit/route.ts
│  ├─ components/
│  │  ├─ ui/                          # Button/Input/Card/Sheet/Dialog/Progress/Toast/Skeleton
│  │  ├─ layout/                      # AppShell/Sidebar/BottomTabs/PageHeader
│  │  ├─ upload/                      # Dropzone/FileQueue/ParseProgress/ReviewList/QuestionEditor
│  │  ├─ bank/                        # FilterBar/QuestionTable/ExportMenu
│  │  ├─ practice/                    # QuestionCard/OptionList/AnswerSheet/Timer/ResultSummary
│  │  └─ mistakes/                    # MistakeCard/InlinePractice
│  ├─ lib/
│  │  ├─ supabase/{client,server,middleware}.ts
│  │  ├─ auth.ts                      # requireUser()
│  │  ├─ ai/{provider,volcengine,prompts,schema}.ts
│  │  ├─ parse/{docx,pdf,image,router}.ts
│  │  ├─ grading.ts
│  │  ├─ validation.ts                # zod：上传、题目、组卷
│  │  ├─ export.ts                    # 三种格式生成
│  │  └─ utils.ts
│  ├─ actions/                        # Server Actions
│  │  ├─ banks.ts  questions.ts  review.ts
│  │  ├─ sessions.ts  answers.ts  submit.ts
│  │  ├─ mistakes.ts  favorites.ts  profile.ts
│  ├─ types/
│  │  ├─ db.ts                        # 生成的 Supabase 类型
│  │  └─ domain.ts
│  └─ middleware.ts                   # 未登录访问受保护路由 → /login
```

---

## 六、四个里程碑（每个都可独立验收）

### M1｜骨架 + 账号 + 题库 CRUD（预计 1 天）

交付：仓库初始化、Tailwind 设计系统、Supabase 项目与全部 SQL 迁移、`/login` 真注册登录、`/` 首页、`/bank` 增删改查、`/settings` 基础、（可选）Vercel 首次部署。

验收：
- 用邮箱 A 注册 → 建"审计学"题库 → 退出 → 重新登录，题库还在。
- 用邮箱 B 登录，看不到 A 的任何题库；直接构造 API 请求读 A 的 bank id 返回 403 / 空。
- 375px / 768px / 1440px 三种宽度下无横向滚动、触控目标 ≥ 44px。
- `npm run build` 通过。

### M2｜上传 + 解析 + 校对入库 + 导出（预计 2–3 天，最难）

交付：`/upload` 全流程；`lib/parse/*` 三分支；`lib/ai/*` 抽取与结构化；批处理状态机与轮询；待校对编辑器（改 / 删 / 合并 / 拆）；`/bank` 筛选搜索与三种导出。

验收：
- 上传 1 张含 5 道选择题的截图 → 轮询结束显示"识别 5 题" → 待校对列表 5 条，题干/选项/答案齐全 → 手工改 1 条、删 1 条、合并 1 条 → 入库后 `/bank` 显示 3 题且内容正确。
- 上传 `.docx`（20 题）与带文字层的 PDF（30 题）→ 每题拆成独立结构化记录，章节/题型正确。
- 上传扫描版 PDF → 自动走视觉模型并出题；上传 `.zip` / 25MB 文件 → 前端与后端均拒绝并给出具体原因。
- 导出 JSON 可被 `JSON.parse` 且字段齐全；CSV 用 Excel 打开不乱码；XLSX 每行一题。

### M3｜组卷 + 答题 + 报告 + 错题本（预计 2 天）

交付：`/practice` 组卷、`/practice/[sessionId]` 答题（即时/考试双模式、答题卡、计时、自动交卷）、`/result` 报告、`/mistakes` 错题本、服务端判分与快照。

验收：
- 手机浏览器（375px 真机或 DevTools）完成 10 题即时模式：每选完一题立即显示对错 + 解析。
- 答题中途刷新页面 / 杀掉浏览器重开 → 回到原题、已答题目标记正确、已答内容还在。
- 交卷后：得分、正确率与手工核算一致；逐题回顾可展开；错题数量 = 错题本新增数量。
- 多选"漏选"判错、判断题答对得分、简答题走自评。
- 考试模式下答题期间不泄露答案（前端不预加载 answer 字段）。

### M4｜多端打磨 + 部署 + 交付文档（预计 1–2 天）

交付：平板/桌面布局细化、空态/骨架/错误边界、Toast 与失败重试、`/settings` 完整、PWA manifest、README（本地 30 分钟 + Vercel/自托管两种部署）、`.env.example`、验收 checklist、演示种子数据。

验收：
- 同一账号在手机与电脑分别登录：题库数量、错题本内容、最近测试记录完全一致（截图为证）。
- 计时组卷到点自动交卷并出报告；网络断开时给出"保存失败，点击重试"而不是静默丢答案。
- 全新机器按 README 从 `git clone` 到 `npm run dev` 打开首页 ≤ 30 分钟（含 Supabase 建项目与跑 SQL）。
- `npm run build && npm start` 通过；`docker build` 成功（可选）。
- 全仓库 `grep` 不到任何 API Key 明文；`.env.local` 未被提交。

---

## 七、需要你确认的问题（3 个）

1. **部署平台**：默认按 **Vercel + Supabase 云** 交付（最省事）。你是否已有自己的服务器想自托管（Docker）？如果有，我直接按自托管写部署文档，并调整 PDF 渲染的超时/内存策略。
2. **OCR / 大模型供应商**：默认用 **火山方舟（豆包视觉 + 豆包文本）**。你现在有可用的 `ARK_API_KEY` 吗？如果没有，要不要我同时实现一个"百度 OCR / 通义"备用适配器（代码多约 10%，但换供应商不用改业务）。
3. **登录方式**：只做邮箱密码就够吗？另外两个细节请一并定：注册后**是否需要邮箱验证才能用**（本地开发我建议关闭，生产开启），以及**是否要加微信登录**（会引入第三方审核与回调域名配置，我建议 v1 不做）。

---

回复「确认，开始」我就按 M1 → M4 输出完整可运行代码（每个文件给完整路径 + 完整内容，无 TODO、无省略号），最后附验收 checklist。
