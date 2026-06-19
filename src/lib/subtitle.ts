/**
 * 字幕烧录：使用 ffmpeg 给视频叠加白字+黑边字幕
 * - 服务端依赖 ffmpeg（PATH 中可调用）
 * - 字幕按时间均分（不依赖外部 ass 生成器）
 * - 字幕样式：白色加粗 + 1px 黑色描边，底部居中
 */

import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs/promises";
import os from "node:os";

export type SubtitleSegment = {
  text: string;
  /** 秒 */
  start: number;
  /** 秒 */
  end: number;
};

export type BurnOptions = {
  videoPath: string;
  /** 字幕文件绝对路径（.srt） */
  srtPath: string;
  /** 输出 mp4 路径 */
  outputPath: string;
};

/**
 * 把文本按总时长切分为 N 段字幕（每段一行）
 *  - 默认 1 段 / 2.5s 节奏
 */
export function buildSubtitleSegments(
  text: string,
  totalDurationSec: number
): SubtitleSegment[] {
  const cleaned = text
    .replace(/\s+/g, " ")
    .replace(/[\r\n]+/g, " ")
    .trim();
  if (!cleaned) return [];

  // 1 段 / 2.5s
  const segSec = 2.5;
  const segs: SubtitleSegment[] = [];
  let i = 0;
  let t = 0;
  while (i < cleaned.length && t < totalDurationSec) {
    const end = Math.min(t + segSec, totalDurationSec);
    const slice = cleaned.slice(i, i + 22); // 短句优先
    segs.push({ text: slice, start: t, end });
    i += slice.length;
    t = end;
  }
  return segs;
}

function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec - Math.floor(sec)) * 1000);
  return (
    String(h).padStart(2, "0") +
    ":" +
    String(m).padStart(2, "0") +
    ":" +
    String(s).padStart(2, "0") +
    "," +
    String(ms).padStart(3, "0")
  );
}

export async function writeSrt(
  segments: SubtitleSegment[],
  outPath: string
): Promise<void> {
  const body = segments
    .map((s, i) => `${i + 1}\n${fmtTime(s.start)} --> ${fmtTime(s.end)}\n${s.text}\n`)
    .join("\n");
  await fs.writeFile(outPath, body, "utf8");
}

function sanitizeSubtitleSegments(
  segments: SubtitleSegment[],
  durationSec?: number
): SubtitleSegment[] {
  const limit = durationSec && durationSec > 0 ? durationSec : undefined;
  return segments
    .map((segment) => {
      const start = Math.max(0, Number(segment.start) || 0);
      let end = Math.max(start + 0.2, Number(segment.end) || start + 2);
      if (limit) end = Math.min(end, limit);
      return {
        text: segment.text.replace(/\s+/g, " ").trim(),
        start,
        end,
      };
    })
    .filter((segment) => segment.text && segment.end > segment.start)
    .sort((a, b) => a.start - b.start);
}

function whichFfmpeg(): Promise<string> {
  return new Promise((resolve) => {
    const cmd = process.platform === "win32" ? "where" : "which";
    const child = spawn(cmd, ["ffmpeg"]);
    let out = "";
    child.stdout.on("data", (b) => (out += b.toString()));
    child.on("close", () => {
      const first = out.split(/\r?\n/).find((s) => s.trim().endsWith("ffmpeg") || s.includes("ffmpeg"));
      resolve(first || "ffmpeg");
    });
  });
}

/**
 * 烧录字幕到视频（白字 + 黑边 + 底部居中）
 */
export function burnSubtitles(opts: BurnOptions): Promise<void> {
  return new Promise(async (resolve, reject) => {
    const ffmpeg = await whichFfmpeg();
    // Windows 路径需要转义
    const esc = (s: string) => s.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");

    // force_style：白字 + 1.5 黑色描边 + 字号自适应
    const style =
      "FontName=PingFang SC,FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H66000000,BorderStyle=1,Outline=1.5,Shadow=0,Alignment=2,MarginV=24,Bold=1";
    const vf = `subtitles='${esc(opts.srtPath)}':force_style='${style}'`;

    const child = spawn(
      ffmpeg,
      [
        "-y",
        "-i", opts.videoPath,
        "-vf", vf,
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "22",
        "-c:a", "copy",
        opts.outputPath,
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
    let stderr = "";
    child.stderr.on("data", (b) => (stderr += b.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg 烧录字幕失败（exit ${code}）：\n${stderr.slice(-500)}`));
    });
  });
}

/**
 * 一次性工具：烧录文字到视频
 *  - 自动写临时 srt
 *  - 自动获取视频时长（ffprobe → fallback 10s）
 */
export async function burnTextToVideo(
  videoPath: string,
  text: string,
  outputPath: string,
  durationSec?: number
): Promise<void> {
  const dur = durationSec && durationSec > 0 ? durationSec : 10;
  const segs = buildSubtitleSegments(text, dur);
  if (!segs.length) {
    // 无字幕内容则直接拷贝
    await fs.copyFile(videoPath, outputPath);
    return;
  }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "srt-"));
  const srtPath = path.join(tmpDir, "subs.srt");
  try {
    await writeSrt(segs, srtPath);
    await burnSubtitles({ videoPath, srtPath, outputPath });
  } finally {
    fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function burnSegmentsToVideo(
  videoPath: string,
  segments: SubtitleSegment[],
  outputPath: string,
  durationSec?: number
): Promise<void> {
  const segs = sanitizeSubtitleSegments(segments, durationSec);
  if (!segs.length) {
    await fs.copyFile(videoPath, outputPath);
    return;
  }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "srt-"));
  const srtPath = path.join(tmpDir, "subs.srt");
  try {
    await writeSrt(segs, srtPath);
    await burnSubtitles({ videoPath, srtPath, outputPath });
  } finally {
    fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
