# 视频仿写 AI 智能体｜技术架构文档

> 2026-06-08 第三次迭代：
> - 文案改写：Hugging Face LLM → **SenseNova DeepSeek（OpenAI 兼容协议）**
> - 抖音解析：内置解析 → **Node 子进程调用 `get-video.py`（Playwright + 抖音 API）**
> - 数字人：**Duix 内置 TTS 合成配音**（用户上传短视频 + 改写文案），无需再单独上传声音
> - 新增：**ffmpeg 字幕烧录**（白字 + 黑色描边，底部居中）
> - 新增：**多平台一键发布**（包装 `publish/index.js`，dry-run 优先，真实发布需二次确认）
> - UI：**大屏三列横排**全宽布局，工作流改**悬浮 tooltip**；技术框架不展示在页面中

## 1. 架构设计

```mermaid
flowchart TB
    subgraph Client["浏览器端 (Next.js Client)"]
        UI["React + Tailwind 工作台 UI\n· 三列横排全宽布局\n· 工作流悬浮 tooltip"]
        Whisper["@xenova/transformers\nWhisper WASM 端侧推理"]
        WebAudio["Web Audio API\n音频提取"]
    end

    subgraph Server["Next.js Serverless API"]
        ParseAPI["/api/parse-douyin\nNode 子进程 → get-video.py"]
        RewriteAPI["/api/rewrite\nSenseNova DeepSeek Chat 改写"]
        AvatarAPI["/api/avatar\nDuix-Avatar + ffmpeg 烧字幕"]
        PublishAPI["/api/publish\nNode 子进程 → publish/index.js"]
    end

    subgraph External["外部服务 (免费/开源)"]
        SenseNova["SenseNova DeepSeek\n(OpenAI 兼容协议)"]
        Duix["Duix-Avatar\n内置 TTS + 数字人引擎"]
        GetVideo["get-video.py\nPlaywright + 抖音 API"]
        Publish["publish/index.js\n抖音/小红书/B 站 Playwright"]
        Ffmpeg["ffmpeg\n字幕烧录(libx264)"]
    end

    UI -->|"粘贴链接"| ParseAPI
    ParseAPI -->|"子进程"| GetVideo
    UI -->|"播放视频"| WebAudio
    WebAudio -->|"PCM/WAV"| Whisper
    UI -->|"原文案 + 风格"| RewriteAPI
    RewriteAPI -->|"prompt"| SenseNova
    UI -->|"真人短视频 + 改写文案 + 字幕开关"| AvatarAPI
    AvatarAPI -->|"驱动合成"| Duix
    AvatarAPI -->|"可选烧字幕"| Ffmpeg
    UI -->|"标题/正文/标签 + 视频URL"| PublishAPI
    PublishAPI -->|"子进程 dry-run/submit"| Publish
```

## 2. 技术描述（全部为 2026-06 最新稳定版）

- **前端框架**：Next.js 16.2.7（App Router + Turbopack 默认）+ React 19.2.7 + TypeScript 5.9
- **样式方案**：Tailwind CSS 4.3.0（Oxide 引擎 + CSS-first 配置） + `@tailwindcss/postcss` 4.3.0 + clsx 2.1.1 + tailwind-merge 3.6.0；图标库 lucide-react 1.17.0
- **语音识别**：Transformers.js (`@xenova/transformers` 2.17.2，WebAssembly + ONNX Runtime Web)，默认模型 `onnx-community/whisper-small`（端侧推理，兼顾精度与体积），可按需切换 `onnx-community/whisper-base`（速度优先）
- **OpenAI 客户端**：`openai` ^4.77.0，指向 SenseNova 的 OpenAI 兼容端点
- **视频/音频处理**：原生 `<video>` 标签 + Web Audio API + ffmpeg（服务端烧字幕）
- **后端框架**：Next.js 16 Route Handlers（API Routes）统一代理，避免跨域、保护密钥
- **初始化工具**：create-next-app（TypeScript + Tailwind + App Router + ESLint 9 CLI）
- **数据校验**：zod 4.4.3（参数校验、限流策略）
- **第三方调用**：
  - **抖音解析**：Node 子进程调用 `get-video.py`（Playwright + 抖音 API / 第三方解析接口）解析并下载无水印视频
  - **AI 改写**：SenseNova DeepSeek Chat（OpenAI 兼容协议），baseURL `https://token.sensenova.cn/v1`，模型 `deepseek-v4-flash`
  - **数字人**：Duix-Avatar 开源引擎，**内置 TTS 合成用户音色配音**，由用户上传的真人出镜短视频（10-20s）+ 改写文案驱动
  - **字幕烧录**：服务端 ffmpeg 调 libx264 + srt（白字 + 1.5 黑色描边 + 底部居中）
  - **多平台发布**：Node 子进程调用 `publish/index.js`（Playwright + 抖音/小红书/B 站发布），默认 dry-run，真实发布需 `confirmPublish`
- **部署**：Vercel（Next.js 16 全栈）+ Duix-Avatar 单独部署（Docker / 本地服务） + publish/get-video 脚本独立运行
- **运行时**：Node.js 20.9+ LTS（Next.js 16 最低要求）
- **环境变量**：
  - `SENSENOVA_API_KEY`（必需，AI 改写）
  - `DOUYIN_PYTHON`（可选，指定 Python 解释器路径，默认 `python` / `python3`）
  - `DUIX_AVATAR_URL`（可选，Duix 服务地址，默认 `http://localhost:9000`）
  - `HF_TOKEN`（可选，TTS 公共通道兜底；数字人生成已不再走 TTS）

## 3. 路由定义

| 路由 | 用途 |
|------|------|
| `/` | 工作台首页（**大屏三列横排全宽布局**，工作流悬浮 tooltip） |
| `/api/parse-douyin` | POST：接收抖音链接，**Node 子进程调用 `get-video.py`**，返回无水印视频直链 / 本地下载路径 + 元数据 |
| `/api/rewrite` | POST：接收原文案 + 风格，**调用 SenseNova DeepSeek**，返回仿写文案 |
| `/api/avatar` | POST：接收**真人出镜短视频**（base64）+ 改写文案 + 可选字幕烧录开关；提交 Duix 合成任务后轮询 → 必要时 ffmpeg 烧字幕 → 写入 `public/avatars/` 返回本地直链。GET：按 `taskId` 轮询 Duix 状态 |
| `/api/publish` | POST：接收成片 URL + 标题/正文/标签 + 平台列表 + `submit/confirmPublish` 双开关；**Node 子进程包装 `publish/index.js`**；默认 dry-run |

## 4. API 定义

### 4.1 `/api/parse-douyin`

```ts
type ParseDouyinReq = {
  url: string; // 抖音分享链接
};

type ParseDouyinRes = {
  ok: boolean;
  videoUrl?: string;   // 无水印视频直链
  localPath?: string;  // 本地下载路径（get-video.py 写入的相对路径）
  cover?: string;
  title?: string;
  author?: string;
  duration?: number;
  error?: string;
  code?: string;       // 错误码：LINK_INVALID / NO_VIDEO_URL / PYTHON_FAILED / BAD_OUTPUT
};
```

### 4.2 `/api/rewrite`

```ts
type RewriteReq = {
  originalText: string;
  style?: "colloquial" | "drygoods" | "empathy" | "hook";
};

type RewriteRes = {
  ok: boolean;
  rewritten?: string;
  error?: string;
};
```

实现：使用 `openai` 客户端，baseURL = `https://token.sensenova.cn/v1`，model = `deepseek-v4-flash`。

### 4.3 `/api/avatar`

```ts
type AvatarSubmitReq = {
  /** 用户上传的真人出镜短视频 base64（10-20s，正面清晰） */
  videoBase64: string;
  /** 改写后的口播文案（Duix 内置 TTS 合成配音） */
  text: string;
  /** 是否烧录字幕到成片 */
  burnSubtitle?: boolean;
  /** 同步等待：true=等待完成一次性返回 videoUrl；false=返回 taskId 走轮询 */
  sync?: boolean;
};

type AvatarSubmitRes = {
  ok: boolean;
  taskId?: string;
  videoUrl?: string; // 本地直链 /avatars/xxx.mp4（已烧字幕）
  warning?: string;  // 字幕烧录失败等软错误
  error?: string;
};

type AvatarStatusRes = {
  ok: boolean;
  status?: "pending" | "processing" | "done" | "failed";
  videoUrl?: string;
  error?: string;
};
```

Duix 约定接口：
- `POST {DUIX_AVATAR_URL}/api/avatar/submit` body: `{ video: base64, text, cover? }` → `{ task_id }`
- `GET  {DUIX_AVATAR_URL}/api/avatar/status?task_id=xxx` → `{ status, video_url, error }`

### 4.4 `/api/publish`

```ts
type PublishReq = {
  videoUrl: string; // /avatars/xxx.mp4 或 http(s) 直链或绝对路径
  title: string;
  desc?: string;
  tags?: string[];
  platforms?: Array<"douyin" | "xiaohongshu" | "bilibili" | "all">;
  /** 必须同时 submit=true && confirmPublish=true 才会真正按下「发布」 */
  submit?: boolean;
  confirmPublish?: boolean;
};

type PublishRes = {
  ok: boolean;
  mode: "submit" | "dry-run";
  summary: string; // publish/index.js 输出尾部摘要
  raw?: string;
  error?: string;
};
```

## 5. 服务端架构（Next.js API Routes）

```mermaid
flowchart LR
    subgraph Route["/api/* (Route Handler)"]
        C["Controller\n参数校验/限流"]
        S["Service\n业务编排"]
        R["Repository\nHTTP Client (SenseNova/Duix) / 子进程"]
    end
    C --> S --> R
    R -->|fetch| SenseNova["SenseNova DeepSeek"]
    R -->|fetch| Duix["Duix-Avatar Service"]
    R -->|spawn get-video.py| DY["抖音解析"]
    R -->|spawn publish/index.js| PB["多平台发布"]
    R -->|spawn ffmpeg| FF["字幕烧录"]
```

- Controller：基于 zod 校验入参、统一异常处理、统一返回结构
- Service：拼接 prompt、调度子进程、处理流式响应
- Repository：
  - `senseNovaChat`（OpenAI 客户端 + 429/5xx 退避重试）
  - `submitAvatarTask` / `getAvatarStatus` / `waitAvatarDone`
  - `runPublish`（子进程包装 publish/index.js）
  - `burnTextToVideo`（ffmpeg + srt）

## 6. 数据模型

MVP 不持久化用户数据；如后续扩展可参考：

```mermaid
erDiagram
    PROJECT ||--o| VIDEO_META : parses
    PROJECT ||--o{ TRANSCRIPT : has
    PROJECT ||--o| REWRITE : has
    PROJECT ||--o| AVATAR_VIDEO : has
    PROJECT ||--o| PUBLISH_LOG : has

    PROJECT {
      string id PK
      string source_url
      datetime created_at
    }
    AVATAR_VIDEO {
      string id PK
      string project_id FK
      string avatar_video_path
      boolean subtitle_burned
    }
    PUBLISH_LOG {
      string id PK
      string project_id FK
      string platform
      string mode
      string summary
      datetime created_at
    }
```

## 7. 目录结构

```
video_agent/
├── app/
│   ├── layout.tsx
│   ├── page.tsx                  # 工作台首页（三列横排 + 悬浮 workflow tooltip）
│   ├── globals.css
│   └── api/
│       ├── parse-douyin/route.ts
│       ├── rewrite/route.ts
│       ├── avatar/route.ts
│       └── publish/route.ts
├── components/
│   ├── LinkInput.tsx
│   ├── VideoPreview.tsx
│   ├── RewritePanel.tsx
│   ├── AvatarPanel.tsx           # 上传短视频 + 字幕烧录开关
│   ├── PublishPanel.tsx          # 多平台一键发布
│   ├── StepIndicator.tsx
│   ├── Header.tsx                # 链接导向 kenyeeast.com
│   └── Footer.tsx
├── lib/
│   ├── sensenova.ts              # SenseNova DeepSeek 封装
│   ├── hf.ts                     # HF 通用 fetch（TTS 公共通道兜底）
│   ├── douyin.ts                 # 调 get-video.py
│   ├── duix.ts                   # Duix 调用封装
│   ├── whisper.ts                # 端侧 Whisper 封装
│   ├── subtitle.ts               # srt 生成 + ffmpeg 烧字幕
│   ├── publish.ts                # 调 publish/index.js
│   └── utils.ts
├── public/
│   └── avatars/                  # 烧字幕后的成片缓存
├── publish/                      # 既有 publish 脚本
├── get-video.py                  # 抖音解析脚本
├── .env.local
├── next.config.ts
├── tsconfig.json
├── package.json
└── .gitignore
```

## 8. 关键依赖（截至 2026-06-08 最新稳定版）

```jsonc
{
  "dependencies": {
    "next": "16.2.7",                            // Next.js 16 LTS
    "react": "19.2.7",
    "react-dom": "19.2.7",
    "@xenova/transformers": "2.17.2",            // 端侧 Whisper
    "openai": "^4.77.0",                         // OpenAI 客户端（指向 SenseNova）
    "clsx": "2.1.1",
    "tailwind-merge": "3.6.0",
    "lucide-react": "1.17.0",
    "zod": "4.4.3"
  },
  "devDependencies": {
    "typescript": "5.9",
    "@types/node": "25.9.2",
    "@types/react": "19.2.17",
    "@types/react-dom": "19.2.3",
    "tailwindcss": "4.3.0",
    "@tailwindcss/postcss": "4.3.0",
    "eslint": "9",
    "eslint-config-next": "16.2.7",
    "postcss": "8"
  },
  "engines": {
    "node": ">=20.9.0"
  }
}
```

> `openai` 与 `zod@4` 存在 peer dep 冲突（openai 仅 peerOptional zod@3），安装时需使用 `--legacy-peer-deps`。

## 9. 错误处理与限流策略

- SenseNova DeepSeek（OpenAI 兼容）：429 / 5xx 指数退避（1s / 2s），最多 2 次重试；最终失败返回友好提示。
- Duix-Avatar 调用超时（>180s）：返回 taskId，前端轮询 `/api/avatar?taskId=xxx`。
- ffmpeg 烧字幕失败：返回 `warning` 字段，不阻塞主流程，原始成片 URL 仍可下载。
- publish 脚本：默认 dry-run，不连真实账号；`submit=true && confirmPublish=true` 才走真实发布。
- Whisper 端侧加载失败：降级提示用户切换网络或重试。
- 抖音解析失败：返回具体错误码（LINK_INVALID / NO_VIDEO_URL / PYTHON_FAILED / BAD_OUTPUT），不暴露堆栈。

## 10. 部署与运行

```bash
# 1. 安装依赖（注意 openai 与 zod@4 的 peer 冲突）
npm install --legacy-peer-deps

# 2. 配置环境变量
cp .env.local.example .env.local
# 填入 SENSENOVA_API_KEY、DOUYIN_PYTHON（如自定义）、DUIX_AVATAR_URL、HF_TOKEN

# 3. 启动 Python 抖音解析（首次需安装 playwright）
python -m pip install -r requirements.txt  # 见 get-video.py 顶部 imports
playwright install chromium

# 4. 启动 Duix-Avatar 服务（独立项目）
# 5. 启动 Next.js
npm run dev
```
