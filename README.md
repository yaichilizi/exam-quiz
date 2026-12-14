# 期末刷题 · 复习题库

上传截图 / Word / PDF → 自动识别题目 → 校对入库 → 手机、平板、电脑组卷刷题，错题本自动同步。

技术栈：**Next.js 14（App Router）+ TypeScript + Tailwind CSS + Supabase（Postgres / Auth / Storage）+ 火山方舟（豆包视觉 / 豆包文本）**。当前是**纯前端静态站**，构建产物直接发布到 GitHub Pages，不需要任何服务器。

---

## 0. 现在就能用的线上地址（无需装环境）

- 应用：**https://yaichilizi.github.io/exam-quiz/**
- 代码仓库：https://github.com/yaichilizi/exam-quiz
- 后端（数据库 / 登录 / 文件存储）：Supabase 云项目（免费额度）

手机、平板、电脑都直接打开上面的应用地址，同一个账号登录即可看到同一份题库和错题本，**不依赖任何一台电脑开机**。

### 0.1 首次使用必须做的一件事：填 AI Key

纯前端没有服务器，所以模型 Key 不能放在代码里（否则任何人打开网页都能偷走）。做法是让它只存在你自己的设备里：

1. 打开应用 → 底部「我的」→ **AI 识别设置**
2. 填入你自己的火山方舟 `API Key`、**视觉模型 ID**（识别图片/截图用）、**文本模型 ID**（拆 Word/PDF 用）
3. 点「保存到本机」

Key 存在浏览器的 localStorage，不上传服务器、不进仓库。换一台设备登录时，再填一次即可。不填 Key 也能正常刷题、组卷、看错题，只是「上传资料自动识题」会提示未配置。

### 0.2 静态版的边界（和早期服务端版的区别）

| 能力 | 静态版 |
|---|---|
| 登录 / 多端同步 / 题库 / 组卷 / 答题 / 交卷报告 / 错题本 / 导出 | 全部保留 |
| 图片、扫描截图 → 结构化题目 | 保留（浏览器直连方舟视觉模型，Key 在本地） |
| docx / 带文字层 PDF → 结构化题目 | 保留（浏览器端 mammoth / pdfjs 提取正文） |
| 扫描版 PDF（无文字层） | 不支持，直接截图上传即可 |
| 考试模式防作弊 | 仅界面层隐藏答案，纯前端无法阻止技术用户看请求；单人复习场景可接受 |

---

## 1. 30 分钟本地跑起来

### 准备（5 分钟）

1. **Node.js 18+**（推荐 20），`npm -v` 能输出版本即可。
2. 注册 [Supabase](https://supabase.com)（免费额度够个人用），新建一个 Project。
3. 注册 [火山方舟](https://console.volcengine.com/ark)，在「API Key 管理」里创建一个 Key，并**开通豆包视觉模型和文本模型的推理权限**（不开通也能跑通登录 / 题库 / 刷题，只是上传解析会报错）。

### 第一步：建表（5 分钟）

打开 Supabase 控制台 → **SQL Editor** → New query → 把 `supabase/migrations/0001_init.sql` 全文粘进去 → Run。

执行完确认这些表都在：`profiles / banks / upload_batches / questions / question_options / question_tags / practice_sessions / practice_session_questions / practice_answers / mistakes / favorites`，以及 Storage 里的私有桶 `uploads`。

> 本地开发建议：**Authentication → Providers → Email → 关闭 "Confirm email"**，注册后可以直接登录。上线前再打开。

### 第二步：配环境变量（2 分钟）

```bash
cp .env.example .env.local
```

填这 6 个值：

| 变量 | 从哪拿 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 同上 → Project API keys → `anon public` |
| `SUPABASE_SERVICE_ROLE_KEY` | 同上 → `service_role`（**只放服务端，不要提交**） |
| `ARK_API_KEY` | 火山方舟 → API Key |
| `ARK_VISION_MODEL` | 你开通的视觉模型 endpoint id，如 `doubao-seed-1-6-vision-250815` |
| `ARK_TEXT_MODEL` | 你开通的文本模型 endpoint id，如 `doubao-seed-1-6-250615` |

> 模型名以你控制台「在线推理」里显示的 **Endpoint ID** 为准，填错会返回 404。

### 第三步：启动（3 分钟）

```bash
npm install
npm run dev
```

打开 http://localhost:3000 → 注册 → 建「审计学」题库 → 去上传。

### 第四步：验收（15 分钟）

见文末「验收 checklist」。

---

## 2. 部署

### 方案 A：Vercel（推荐）

1. 把仓库推到 GitHub。
2. Vercel → New Project → 导入仓库，Framework 自动识别 Next.js。
3. 在 Environment Variables 里填 `.env.local` 里的 6 个变量，`APP_URL` 填你的线上域名。
4. Deploy。
5. 回到 Supabase → Authentication → URL Configuration：Site URL 填线上域名，Redirect URLs 加上 `https://你的域名/auth/callback`。

> 解析是长任务：`/api/parse` 与 `/api/structure` 都设置了 `maxDuration = 60`。Vercel Hobby 计划函数最长 60 秒，30 页以上的 PDF 建议拆开上传。

### 方案 B：自己的服务器（Docker）

```bash
# NEXT_PUBLIC_* 会被构建期内联进前端产物，所以必须作为 build-arg 传进去
docker build \
  --build-arg NEXT_PUBLIC_SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY="$NEXT_PUBLIC_SUPABASE_ANON_KEY" \
  -t exam-quiz .

docker run -d --name exam-quiz -p 3000:3000 --env-file .env.local exam-quiz
```

或者直接用 compose（它会自动读 `.env.local` 里的两个 public 变量当 build args）：

```bash
docker compose up -d --build
```

Supabase 可以是云端项目，也可以是自建实例（改 `NEXT_PUBLIC_SUPABASE_URL` / anon key 就行）；换 Supabase 项目后要重新 build，因为 public 变量已经写进了产物。

---

## 3. 功能与边界

### 已实现

- 邮箱注册 / 登录 / 忘记密码（Supabase Auth，密码由服务端加盐哈希，应用侧不存明文）
- 题库增删改、卡片列表、按题库/章节/题型/难度筛选、题干关键词搜索、分页
- 手动录题：没有大模型 Key 也能建题（题库页「+ 手动录题」，五类题型全支持）
- 上传：jpg / png / webp / docx / pdf，多选 + 拖拽 + 逐文件进度 + 逐条失败原因
- 解析：docx 直抽文本；PDF 先吃文字层，扫描页再转图；图片走豆包视觉；原始文本交给豆包文本结构化
- 待校对：逐题编辑、删除、合并（把被拆散的几条并成一条）、单选/多选/判断标正确答案、填空简答填标准答案；确认后入库
- 组卷：多题库、章节、题型、题量、随机/顺序、即时/交卷后、可选限时
- 答题：一次一题、答题卡、上一题/下一题、标记、即时模式选完立刻判分看解析、考试模式交卷统一判
- 断点续答：每次作答即写库，刷新/换设备回到原题且进度不丢
- 交卷报告：得分、正确率、答对/答错、用时、逐题回顾（含我的答案 / 正确答案 / 解析）
- 错题本：答错自动收录并累计次数，支持筛选、就地重做、移除、标记已掌握
- 导出：JSON / CSV / Excel（单题库或全部题库）
- 多端同步：全部数据在 Postgres，客户端不持有唯一副本
- 用户隔离：11 张业务表全部开启 RLS，Storage 私有桶 + 用户前缀
- PWA：可安装到手机桌面（不做离线缓存）

### 已知限制（有意为之）

| 限制 | 原因 |
|---|---|
| 简答 / 填空部分不自动判分（简答走自评） | 自动判主观题误判率高，会误导复习判断 |
| 多选不设部分分（漏选=错） | 贴近真实考试计分 |
| 单文件 ≤ 20MB、单批 ≤ 10 个、PDF 解析 ≤ 30 页 | 服务端函数超时与模型费用的上限 |
| 不支持离线刷题 | 与「换设备进度一致」冲突，收益低 |
| 不支持富文本公式排版 | v1 用纯文本 + 换行 + 题面配图，公式排版排进 v2 |
| 不做微信登录 | 少一个第三方审核与回调域名配置 |

---

## 4. 目录结构

```
src/
├─ app/
│  ├─ page.tsx                      首页：题库卡片 / 继续答题 / 最近测试 / 错题入口
│  ├─ login/page.tsx                登录 / 注册 / 重置密码
│  ├─ upload/page.tsx               上传 + 待校对
│  ├─ bank/page.tsx                 题库管理（筛选 / 搜索 / 编辑 / 删除 / 导出）
│  ├─ practice/page.tsx             组卷
│  ├─ practice/[sessionId]/page.tsx 答题
│  ├─ practice/[sessionId]/result/page.tsx 交卷报告
│  ├─ mistakes/page.tsx             错题本
│  ├─ settings/page.tsx             账号与偏好
│  ├─ auth/callback/route.ts        邮件验证 / 重置密码回跳
│  ├─ auth/signout/route.ts         退出
│  └─ api/
│     ├─ upload/route.ts            接收文件 → Storage + 上传批次
│     ├─ parse/route.ts             抽文本 / 图片转写
│     ├─ structure/route.ts         大模型结构化 → 待校对题目
│     ├─ batch/[id]/route.ts        批次状态轮询
│     └─ export/route.ts            JSON / CSV / XLSX
├─ actions/                         Server Actions：auth / banks / questions / sessions / mistakes / profile
├─ components/                      ui 原子组件 + 各页面客户端组件
├─ lib/
│  ├─ supabase/{client,server}.ts   Cookie 会话
│  ├─ auth.ts                       requireUser / ensureProfile
│  ├─ ai/{provider,volcengine,prompts,schema}.ts
│  ├─ parse/{docx,pdf,image,router}.ts
│  ├─ grading.ts                    判分规则
│  ├─ validation.ts                 zod 校验 + 上传限制
│  └─ export.ts                     三种导出格式
├─ types/                           领域类型
└─ middleware.ts                    会话刷新 + 未登录拦截
```

> 交卷走 Server Action（`submitSession`），不再额外开 HTTP 端点，判分逻辑只有一份，避免两套代码漂移。

---

## 5. 判分规则

| 题型 | 规则 | 分值 |
|---|---|---|
| 单选 / 判断 | 答案完全一致 | 1 |
| 多选 | 集合完全相等（漏选、多选都算错） | 1 |
| 填空 | 去空白、全半角归一、忽略常见标点与大小写后比对 | 1 |
| 简答 | 不自动判，交卷后自评 | 1 |

考试模式下服务端**不下发** `answer` / `explanation` 字段，前端拿不到答案，判分只在服务端发生。

---

## 6. 验收 checklist

- [ ] `npm install && npm run build` 通过
- [ ] 邮箱注册 → 建「审计学」题库 → 退出 → 重新登录，题库还在
- [ ] 换一个账号登录，看不到上一个账号的题库 / 错题 / 测试记录
- [ ] 上传一张含 5 道选择题的截图：轮询结束显示「识别 5 题」，待校对里 5 条题干 / 选项 / 答案齐全
- [ ] 在待校对里改 1 条、删 1 条、把 2 条合并成 1 条 → 入库后题库里是 3 条且内容正确
- [ ] 上传 `.docx`（20 题）与带文字层的 PDF（30 题）：每题拆成独立记录，章节与题型正确
- [ ] 上传扫描版 PDF：走视觉识别并出题（模型权限没开会明确报错，而不是静默失败）
- [ ] 上传 `.zip` 或 25MB 文件：前后端都拒绝，并给出具体原因
- [ ] 手机浏览器（375px）做 10 题，即时模式下每选完一题立刻看到对错 + 解析
- [ ] 答题中途刷新页面 / 杀掉浏览器重开：回到原题，已答内容与答题卡状态都在
- [ ] 交卷后得分、正确率与手工核算一致；逐题回顾可展开
- [ ] 错题数量 = 错题本新增数量；错题本可重做、可移除
- [ ] 考试模式答题期间看不到答案（浏览器里搜不到 `answer` 字段）
- [ ] 开限时 5 分钟的小卷，到点自动交卷并跳到报告
- [ ] 同一账号手机与电脑分别登录：题库数、错题本、最近测试完全一致
- [ ] 题库页导出 JSON / CSV / Excel，用 Excel 打开中文不乱码
- [ ] 仓库里搜不到任何 API Key 明文，`.env.local` 未提交

---

## 7. 常见问题

**打开首页报 500 / 只看到「页面没能加载出来」**
环境变量没生效。确认 `.env.local` 在项目根目录（不是 `src/` 下）、名字没拼错，改完要重启 `npm run dev`。

**上传后一直停在「识别文字」**
看 `/api/parse` 的返回。常见原因：`ARK_API_KEY` 没配 → 报「未配置环境变量」；模型 endpoint id 填错 → 404；图片过大被模型拒绝 → 换清晰度更高的原图。

**扫描版 PDF 报「无法渲染成图片」**
服务端渲染依赖 `@napi-rs/canvas`。Vercel 上已配置为 external package；如果自托管在 Alpine 镜像可能缺 glibc，换成 `node:20-bookworm-slim` 即可。

**识别出的题目很少 / 被合并成一条**
多半是原文没有题号分隔。可以在「待校对」里手动合并/拆分修正；也可以在 `src/lib/ai/prompts.ts` 的 `STRUCTURE_PROMPT` 里补一条针对你资料版式的规则（这个 prompt 是纯文本，改完重启即生效）。

**想换 OCR / 大模型供应商**
只改 `src/lib/ai/volcengine.ts` 两个函数的实现（`visionTranscribe` / `structureText`），页面、API、判分都不用动。

**登录提示「邮箱还没验证」**
Supabase → Authentication → Providers → Email → 关掉 Confirm email；或去邮箱点验证链接。

---

## 8. 零成本清单（全部用免费额度，不绑卡）

| 环节 | 免费方案 | 额度 | 对期末复习够不够 |
|---|---|---|---|
| 数据库 + 登录 + 文件存储 | Supabase Free（$0/月，无需信用卡） | 每个项目 500MB 数据库、1GB 文件存储、5GB 出网流量、最多 2 个活跃项目 | 一道题纯文本约 1–2KB，500MB 能放十万量级题目；截图平均 200KB–1MB，1GB 约存 1000–5000 张资料图 |
| 图片/扫描件识别 + 结构化 | 火山方舟「安心体验模式」 | 新账号每个模型 50 万 tokens，一次性、按模型独立计算 | 一张含 5 题的截图约消耗 1.5k–3k tokens（视觉 + 结构化两跳），50 万大约能跑 150–300 张图；纯文字 docx 更省 |
| 部署 | Vercel Hobby | 免费，函数单次最长 60 秒 | 个人用完全够；大 PDF 拆开传 |
| 本地开发 | `npm run dev` | 完全免费 | — |

两个免费方案的注意点：

1. **Supabase 免费项目连续 1 周不访问会被暂停**，进控制台点一下 Restore 即可恢复（暂停后 90 天内可恢复）。
2. **免费项目的默认邮件服务只给组织成员发信**：所以注册流程要关掉 Confirm email（邮件验证码收不到），忘记密码功能则需要自己配 SMTP（Authentication → Emails → SMTP Settings，用你自己的邮箱或任意免费 SMTP 服务）。

火山方舟那边：

- 开通模型服务要**实名认证**；只打算白嫖额度就先在「开通管理」打开**安心体验模式**——它只消耗赠送额度，快用完会自动停服（返回 429），不会产生超额账单，但关闭后无法再开。
- 免费额度只抵扣在线推理的 token，不抵扣联网搜索、批量推理等插件费用。

**完全不想碰大模型也能开工**：题库页点「+ 手动录题」，自己敲题干/选项/答案就能建题，然后把组卷、答题、交卷报告、错题本这条主链全部跑一遍（这些功能跟模型无关）。等 Key 到手再上传资料批量生成。


---

## 9. 改完代码后怎么重新发布（GitHub Pages）

```powershell
# 1) 按子路径构建（仓库页地址是 /exam-quiz，必须带这个前缀）
$env:NEXT_PUBLIC_BASE_PATH='/exam-quiz'; npm run build

# 2) 把 out/ 推到 gh-pages 分支；-t 必须带，否则 .nojekyll 不会上传
npx gh-pages -d out -t -b gh-pages -m "deploy"

# 3) 手动触发一次 Pages 构建（推送不会自动触发）
gh api -X POST /repos/yaichilizi/exam-quiz/pages/builds
```

> 为什么要 `.nojekyll`：GitHub Pages 默认跑 Jekyll，会把 `_next` 这种下划线开头的目录整个忽略，结果就是页面白屏、控制台一堆 404。带上 `-t` 上传 `.nojekyll` 后才会按普通静态站点发布。
