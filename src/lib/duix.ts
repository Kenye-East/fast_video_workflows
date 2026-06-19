/**
 * Duix-Avatar 数字人引擎调用封装
 * - 真实端点：POST /easy/submit、GET /easy/query（端口 8383）
 * - 文件通过 D:/Duix.Avatar_data/shared/ 共享卷与 Duix 容器交换
 *   容器内路径前缀为 /app/data，路径映射由 duixShared.ts 处理
 *
 * 提交任务 → 轮询状态 → 返回带声音的 mp4 直链
 *
 * 模式：
 *  - 文本模式（默认）：先用 Fish Speech 合成 text 配音，再把音频交给 Duix
 *  - 音频模式：显式传 audioBase64 时作为 audio_url 直传，
 *    Duix 只做口型对齐与画面合成，保留传入音频的声音/节奏
 */

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  writeToShared,
  containerPathToHostPath,
  DUIX_SHARED_CONFIG,
} from "@/lib/duixShared";
import { extractAudioWav, probeMediaDurationSeconds } from "@/lib/audioExtract";
import { stageFileIntoBlobStore } from "@/lib/serverFiles";

const DUIX_BASE = () =>
  (process.env.DUIX_AVATAR_URL || "http://localhost:8383").replace(/\/$/, "");

const DUIX_MAX_VIDEO_SECONDS = () =>
  Number(process.env.DUIX_MAX_VIDEO_SECONDS || 30);

const FISH_TTS_BASE = () =>
  (process.env.FISH_TTS_URL || "http://localhost:18180").replace(/\/$/, "");

const FISH_TTS_SHARED_DIR =
  process.env.FISH_TTS_SHARED_DIR || "D:/duix_avatar_data/voice/data";

const FISH_TTS_CONTAINER_DATA_PREFIX =
  process.env.FISH_TTS_CONTAINER_DATA_PREFIX || "/code/data";

type TtsProvider = "fish" | "cosyvoice";

const TTS_PROVIDER = (): TtsProvider =>
  process.env.TTS_PROVIDER === "cosyvoice" || process.env.COSYVOICE_URL
    ? "cosyvoice"
    : "fish";

const COSYVOICE_BASE = () =>
  (process.env.COSYVOICE_URL || "http://localhost:9880").replace(/\/$/, "");

declare global {
  var __videoAgentDuixResultUrls:
    | Map<string, string | { url: string; size: number; mtimeMs: number }>
    | undefined;
}

function resultUrlCache(): Map<
  string,
  string | { url: string; size: number; mtimeMs: number }
> {
  if (!globalThis.__videoAgentDuixResultUrls) {
    globalThis.__videoAgentDuixResultUrls = new Map();
  }
  return globalThis.__videoAgentDuixResultUrls;
}

export class DuixError extends Error {
  status?: number;
  code?: string;
  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = "DuixError";
    this.status = status;
    this.code = code;
  }
}

export type DuixSubmitRes = {
  taskId: string;
  /** 容器侧视频文件路径（调试用） */
  containerVideoPath?: string;
  /** 容器侧音频文件路径（调试用） */
  containerAudioPath?: string;
  /** 实际走的是哪个模式 */
  mode: "text" | "audio";
};

export type DuixStatusRes = {
  status: "pending" | "processing" | "done" | "failed";
  videoUrl?: string;
  error?: string;
  progress?: number;
};

type DuixApiEnvelope<T = unknown> = {
  code?: number;
  success?: boolean;
  msg?: string;
  message?: string;
  data?: T;
};

async function duixFetch<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const ctrl = new AbortController();
  const timeout = setTimeout(
    () => ctrl.abort(),
    init?.timeoutMs ?? 30_000
  );
  try {
    const res = await fetch(`${DUIX_BASE()}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new DuixError(
        `Duix 调用失败 ${res.status}: ${text.slice(0, 200)}`,
        res.status
      );
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof DuixError) throw e;
    if (e instanceof Error && e.name === "AbortError") {
      throw new DuixError(
        `Duix 服务响应超时（> ${Math.round(
          (init?.timeoutMs ?? 30_000) / 1000
        )}s），请检查网络或服务状态`,
        504,
        "TIMEOUT"
      );
    }
    const reason =
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (e as any)?.cause?.code ||
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (e as any)?.cause?.message ||
      (e instanceof Error ? e.message : "未知");
    const base = DUIX_BASE();
    const isUnset = !process.env.DUIX_AVATAR_URL;
    const hint = isUnset
      ? `当前未配置 DUIX_AVATAR_URL 环境变量，默认指向 ${base}。请确认数字人服务已启动，或在 .env.local 中设置正确地址。`
      : `请检查 Duix 服务 ${base} 是否可访问（是否启动、端口是否正确、防火墙/代理是否放行）。`;
    throw new DuixError(
      `无法连接 Duix 服务：${reason}。${hint}`,
      502,
      "DUIX_UNREACHABLE"
    );
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * 直接调用 Duix 真实端点提交合成任务
 * - /easy/submit：传入 audio_url + video_url（容器侧路径）
 * - 真实 GPU 处理可能持续数分钟，调用方应轮询 /easy/query
 */
async function callEasySubmit(input: {
  audioPath: string;
  videoPath: string;
  code: string;
  text?: string;
}): Promise<void> {
  const body = {
    audio_url: input.audioPath,
    video_url: input.videoPath,
    code: input.code,
    chaofen: 0,
    watermark_switch: 0,
    pn: 1,
    // 部分 Duix 版本支持 text 字段触发内置 TTS，传了 audio_url 时会被忽略
    ...(input.text ? { text: input.text } : {}),
  };
  const data = await duixFetch<DuixApiEnvelope>(`/easy/submit`, {
    method: "POST",
    body: JSON.stringify(body),
    // 提交阶段 Duix 自身是异步排队，不应该等 GPU 跑完，10s 足矣
    timeoutMs: 10_000,
  });
  assertDuixSubmitAccepted(data);
}

function assertDuixSubmitAccepted(data: DuixApiEnvelope): void {
  if (typeof data.code === "number" && data.code !== 10000) {
    const busy = data.code === 10001;
    throw new DuixError(
      `Duix 提交失败：${data.msg || data.message || `业务码 ${data.code}`}`,
      busy ? 503 : 502,
      busy ? "DUIX_BUSY" : "DUIX_SUBMIT_REJECTED"
    );
  }
  if (data.success === false) {
    throw new DuixError(
      `Duix 提交失败：${data.msg || data.message || "服务返回失败"}`,
      502,
      "DUIX_SUBMIT_REJECTED"
    );
  }
}

/**
 * 提交数字人合成任务
 * @param input.videoBase64 用户上传的真人出镜短视频 base64
 * @param input.text 改写后的口播文案（仅 text 模式使用）
 * @param input.referenceText 上传参考视频里实际说的话，用于 Fish Speech 声音克隆对齐
 * @param input.audioBase64 可选：若提供，则进入「音频模式」并忽略 text。
 *   未提供时默认先用 Fish Speech 朗读改写文案，再交给 Duix。
 * @param input.coverBase64 预留封面
 */
export async function submitAvatarTask(input: {
  videoBase64: string;
  text: string;
  referenceText?: string;
  audioBase64?: string;
  coverBase64?: string;
}): Promise<DuixSubmitRes> {
  // 1. 生成任务号 + 写入视频到共享盘
  const code = `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const videoBuf = Buffer.from(input.videoBase64, "base64");
  const video = await writeToShared(videoBuf, `${code}.mp4`);
  const duration = await probeMediaDurationSeconds(video.hostPath);
  const maxDuration = DUIX_MAX_VIDEO_SECONDS();
  if (duration > maxDuration) {
    await fs.rm(video.hostPath, { force: true }).catch(() => {});
    throw new DuixError(
      `视频时长 ${Math.round(duration)} 秒，超过 Duix 建议上限 ${maxDuration} 秒。请截取 10-20 秒正面口播片段后再生成。`,
      400,
      "VIDEO_TOO_LONG"
    );
  }

  // 2. 准备音频
  let audioContainerPath: string;
  let mode: "text" | "audio";

  if (input.audioBase64) {
    // 音频模式：调用方已经提供原始音轨（base64 形式），直传
    const audioBuf = Buffer.from(input.audioBase64, "base64");
    const audio = await writeToShared(audioBuf, `${code}.wav`);
    audioContainerPath = audio.containerPath;
    mode = "audio";
  } else {
    try {
      const referenceWavHostPath = await extractAudioWav(video.hostPath);
      const generatedAudio = await synthesizeTextAudio({
        code,
        text: input.text,
        referenceAudioHostPath: referenceWavHostPath,
        referenceText: input.referenceText?.trim() || input.text,
      });
      const audio = await writeToShared(generatedAudio, `${code}.wav`);
      audioContainerPath = audio.containerPath;
      mode = "audio";
    } catch (e) {
      throw new DuixError(
        `文案配音生成失败：${e instanceof Error ? e.message : "未知错误"}`,
        502,
        "TTS_FAILED"
      );
    }
  }

  // 3. 提交
  if (mode === "audio" && audioContainerPath) {
    await callEasySubmit({
      audioPath: audioContainerPath,
      videoPath: video.containerPath,
      code,
    });
  } else {
    // text 模式：只传 text，由 Duix 内置 TTS 合成配音
    const data = await duixFetch<DuixApiEnvelope>(`/easy/submit`, {
      method: "POST",
      body: JSON.stringify({
        video_url: video.containerPath,
        text: input.text,
        code,
        chaofen: 0,
        watermark_switch: 0,
        pn: 1,
      }),
      timeoutMs: 10_000,
    });
    assertDuixSubmitAccepted(data);
  }

  return {
    taskId: code,
    containerVideoPath: video.containerPath,
    containerAudioPath: audioContainerPath || undefined,
    mode,
  };
}

export async function synthesizeAvatarAudio(input: {
  videoBase64?: string;
  text: string;
  referenceText?: string;
  referenceAudioBase64?: string;
}): Promise<{ audio: Buffer; duration: number; taskId: string }> {
  const code = `audio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "avatar-audio-"));
  const videoPath = path.join(tmp, `${code}.mp4`);
  const audioPath = path.join(tmp, `${code}.wav`);
  try {
    let referenceWavHostPath: string;
    if (input.referenceAudioBase64) {
      const referenceSourcePath = path.join(tmp, `${code}-reference-audio`);
      const referenceOutPath = path.join(tmp, `${code}-reference.wav`);
      await fs.writeFile(referenceSourcePath, Buffer.from(input.referenceAudioBase64, "base64"));
      referenceWavHostPath = await extractAudioWav(referenceSourcePath, {
        sampleRate: Number(process.env.COSYVOICE_SAMPLE_RATE || 24000),
        channels: 1,
        maxDurationSeconds: 25,
        outPath: referenceOutPath,
      });
    } else {
      if (!input.videoBase64) {
        throw new Error("缺少音色样本或可提取原声的视频");
      }
      await fs.writeFile(videoPath, Buffer.from(input.videoBase64, "base64"));
      referenceWavHostPath = await extractAudioWav(videoPath);
    }
    const audio = await synthesizeTextAudio({
      code,
      text: input.text,
      referenceAudioHostPath: referenceWavHostPath,
      referenceText: input.referenceText?.trim() || input.text,
    });
    await fs.writeFile(audioPath, audio);
    const duration = await probeMediaDurationSeconds(audioPath);
    return { audio, duration, taskId: code };
  } catch (e) {
    throw new DuixError(
      `文案配音生成失败：${e instanceof Error ? e.message : "未知错误"}`,
      502,
      "TTS_FAILED"
    );
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

async function synthesizeTextAudio(input: {
  code: string;
  text: string;
  referenceAudioHostPath: string;
  referenceText: string;
}): Promise<Buffer> {
  if (TTS_PROVIDER() === "cosyvoice") {
    return synthesizeWithCosyVoice(input);
  }
  return synthesizeWithFishSpeech(input);
}

async function synthesizeWithFishSpeech(input: {
  code: string;
  text: string;
  referenceAudioHostPath: string;
  referenceText: string;
}): Promise<Buffer> {
  await fs.mkdir(FISH_TTS_SHARED_DIR, { recursive: true });
  const refName = `${input.code}_ref.wav`;
  const refHostPath = path.join(FISH_TTS_SHARED_DIR, refName);
  await fs.copyFile(input.referenceAudioHostPath, refHostPath);
  const referenceAudio = `${FISH_TTS_CONTAINER_DATA_PREFIX}/${refName}`.replace(
    /\/+/g,
    "/"
  );

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180_000);
  try {
    const res = await fetch(`${FISH_TTS_BASE()}/v1/invoke`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: input.text,
        format: "wav",
        reference_audio: referenceAudio,
        reference_text: input.referenceText,
        streaming: false,
        normalize: true,
        use_memory_cache: "off",
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Fish Speech 调用失败 ${res.status}: ${text.slice(0, 200)}`);
    }
    return Buffer.from(await res.arrayBuffer());
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new Error("Fish Speech 响应超时");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeWithCosyVoice(input: {
  text: string;
  referenceAudioHostPath: string;
  referenceText: string;
}): Promise<Buffer> {
  const refAudio = await fs.readFile(input.referenceAudioHostPath);
  let lastError: Error | undefined;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await synthesizeWithCosyVoiceOnce(input, refAudio);
    } catch (e) {
      lastError = e instanceof Error ? e : new Error("CosyVoice 未知错误");
      if (attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  }
  if ((process.env.COSYVOICE_API_STYLE || "official") === "official") {
    try {
      return await synthesizeWithCosyVoiceCurl(input, refAudio);
    } catch (e) {
      lastError = e instanceof Error ? e : lastError;
    }
  }
  throw lastError || new Error("CosyVoice 生成失败");
}

async function synthesizeWithCosyVoiceOnce(
  input: {
    text: string;
    referenceAudioHostPath: string;
    referenceText: string;
  },
  refAudio: Buffer
): Promise<Buffer> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 240_000);
  try {
    const res = await fetchCosyVoice(input, refAudio, ctrl.signal);
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`CosyVoice 调用失败 ${res.status}: ${text.slice(0, 200)}`);
    }

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = (await res.json()) as {
        audio_base64?: string;
        wav_base64?: string;
        data?: string | { audio_base64?: string; wav_base64?: string };
      };
      const base64 =
        data.audio_base64 ||
        data.wav_base64 ||
        (typeof data.data === "string"
          ? data.data
          : data.data?.audio_base64 || data.data?.wav_base64);
      if (!base64) {
        throw new Error("CosyVoice 响应 JSON 中没有 audio_base64/wav_base64");
      }
      return Buffer.from(base64, "base64");
    }

    const body = Buffer.from(await res.arrayBuffer());
    if (body.byteLength < 2048) {
      throw new Error("CosyVoice 返回空音频，请重新生成或稍微调整文案后再试");
    }
    return contentType.includes("audio/wav") || isWav(body)
      ? body
      : pcm16ToWav(body, Number(process.env.COSYVOICE_SAMPLE_RATE || 24000), 1);
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new Error("CosyVoice 响应超时");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeWithCosyVoiceCurl(
  input: {
    text: string;
    referenceText: string;
  },
  refAudio: Buffer
): Promise<Buffer> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "cosy-curl-"));
  const refPath = path.join(tmp, "prompt.wav");
  const textPath = path.join(tmp, "tts.txt");
  const promptPath = path.join(tmp, "prompt.txt");
  try {
    await fs.writeFile(refPath, refAudio);
    await fs.writeFile(textPath, input.text, "utf8");
    await fs.writeFile(promptPath, input.referenceText, "utf8");
    const raw = await new Promise<Buffer>((resolve, reject) => {
      const proc = spawn(
        "curl.exe",
        [
          "-sS",
          "-X",
          "POST",
          `${COSYVOICE_BASE()}/inference_zero_shot`,
          "-F",
          `tts_text=<${textPath}`,
          "-F",
          `prompt_text=<${promptPath}`,
          "-F",
          `prompt_wav=@${refPath};type=audio/wav`,
        ],
        { stdio: ["ignore", "pipe", "pipe"] }
      );
      const chunks: Buffer[] = [];
      let stderr = "";
      const timer = setTimeout(() => {
        proc.kill();
        reject(new Error("CosyVoice curl 调用超时"));
      }, 240_000);
      proc.stdout.on("data", (d) => chunks.push(Buffer.from(d)));
      proc.stderr.on("data", (d) => (stderr += d.toString()));
      proc.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        const raw = Buffer.concat(chunks);
        if (code === 0) {
          resolve(raw);
        } else if (code === 18 && raw.byteLength >= 2048) {
          resolve(raw);
        } else {
          reject(new Error(`CosyVoice curl 调用失败 ${code}: ${stderr.slice(-300)}`));
        }
      });
    });
    if (raw.byteLength < 2048) {
      throw new Error("CosyVoice 返回空音频，请重新生成或稍微调整文案后再试");
    }
    return isWav(raw)
      ? raw
      : pcm16ToWav(raw, Number(process.env.COSYVOICE_SAMPLE_RATE || 24000), 1);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

async function fetchCosyVoice(
  input: { text: string; referenceText: string },
  refAudio: Buffer,
  signal: AbortSignal
): Promise<Response> {
  const style = process.env.COSYVOICE_API_STYLE || "official";
  if (style === "clone-json") {
    return fetch(`${COSYVOICE_BASE()}/api/tts/clone`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: input.text,
        prompt_text: input.referenceText,
        ref_text: input.referenceText,
        reference_text: input.referenceText,
        prompt_audio_base64: refAudio.toString("base64"),
        ref_audio_base64: refAudio.toString("base64"),
        reference_audio_base64: refAudio.toString("base64"),
        format: "wav",
        stream: false,
      }),
    });
  }

  const form = new FormData();
  form.set("tts_text", input.text);
  form.set("prompt_text", input.referenceText);
  const audioBytes = new Uint8Array(refAudio.byteLength);
  audioBytes.set(refAudio);
  form.set("prompt_wav", new Blob([audioBytes]), "prompt.wav");
  return fetch(`${COSYVOICE_BASE()}/inference_zero_shot`, {
    method: "POST",
    signal,
    body: form,
  });
}

function isWav(buf: Buffer): boolean {
  return (
    buf.length > 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WAVE"
  );
}

function pcm16ToWav(pcm: Buffer, sampleRate: number, channels: number): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * 2;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export async function getAvatarStatus(taskId: string): Promise<DuixStatusRes> {
  const data = await duixFetch<{
    code?: number;
    success?: boolean;
    status?: string | number;
    progress?: number;
    result?: string;
    video_url?: string;
    videoUrl?: string;
    error?: string;
    msg?: string;
    message?: string;
    data?: {
      status?: string | number;
      progress?: number;
      result?: string;
      video_url?: string;
      videoUrl?: string;
      error?: string;
      msg?: string;
      message?: string;
    };
  }>(`/easy/query?code=${encodeURIComponent(taskId)}`, {
    method: "GET",
  });

  // 兼容 Duix 多种返回字段命名
  const payload = data.data || data;
  const rawStatus = payload.status;
  const raw =
    typeof rawStatus === "number"
      ? String(rawStatus)
      : (rawStatus || "").toLowerCase();
  let rawVideoUrl =
    payload.video_url || payload.videoUrl || payload.result || data.video_url || data.videoUrl || data.result;
  if (!rawVideoUrl && data.code === 10004) {
    rawVideoUrl = await findLocalDuixResult(taskId);
  }
  const explicitError =
    payload.error ||
    payload.message ||
    data.error ||
    data.message;
  const message = payload.msg || data.msg;
  const progress =
    typeof payload.progress === "number"
      ? payload.progress
      : typeof data.progress === "number"
        ? data.progress
        : undefined;
  let status: DuixStatusRes["status"] = "pending";
  if (
    raw === "done" ||
    raw === "success" ||
    raw === "completed" ||
    raw === "2" ||
    (typeof rawVideoUrl === "string" && rawVideoUrl.length > 0)
  ) {
    status = "done";
  } else if (
    raw === "failed" ||
    raw === "error" ||
    raw === "3" ||
    data.success === false ||
    data.code === 10004
  ) {
    status = "failed";
  } else if (
    raw === "processing" ||
    raw === "running" ||
    raw === "in_progress" ||
    raw === "queue" ||
    raw === "queued" ||
    raw === "1" ||
    (typeof progress === "number" && progress > 0)
  ) {
    status = "processing";
  }

  let videoUrl = rawVideoUrl;
  if (status === "done" && rawVideoUrl) {
    const ready = await isDuixResultReady(rawVideoUrl);
    if (!ready) {
      status = "processing";
      videoUrl = undefined;
    } else {
      videoUrl = await normalizeDuixResultUrl(taskId, rawVideoUrl);
    }
  }

  return {
    status,
    videoUrl,
    error: status === "failed" ? explicitError || message : explicitError,
    progress,
  };
}

async function normalizeDuixResultUrl(
  taskId: string,
  rawUrl: string
): Promise<string> {
  if (
    rawUrl.startsWith("http://") ||
    rawUrl.startsWith("https://") ||
    rawUrl.startsWith("/api/stream/")
  ) {
    return rawUrl;
  }

  const cache = resultUrlCache();
  const cached = cache.get(taskId);

  const hostPath = await resolveDuixResultHostPath(rawUrl);
  const ext = path.extname(hostPath).toLowerCase();
  const stat = await fs.stat(hostPath);
  if (
    cached &&
    typeof cached !== "string" &&
    cached.size === stat.size &&
    cached.mtimeMs === stat.mtimeMs
  ) {
    return cached.url;
  }
  let sourcePath = hostPath;
  let tmpDir: string | undefined;
  try {
    if (ext !== ".mp4" || stat.size > 45 * 1024 * 1024) {
      tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "duix-result-"));
      sourcePath = path.join(tmpDir, `${taskId}.mp4`);
      await transcodeToMp4(hostPath, sourcePath);
    }
    await assertResultHasAudio(sourcePath);
    const staged = await stageFileIntoBlobStore(sourcePath, "avatars", "video/mp4", {
      taskId,
      source: rawUrl,
    });
    cache.set(taskId, {
      url: staged.url,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
    return staged.url;
  } finally {
    if (tmpDir) {
      fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

async function isDuixResultReady(rawUrl: string): Promise<boolean> {
  if (
    rawUrl.startsWith("http://") ||
    rawUrl.startsWith("https://") ||
    rawUrl.startsWith("/api/stream/")
  ) {
    return true;
  }
  try {
    const hostPath = await resolveDuixResultHostPath(rawUrl);
    const first = await fs.stat(hostPath);
    if (!first.isFile() || first.size < 256 * 1024) return false;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const second = await fs.stat(hostPath);
    if (first.size !== second.size || first.mtimeMs !== second.mtimeMs) {
      return false;
    }
    await assertResultHasAudio(hostPath);
    return true;
  } catch {
    return false;
  }
}

function assertResultHasAudio(inputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "csv=p=0",
        inputPath,
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => (stdout += d.toString()));
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0 && stdout.includes("audio")) {
        resolve();
      } else {
        reject(
          new Error(
            `Duix 结果缺少音轨或尚未写完整：${stderr.slice(-300) || "no audio stream"}`
          )
        );
      }
    });
  });
}

function transcodeToMp4(inputPath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      "ffmpeg",
      [
        "-y",
        "-i",
        inputPath,
        "-vf",
        "scale='min(720,iw)':-2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "30",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        outputPath,
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `ffmpeg 转换 Duix 结果失败（退出码 ${code}）：${
              stderr.slice(-500) || "无 stderr"
            }`
          )
        );
      }
    });
  });
}

async function findLocalDuixResult(taskId: string): Promise<string | undefined> {
  const candidates = [
    path.join(DUIX_SHARED_CONFIG.HOST_SHARED_DIR, "temp", `${taskId}-r.mp4`),
    path.join(DUIX_SHARED_CONFIG.HOST_SHARED_DIR, "temp", taskId, "result.avi"),
  ];
  for (const candidate of candidates) {
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile() && stat.size > 0) return candidate;
    } catch {
      // keep looking
    }
  }
}

async function resolveDuixResultHostPath(rawUrl: string): Promise<string> {
  if (/^[a-zA-Z]:[\\/]/.test(rawUrl)) return rawUrl;
  if (rawUrl.startsWith(`${DUIX_SHARED_CONFIG.CONTAINER_PREFIX}/`)) {
    return containerPathToHostPath(rawUrl);
  }
  if (rawUrl.startsWith("/") && !rawUrl.startsWith("//")) {
    const byTemp = path.join(
      DUIX_SHARED_CONFIG.HOST_SHARED_DIR,
      "temp",
      rawUrl.replace(/^\/+/, "")
    );
    try {
      await fs.access(byTemp);
      return byTemp;
    } catch {
      const byRoot = path.join(
        DUIX_SHARED_CONFIG.HOST_SHARED_DIR,
        rawUrl.replace(/^\/+/, "")
      );
      await fs.access(byRoot);
      return byRoot;
    }
  }
  return containerPathToHostPath(rawUrl);
}

export async function waitAvatarDone(
  taskId: string,
  opts: { intervalMs?: number; timeoutMs?: number } = {}
): Promise<DuixStatusRes> {
  const interval = opts.intervalMs ?? 3000;
  // GPU 合成 + 可能的首次模型训练，10 分钟比较稳
  const timeout = opts.timeoutMs ?? 600_000;
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const s = await getAvatarStatus(taskId);
    if (s.status === "done" || s.status === "failed") return s;
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new DuixError("Duix 合成超时", undefined, "TIMEOUT");
}
