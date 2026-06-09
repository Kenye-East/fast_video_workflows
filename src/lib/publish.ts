/**
 * 多平台发布：把 Node 子进程调用 publish/index.js 包装成可 await 的函数
 * 默认 dry-run，--submit + --confirm-publish 才真实发布
 */

import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs/promises";

export type PublishPlatform = "douyin" | "xiaohongshu" | "bilibili" | "all";

export type PublishOptions = {
  videoPath: string;
  coverPath?: string;
  title?: string;
  desc?: string;
  tags?: string[];
  platforms?: PublishPlatform[];
  submit?: boolean;
  confirmPublish?: boolean;
};

export type PublishResult = {
  ok: boolean;
  summary: string;
  raw: string;
};

/**
 * 同步执行 publish/index.js
 * - cwd: 项目根目录（确保 publish-config.json 能被找到）
 */
export function runPublish(opts: PublishOptions): Promise<PublishResult> {
  return new Promise(async (resolve, reject) => {
    const cwd = process.cwd();
    const indexJs = path.join(cwd, "publish", "index.js");
    try {
      await fs.access(indexJs);
    } catch {
      reject(new Error(`找不到 publish/index.js：${indexJs}`));
      return;
    }
    try {
      await fs.access(opts.videoPath);
    } catch {
      reject(new Error(`视频文件不存在：${opts.videoPath}`));
      return;
    }
    if (opts.coverPath) {
      try {
        await fs.access(opts.coverPath);
      } catch {
        reject(new Error(`封面文件不存在：${opts.coverPath}`));
        return;
      }
    }

    const args = [
      indexJs,
      "-p",
      (opts.platforms ?? ["all"]).join(","),
      "-v",
      opts.videoPath,
    ];
    if (opts.coverPath) args.push("-c", opts.coverPath);
    if (opts.title) args.push("-t", opts.title);
    if (opts.desc) args.push("-d", opts.desc);
    if (opts.tags?.length) args.push("--tags", opts.tags.join(","));
    if (opts.submit) {
      args.push("--submit");
      if (opts.confirmPublish) args.push("--confirm-publish");
    }

    const child = spawn(process.execPath, args, { cwd, env: process.env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (b) => (stdout += b.toString()));
    child.stderr.on("data", (b) => (stderr += b.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      const raw = stdout + (stderr ? `\n[stderr]\n${stderr}` : "");
      resolve({ ok: code === 0, summary: tailSummary(raw), raw });
    });
  });
}

function tailSummary(raw: string): string {
  const lines = raw.split(/\r?\n/).filter(Boolean);
  return lines.slice(-12).join("\n");
}
