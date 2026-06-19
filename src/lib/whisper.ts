"use client";

/**
 * 浏览器端本地转写封装。
 * pipeline 在 Web Worker 里运行，避免 ONNX 推理阻塞主线程导致浏览器弹「页面无响应」。
 */

type ModelSize = "small" | "base";
export type ProgressCallback = (info: {
  status:
    | "initiate"
    | "download"
    | "progress"
    | "done"
    | "ready"
    | "start"
    | "decode"
    | "transcribe";
  file?: string;
  name?: string;
  progress?: number;
  loaded?: number;
  total?: number;
  text?: string;
}) => void;

const MODEL_REPO: Record<ModelSize, string> = {
  small: "Xenova/whisper-small",
  base: "Xenova/whisper-base",
};

export type TranscriptionSegment = {
  text: string;
  start: number;
  end: number;
};

// ── Worker 管理 ────────────────────────────────────────────────

let _worker: Worker | null = null;
let _workerLoadedSize: ModelSize | null = null;
let _msgId = 0;

type PendingMsg = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  onProgress?: ProgressCallback;
};
const _pending = new Map<number, PendingMsg>();

function getWorker(): Worker {
  if (_worker) return _worker;
  _worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), {
    type: "module",
  });
  _worker.onmessage = (e: MessageEvent) => {
    const { id, type, payload } = e.data as {
      id: number;
      type: "loaded" | "result" | "error" | "progress";
      payload: unknown;
    };
    const pending = _pending.get(id);
    if (!pending) return;
    if (type === "progress") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const d = payload as any;
      pending.onProgress?.({
        status: d?.status ?? "progress",
        file: d?.file,
        name: d?.name,
        progress: typeof d?.progress === "number" ? d.progress : undefined,
        loaded: d?.loaded,
        total: d?.total,
      });
      return;
    }
    _pending.delete(id);
    if (type === "error") {
      pending.reject(
        new Error((payload as { message?: string })?.message ?? "Worker error")
      );
    } else {
      pending.resolve(payload);
    }
  };
  _worker.onerror = (e) => {
    for (const p of _pending.values()) p.reject(new Error(e.message));
    _pending.clear();
  };
  return _worker;
}

function workerSend(
  type: "load" | "transcribe",
  payload: Record<string, unknown>,
  onProgress?: ProgressCallback
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const id = ++_msgId;
    _pending.set(id, { resolve, reject, onProgress });
    const audio = payload.audio;
    const transfer: Transferable[] =
      audio instanceof Float32Array ? [audio.buffer] : [];
    getWorker().postMessage({ id, type, payload }, transfer);
  });
}

async function ensureLoaded(size: ModelSize, onProgress?: ProgressCallback) {
  if (_workerLoadedSize === size) return;
  onProgress?.({ status: "initiate", name: size });
  await workerSend("load", { model: MODEL_REPO[size] }, onProgress);
  _workerLoadedSize = size;
  onProgress?.({ status: "ready" });
}

// ── 取消令牌 ───────────────────────────────────────────────────

type CancelToken = { cancelled: boolean };
let _currentToken: CancelToken | null = null;

export function cancelTranscribe(): void {
  if (_currentToken) _currentToken.cancelled = true;
}

// ── 公开接口 ───────────────────────────────────────────────────

export async function getTranscriber(
  size: ModelSize = "small",
  onProgress?: ProgressCallback
): Promise<(audio: Blob | Float32Array, lang?: string, onInferProgress?: ProgressCallback) => Promise<string>> {
  await ensureLoaded(size, onProgress);
  return (audio, _lang, onInferProgress) =>
    transcribe(audio, onInferProgress ?? onProgress);
}

export async function getTimestampedTranscriber(
  size: ModelSize = "small",
  onProgress?: ProgressCallback
): Promise<(audio: Blob | Float32Array, lang?: string, onInferProgress?: ProgressCallback) => Promise<TranscriptionSegment[]>> {
  await ensureLoaded(size, onProgress);
  return (audio, _lang, onInferProgress) =>
    transcribeSegments(audio, onInferProgress ?? onProgress);
}

// ── 核心转写 ───────────────────────────────────────────────────

async function transcribe(
  audio: Blob | Float32Array,
  onProgress?: ProgressCallback
): Promise<string> {
  const token: CancelToken = { cancelled: false };
  _currentToken = token;

  let input: Float32Array;
  if (audio instanceof Blob) {
    onProgress?.({ status: "decode", progress: 0 });
    input = await blobToFloat32(audio);
    if (token.cancelled) { _currentToken = null; throw new TranscribeCancelledError(); }
  } else {
    input = audio;
  }

  const CHUNK_SEC = 30;
  const chunkSize = 16000 * CHUNK_SEC;
  const total = input.length;
  const parts: string[] = [];

  try {
    const totalChunks = Math.max(1, Math.ceil(total / chunkSize));
    for (let i = 0; i < totalChunks; i++) {
      if (token.cancelled) throw new TranscribeCancelledError();
      const chunk = input.slice(i * chunkSize, Math.min((i + 1) * chunkSize, total));
      onProgress?.({ status: "transcribe", progress: Math.round((i / totalChunks) * 100) });
      const result = await workerSend("transcribe", {
        audio: chunk,
        opts: { return_timestamps: true },
      }, onProgress);
      parts.push(extractText(result));
      onProgress?.({ status: "transcribe", progress: Math.round(((i + 1) / totalChunks) * 100) });
    }
  } finally {
    if (_currentToken === token) _currentToken = null;
  }

  return parts.join("").trim();
}

async function transcribeSegments(
  audio: Blob | Float32Array,
  onProgress?: ProgressCallback
): Promise<TranscriptionSegment[]> {
  const token: CancelToken = { cancelled: false };
  _currentToken = token;

  let input: Float32Array;
  if (audio instanceof Blob) {
    onProgress?.({ status: "decode", progress: 0 });
    input = await blobToFloat32(audio);
    if (token.cancelled) { _currentToken = null; throw new TranscribeCancelledError(); }
  } else {
    input = audio;
  }

  const CHUNK_SEC = 30;
  const chunkSize = 16000 * CHUNK_SEC;
  const total = input.length;
  const segments: TranscriptionSegment[] = [];

  try {
    const totalChunks = Math.max(1, Math.ceil(total / chunkSize));
    for (let i = 0; i < totalChunks; i++) {
      if (token.cancelled) throw new TranscribeCancelledError();
      const start = i * chunkSize;
      const chunk = input.slice(start, Math.min(start + chunkSize, total));
      const offsetSec = start / 16000;
      onProgress?.({ status: "transcribe", progress: Math.round((i / totalChunks) * 100) });
      const result = await workerSend("transcribe", {
        audio: chunk,
        opts: { return_timestamps: true },
      }, onProgress);
      segments.push(...extractSegments(result, offsetSec));
      onProgress?.({ status: "transcribe", progress: Math.round(((i + 1) / totalChunks) * 100) });
    }
  } finally {
    if (_currentToken === token) _currentToken = null;
  }

  return mergeShortSegments(segments);
}

export class TranscribeCancelledError extends Error {
  constructor() {
    super("转写已取消");
    this.name = "TranscribeCancelledError";
  }
}

// ── 结果解析 ───────────────────────────────────────────────────

function extractText(result: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = result as any;
  if (typeof r?.text === "string") return r.text;
  if (Array.isArray(r?.chunks))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return r.chunks.map((c: any) => c.text).filter(Boolean).join("");
  return "";
}

function extractSegments(result: unknown, offsetSec: number): TranscriptionSegment[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = result as any;
  if (!Array.isArray(r?.chunks)) {
    const text = extractText(result).trim();
    return text ? [{ text, start: offsetSec, end: offsetSec + 2.5 }] : [];
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return r.chunks.map((chunk: any) => {
    const text = typeof chunk?.text === "string" ? chunk.text.trim() : "";
    const ts = chunk?.timestamp;
    const s = Array.isArray(ts) && typeof ts[0] === "number" ? ts[0] : (chunk?.start ?? 0);
    const en = Array.isArray(ts) && typeof ts[1] === "number" ? ts[1] : (chunk?.end ?? s + 2.5);
    return {
      text,
      start: Math.max(0, s + offsetSec),
      end: Math.max(s + offsetSec + 0.2, en + offsetSec),
    };
  }).filter((seg: TranscriptionSegment) => seg.text);
}

function mergeShortSegments(segments: TranscriptionSegment[]): TranscriptionSegment[] {
  const merged: TranscriptionSegment[] = [];
  for (const seg of segments) {
    const last = merged[merged.length - 1];
    if (last && last.text.length < 18 && seg.start - last.end <= 0.8 && last.text.length + seg.text.length <= 28) {
      last.text = `${last.text}${seg.text}`;
      last.end = seg.end;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

// ── 音频解码 ───────────────────────────────────────────────────

/**
 * 将音频 Blob 转为 16kHz 单声道 Float32Array。
 * 先以系统默认采样率解码，再用 OfflineAudioContext 精确重采样到 16kHz。
 */
async function blobToFloat32(blob: Blob): Promise<Float32Array> {
  const arr = await blob.arrayBuffer();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Ctor: any =
    (window as unknown as { AudioContext: typeof AudioContext }).AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx: AudioContext = new Ctor();
  try {
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    const TARGET_RATE = 16000;
    if (decoded.sampleRate === TARGET_RATE) return decoded.getChannelData(0);
    const numFrames = Math.ceil(decoded.duration * TARGET_RATE);
    const offline = new OfflineAudioContext(1, numFrames, TARGET_RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const resampled = await offline.startRendering();
    return resampled.getChannelData(0);
  } finally {
    if (ctx.state !== "closed") await ctx.close().catch(() => undefined);
  }
}

export async function captureAudioFromVideo(
  video: HTMLVideoElement,
  durationMs: number
): Promise<Float32Array> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Ctor: any =
    (window as unknown as { AudioContext: typeof AudioContext }).AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx: AudioContext = new Ctor({ sampleRate: 16000 });
  const stream = (video as unknown as { captureStream?: () => MediaStream }).captureStream
    ? (video as unknown as { captureStream: () => MediaStream }).captureStream()
    : (video as unknown as { mozCaptureStream: () => MediaStream }).mozCaptureStream();
  const source = ctx.createMediaStreamSource(stream);
  const bufferSize = Math.ceil((ctx.sampleRate * durationMs) / 1000);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  let collected = 0;
  return new Promise<Float32Array>((resolve, reject) => {
    processor.onaudioprocess = (e: AudioProcessingEvent) => {
      const ch = e.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(ch));
      collected += ch.length;
      if (collected >= bufferSize) {
        source.disconnect();
        processor.disconnect();
        const merged = new Float32Array(collected);
        let off = 0;
        for (const c of chunks) { merged.set(c, off); off += c.length; }
        ctx.close().catch(() => undefined);
        resolve(merged);
      }
    };
    source.connect(processor);
    processor.connect(ctx.destination);
    video.play().catch(reject);
    setTimeout(() => reject(new Error("音频采集超时")), Math.max(durationMs + 30_000, 60_000));
  });
}
