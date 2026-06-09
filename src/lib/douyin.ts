/**
 * 抖音无水印视频解析
 * - 通过子进程调用 get-video.py（Playwright + 抖音 API）
 * - 返回元数据 + 本地下载文件路径（供后续 Whisper 转写直接读取）
 * - 走 Next.js Route Handler 调用，避免浏览器 CORS
 */

import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs/promises";

export type DouyinMeta = {
  videoUrl: string;
  /** 本地已下载的视频文件绝对路径，供 Whisper 转写 */
  localPath?: string;
  cover?: string;
  title?: string;
  author?: string;
  duration?: number;
};

export class DouyinError extends Error {
  code: string;
  constructor(message: string, code = "PARSE_FAILED") {
    super(message);
    this.name = "DouyinError";
    this.code = code;
  }
}

/**
 * 提取短链重定向后的真实 URL（用于展示与日志，不参与下载）
 */
async function resolveRedirect(url: string): Promise<string> {
  if (!/^https?:\/\//i.test(url)) {
    throw new DouyinError("链接格式无效", "INVALID_URL");
  }
  if (/video\/\d+/.test(url)) return url;
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      cache: "no-store",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      },
    });
    return res.url || url;
  } catch {
    return url;
  }
}

/**
 * 通过子进程调用 get-video.py 解析并下载抖音视频
 *  - 入参：单个分享链接
 *  - 返回：元数据 + 本地下载文件路径
 *
 *  约定：get-video.py 解析成功后会在最后一行打印 JSON
 *  { video_url, local_path, title, author?, duration? }
 */
function callPythonParser(shareUrl: string): Promise<{
  videoUrl: string;
  localPath?: string;
  title?: string;
  author?: string;
  duration?: number;
}> {
  return new Promise((resolve, reject) => {
    const py =
      process.env.DOUYIN_PYTHON ||
      (process.platform === "win32" ? "python" : "python3");
      const cwd = /*turbopackIgnore: true*/ process.cwd();
      const script = path.join(
        /*turbopackIgnore: true*/ process.cwd(),
        "get-video.py"
      );
    const child = spawn(py, [script, shareUrl, "--json"], {
      cwd,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (b) => (stdout += b.toString()));
    child.stderr.on("data", (b) => (stderr += b.toString()));
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code !== 0) {
        reject(
          new DouyinError(
            `get-video.py 退出码 ${code}：${stderr.slice(-300) || "无 stderr"}`,
            "PYTHON_FAILED"
          )
        );
        return;
      }
      // 解析最后一行 JSON
      const lines = stdout.trim().split(/\r?\n/);
      const last = lines[lines.length - 1] || "";
      try {
        const data = JSON.parse(last);
        if (typeof data.video_url !== "string" || !data.video_url.trim()) {
          reject(
            new DouyinError(
              "get-video.py 未返回 video_url：" + last.slice(0, 200),
              "NO_VIDEO_URL"
            )
          );
          return;
        }
        resolve({
          videoUrl: data.video_url,
          localPath:
            typeof data.local_path === "string" ? data.local_path : undefined,
          title: typeof data.title === "string" ? data.title : undefined,
          author: typeof data.author === "string" ? data.author : undefined,
          duration:
            typeof data.duration === "number" ? data.duration : undefined,
        });
      } catch {
        reject(
          new DouyinError(
            "get-video.py 输出无法解析为 JSON：\n" +
              stdout.slice(-400) +
              (stderr ? "\nstderr: " + stderr.slice(-200) : ""),
            "BAD_OUTPUT"
          )
        );
      }
    });
  });
}

/**
 * 主入口：解析抖音链接
 * 1. 重定向解析短链（用于日志）
 * 2. 子进程调用 get-video.py 完成解析 + 下载
 * 3. 返回元数据 + 本地文件路径
 */
export async function parseDouyin(shareUrl: string): Promise<DouyinMeta> {
  if (!shareUrl) throw new DouyinError("链接不能为空", "EMPTY_URL");

  // 确认脚本存在
  try {
    await fs.access(
      path.join(/*turbopackIgnore: true*/ process.cwd(), "get-video.py")
    );
  } catch {
    throw new DouyinError(
      "未在项目根目录找到 get-video.py，无法解析",
      "SCRIPT_MISSING"
    );
  }

  // 触发重定向（仅用于日志/校验）
  try {
    await resolveRedirect(shareUrl);
  } catch {
    // 不阻断；让 Python 端自行处理
  }

  try {
    return await callPythonParser(shareUrl);
  } catch (e) {
    if (e instanceof DouyinError) throw e;
    throw new DouyinError(
      "解析失败：" + (e instanceof Error ? e.message : "未知"),
      "ALL_FAILED"
    );
  }
}
