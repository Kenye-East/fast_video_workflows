import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";

export type ExtractOptions = {
  sampleRate?: number;
  channels?: number;
  maxDurationSeconds?: number;
  outPath?: string;
};

export async function extractAudioWav(
  mediaPath: string,
  opts: ExtractOptions = {}
): Promise<string> {
  const sampleRate = opts.sampleRate ?? 16000;
  const channels = opts.channels ?? 1;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "duix-audio-"));
  const out = opts.outPath || path.join(tmpDir, "audio.wav");

  await new Promise<void>((resolve, reject) => {
    const args = [
      "-y",
      "-i",
      mediaPath,
      "-vn",
      "-acodec",
      "pcm_s16le",
      "-ar",
      String(sampleRate),
      "-ac",
      String(channels),
    ];
    if (typeof opts.maxDurationSeconds === "number" && opts.maxDurationSeconds > 0) {
      args.push("-t", String(opts.maxDurationSeconds));
    }
    args.push(out);

    const proc = spawn("ffmpeg", args, {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let err = "";
    proc.stderr.on("data", (d) => (err += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `ffmpeg audio extraction failed (exit ${code}): ${err.slice(-500) || "no stderr"}`
          )
        );
      }
    });
  });

  return out;
}

export async function probeMediaDurationSeconds(mediaPath: string): Promise<number> {
  const output = await new Promise<string>((resolve, reject) => {
    const proc = spawn(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        mediaPath,
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => (stdout += d.toString()));
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(
          new Error(
            `ffprobe duration failed (exit ${code}): ${stderr.slice(-500) || "no stderr"}`
          )
        );
      }
    });
  });
  const duration = Number(output);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`ffprobe returned invalid duration: ${output || "empty"}`);
  }
  return duration;
}
