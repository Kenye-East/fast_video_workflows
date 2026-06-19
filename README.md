# Video Agent

> **本仓库是前端演示项目**——不包含 AI 推理服务本身。所有"语音克隆 / 文案改写 / 数字人合成 / 多平台发布"能力，都依赖你在本地独立部署的后端服务：
>
> | 服务 | 用途 | 仓库 | 默认地址 |
> |------|------|------|----------|
> | **CosyVoice** | 语音克隆 / TTS | https://github.com/FunAudioLLM/CosyVoice | `http://localhost:9880` |
> | **Duix-Avatar** | 数字人视频合成 | https://github.com/duixcom/Duix-avatar | `http://localhost:8383` |
>
> 请先按上面仓库的 README 把对应服务跑起来，再启动本前端。

---

## 项目结构

```
video_agent/
├── src/
│   ├── app/                     # Next.js 16 App Router
│   │   ├── api/                 # 后端代理路由（对外屏蔽上游服务地址）
│   │   │   ├── parse-douyin/    #   解析抖音分享链接，提取原视频
│   │   │   ├── transcribe/      #   浏览器内 Whisper 转写
│   │   │   ├── rewrite/         #   AI 改写口播文案
│   │   │   ├── tts/             #   调用 CosyVoice / FishSpeech 合成音频
│   │   │   ├── avatar/          #   提交 / 轮询 Duix 数字人合成任务
│   │   │   ├── cover/           #   ffmpeg + 模板生成封面图
│   │   │   ├── bgm/             #   背景音乐列表 / 试听
│   │   │   ├── publish/         #   Playwright 多平台一键发布
│   │   │   ├── publish-content/ #   AI 改写多平台标题 / 简介 / 标签
│   │   │   ├── stream/          #   BlobStore 视频 / 音频流式回放
│   │   │   ├── cleanup/         #   清理临时文件
│   │   │   └── dev/             #   仅 dev 环境使用
│   │   ├── components/          # 业务组件
│   │   ├── lib/                 # 工具库（blobStore / whisper / ffmpeg / cover / duix …）
│   │   ├── page.tsx             # 主工作台页面（五列布局）
│   │   └── layout.tsx
│   └── ...
├── publish/                     # Playwright 发布脚本（抖音 / 小红书 / B 站 / …）
├── scripts/
│   └── start-cosyvoice.ps1      # Windows 一键启动 CosyVoice
├── public/
│   ├── bgm/                     # 内置背景音乐
│   └── 6eb9bb70-…mp4            # 测试用成片（仅 dev 环境按钮可用）
├── package.json
└── README.md
```

## 前置依赖

1. **Node.js ≥ 20.9.0**
2. **ffmpeg**（封面抽帧、字幕烧录、BGM 混音、视频转码）
3. 本地启动：
   - CosyVoice（`http://localhost:9880`）
   - Duix-Avatar（`http://localhost:8383`）
4. （可选）Playwright Chromium：`npx playwright install chromium`

## 配置

复制环境变量模板并按需修改：

```bash
cp .env.local.example .env.local
```

关键变量：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `DUIX_AVATAR_URL` | `http://localhost:8383` | Duix 数字人服务地址 |
| `DUIX_MAX_VIDEO_SECONDS` | `30` | 数字人合成允许的最大原视频时长 |
| `COSYVOICE_URL` | `http://localhost:9880` | CosyVoice TTS 地址 |
| `FISH_TTS_URL` | `http://localhost:18180` | FishSpeech TTS 地址（TTS 路由兜底） |
| `OPENAI_API_KEY` | — | AI 改写（口播 / 多平台文案）需要 |

## 启动

```bash
# 1. 安装依赖
npm install

# 2. 启动 CosyVoice（Windows）
npm run cosyvoice

# 3. 另开终端，启动 Duix-Avatar（按其仓库 README 操作）

# 4. 启动前端
npm run dev
# 浏览器打开 http://localhost:3000
```

## 工作流

主页面五列布局对应一条流水线：

1. **解析原视频**：粘贴抖音分享链接，自动下载并提取原口播文案
2. **AI 改写 / 选素材**：改写文案、选数字人形象 / 音频 / BGM
3. **数字人合成**：提交到 Duix，轮询得到成片
4. **生成封面**：选模板 + 比例（横 / 竖 / 自动），ffmpeg 烧文字
5. **多平台一键发布**：AI 改写标题 / 简介 / 标签 → Playwright 推送到抖音 / 小红书 / B 站
