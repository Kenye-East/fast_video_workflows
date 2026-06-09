"use client";

/**
 * 浏览器端本地转写封装。
 * 默认使用用户历史验证可用的 @xenova/transformers + Xenova/whisper-small。
 */

type ModelSize = "small" | "base";
type ProgressCallback = (info: {
  status: "initiate" | "download" | "progress" | "done" | "ready" | "start";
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

type AutomaticSpeechRecognitionPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<unknown>;

type XenovaRuntime = {
  pipeline: (
    task: "automatic-speech-recognition",
    model: string,
    options?: Record<string, unknown>
  ) => Promise<AutomaticSpeechRecognitionPipeline>;
  env: {
    allowLocalModels: boolean;
    useBrowserCache: boolean;
  };
};

let _runtime: Promise<XenovaRuntime> | null = null;
let _pipe: AutomaticSpeechRecognitionPipeline | null = null;
let _loadedSize: ModelSize | null = null;

async function loadRuntime(): Promise<XenovaRuntime> {
  _runtime ??= import("@xenova/transformers/dist/transformers.min.js").then(
    (mod) => {
      const runtime = mod as unknown as XenovaRuntime;
      runtime.env.allowLocalModels = false;
      runtime.env.useBrowserCache = true;
      return runtime;
    }
  );
  return _runtime;
}

export async function getTranscriber(
  size: ModelSize = "small",
  onProgress?: ProgressCallback
): Promise<
  (audio: Blob | Float32Array, lang?: string) => Promise<string>
> {
  if (_pipe && _loadedSize === size) {
    return transcribe.bind(null, _pipe);
  }
  onProgress?.({ status: "initiate", name: size });
  const { pipeline } = await loadRuntime();
  const transcriber = await pipeline(
    "automatic-speech-recognition",
    MODEL_REPO[size],
    {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      progress_callback: (data: any) => {
        if (onProgress && data && typeof data === "object") {
          onProgress({
            status: data.status,
            file: data.file,
            name: data.name,
            progress:
              typeof data.progress === "number" ? data.progress : undefined,
            loaded: data.loaded,
            total: data.total,
          });
        }
      },
    }
  );
  _pipe = transcriber;
  _loadedSize = size;
  onProgress?.({ status: "ready" });
  return transcribe.bind(null, _pipe);
}

async function transcribe(
  pipe: AutomaticSpeechRecognitionPipeline,
  audio: Blob | Float32Array,
  language: string = "zh"
): Promise<string> {
  // 若传入 Blob，统一转为 16kHz 单声道 Float32Array
  let input: Float32Array;
  if (audio instanceof Blob) {
    input = await blobToFloat32(audio);
  } else {
    input = audio;
  }
  const result = await pipe(input, {
    chunk_length_s: 30,
    stride_length_s: 5,
    language,
    task: "transcribe",
    return_timestamps: false,
  });

  // 兼容单段 / 多段两种返回
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = result as any;
  if (typeof r?.text === "string") return r.text;
  if (Array.isArray(r?.chunks)) {
    return r.chunks
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((c: any) => c.text)
      .filter(Boolean)
      .join("");
  }
  return "";
}

/**
 * 将音频 Blob 转为 16kHz 单声道 Float32Array
 * 走 Web Audio API decodeAudioData
 */
async function blobToFloat32(blob: Blob): Promise<Float32Array> {
  const arr = await blob.arrayBuffer();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Ctor: any =
    (window as unknown as { AudioContext: typeof AudioContext }).AudioContext ||
    (
      window as unknown as {
        webkitAudioContext: typeof AudioContext;
      }
    ).webkitAudioContext;
  const ctx: AudioContext = new Ctor({ sampleRate: 16000 });
  try {
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    // 取第一个声道
    return decoded.getChannelData(0);
  } finally {
    // 不立即关闭，方便复用
    if (ctx.state !== "closed") await ctx.close().catch(() => undefined);
  }
}

/**
 * 从 video 元素直接抽取音频（用于浏览器内边播放边转写）
 */
export async function captureAudioFromVideo(
  video: HTMLVideoElement,
  durationMs: number
): Promise<Float32Array> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Ctor: any =
    (window as unknown as { AudioContext: typeof AudioContext }).AudioContext ||
    (
      window as unknown as {
        webkitAudioContext: typeof AudioContext;
      }
    ).webkitAudioContext;
  const ctx: AudioContext = new Ctor({ sampleRate: 16000 });
  const stream: MediaStream = (video as unknown as { captureStream?: () => MediaStream })
    .captureStream
    ? (video as unknown as { captureStream: () => MediaStream }).captureStream()
    : (video as unknown as { mozCaptureStream: () => MediaStream })
        .mozCaptureStream();
  const source = ctx.createMediaStreamSource(stream);
  const bufferSize = Math.ceil((ctx.sampleRate * durationMs) / 1000);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  let total = 0;
  return new Promise<Float32Array>((resolve, reject) => {
    processor.onaudioprocess = (e: AudioProcessingEvent) => {
      const ch = e.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(ch));
      total += ch.length;
      if (total >= bufferSize) {
        source.disconnect();
        processor.disconnect();
        const merged = new Float32Array(total);
        let off = 0;
        for (const c of chunks) {
          merged.set(c, off);
          off += c.length;
        }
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
