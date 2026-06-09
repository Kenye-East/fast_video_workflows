import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import OpenAI, { toFile } from "openai";
import { pipeline, env } from "@huggingface/transformers";

type Transcriber = (audio: Float32Array, options?: unknown) => Promise<unknown>;

const MODEL_REPO = process.env.TRANSCRIBE_MODEL || "onnx-community/whisper-tiny";
const OPENAI_TRANSCRIBE_MODEL =
  process.env.OPENAI_TRANSCRIBE_MODEL || "whisper-1";
const SAMPLE_RATE = 16_000;

let transcriberPromise: Promise<Transcriber> | null = null;
let openaiClient: OpenAI | null = null;

env.allowLocalModels = false;
env.useBrowserCache = false;

export async function transcribeVideoFile(videoPath: string): Promise<string> {
  if (process.env.OPENAI_API_KEY && process.env.TRANSCRIBE_PROVIDER !== "local") {
    return transcribeWithOpenAI(videoPath);
  }
  if (process.env.TRANSCRIBE_PROVIDER !== "local") {
    throw new Error(
      "缺少 OPENAI_API_KEY，无法进行自动转写；如需本地转写，请设置 TRANSCRIBE_PROVIDER=local"
    );
  }

  const audio = await extractMonoFloat32(videoPath);
  const transcriber = await getServerTranscriber();
  const result = await transcriber(audio, {
    chunk_length_s: 30,
    stride_length_s: 5,
    language: "zh",
    task: "transcribe",
    return_timestamps: false,
  });
  return normalizeTranscribeResult(result);
}

async function transcribeWithOpenAI(videoPath: string): Promise<string> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "transcribe-audio-"));
  const audioPath = path.join(tmp, "audio.mp3");
  try {
    await extractMp3(videoPath, audioPath);
    const client = getOpenAIClient();
    const bytes = await fs.readFile(audioPath);
    const response = await client.audio.transcriptions.create({
      file: await toFile(bytes, "audio.mp3", { type: "audio/mpeg" }),
      model: OPENAI_TRANSCRIBE_MODEL,
      language: "zh",
    });
    return response.text?.trim() ?? "";
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

function getOpenAIClient(): OpenAI {
  if (openaiClient) return openaiClient;
  openaiClient = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    baseURL: process.env.OPENAI_BASE_URL || undefined,
  });
  return openaiClient;
}

async function extractMp3(videoPath: string, audioPath: string): Promise<void> {
  const ffmpeg = await whichFfmpeg();
  await new Promise<void>((resolve, reject) => {
    let stderr = "";
    const child = spawn(ffmpeg, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      videoPath,
      "-vn",
      "-ac",
      "1",
      "-ar",
      String(SAMPLE_RATE),
      "-b:a",
      "64k",
      audioPath,
    ], { stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`音频提取失败（exit ${code}）：${stderr.slice(-400)}`));
    });
  });
}

async function getServerTranscriber(): Promise<Transcriber> {
  transcriberPromise ??= pipeline(
    "automatic-speech-recognition",
    MODEL_REPO
  ) as unknown as Promise<Transcriber>;
  return transcriberPromise;
}

async function extractMonoFloat32(videoPath: string): Promise<Float32Array> {
  const ffmpeg = await whichFfmpeg();
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let stderr = "";
    const child = spawn(ffmpeg, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      videoPath,
      "-vn",
      "-ac",
      "1",
      "-ar",
      String(SAMPLE_RATE),
      "-f",
      "f32le",
      "pipe:1",
    ], { stdio: ["ignore", "pipe", "pipe"] });

    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`音频提取失败（exit ${code}）：${stderr.slice(-400)}`));
        return;
      }
      const buffer = Buffer.concat(chunks);
      if (buffer.byteLength < 4) {
        reject(new Error("视频中没有可转写的音频"));
        return;
      }
      const view = new Float32Array(
        buffer.buffer,
        buffer.byteOffset,
        Math.floor(buffer.byteLength / Float32Array.BYTES_PER_ELEMENT)
      );
      resolve(new Float32Array(view));
    });
  });
}

function normalizeTranscribeResult(result: unknown): string {
  if (result && typeof result === "object") {
    const record = result as Record<string, unknown>;
    if (typeof record.text === "string") return record.text.trim();
    if (Array.isArray(record.chunks)) {
      return record.chunks
        .map((chunk) =>
          chunk && typeof chunk === "object" && "text" in chunk
            ? String((chunk as { text?: unknown }).text ?? "")
            : ""
        )
        .filter(Boolean)
        .join("")
        .trim();
    }
  }
  return "";
}

function whichFfmpeg(): Promise<string> {
  return new Promise((resolve) => {
    const cmd = process.platform === "win32" ? "where" : "which";
    const child = spawn(cmd, ["ffmpeg"]);
    let out = "";
    child.stdout.on("data", (d) => {
      out += d.toString();
    });
    child.on("close", () => {
      const first = out
        .split(/\r?\n/)
        .find((line) => line.trim().endsWith("ffmpeg") || line.includes("ffmpeg"));
      resolve(first ? first.trim() : "ffmpeg");
    });
    child.on("error", () => resolve("ffmpeg"));
  });
}

export function isTranscribeFetchFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /fetch|network|download/i.test(error.message);
}

export function transcribeModelName(): string {
  return path.basename(MODEL_REPO);
}
