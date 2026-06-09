/**
 * 封面生成：从视频抽取首帧 + 叠加艺术字（多风格随机）
 * - 全部使用 ffmpeg drawtext，无需额外图像库
 * - 风格：白底黑字、霓虹紫渐变、漫画描边、毛笔艺术、青蓝渐变、黑底金字、抖音风阴影...
 * - 输出 1080x1920 竖版封面（9:16），适合抖音 / 小红书
 */

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

export type CoverStyle = {
  id: string;
  name: string;
  /** ffmpeg drawtext 文本（不含字体/字号） */
  build: (args: DrawTextArgs) => string[];
};

type DrawTextArgs = {
  text: string;
  w: number; // 画布宽
  /** 画布高（备用，部分风格未使用） */
  h: number;
  esc: (s: string) => string;
};

const SAMPLE_FONTS = [
  "Noto Sans CJK SC",
  "Noto Sans SC",
  "PingFang SC",
  "Microsoft YaHei",
  "SimHei",
  "Source Han Sans SC",
];

function pickFont(): string {
  return SAMPLE_FONTS[Math.floor(Math.random() * SAMPLE_FONTS.length)];
}

export const COVER_STYLES: CoverStyle[] = [
  {
    id: "white_black",
    name: "白底黑字",
    build: ({ text, w, esc }) => [
      "-vf",
      `drawbox=x=0:y=0:w=iw:h=ih:color=white@0.92:t=fill,` +
        `drawtext=fontfile='':font='${pickFont()}':text='${esc(text)}':` +
        `fontcolor=black:fontsize=${
          Math.floor(w / Math.max(8, text.length))
        }:x=(w-text_w)/2:y=(h-text_h)/2`,
    ],
  },
  {
    id: "black_gold",
    name: "黑底金字",
    build: ({ text, w, esc }) => [
      "-vf",
      `drawbox=x=0:y=0:w=iw:h=ih:color=#0B0B0F@1:t=fill,` +
        `drawtext=fontfile='':font='${pickFont()}':text='${esc(text)}':` +
        `fontcolor=#F5C518:fontsize=${
          Math.floor(w / Math.max(7, text.length))
        }:x=(w-text_w)/2:y=(h-text_h)/2`,
    ],
  },
  {
    id: "neon_iris",
    name: "霓虹紫",
    build: ({ text, w, esc }) => [
      "-vf",
      `drawbox=x=0:y=0:w=iw:h=ih:color=#1A0B2E@0.85:t=fill,` +
        `drawtext=fontfile='':font='${pickFont()}':text='${esc(text)}':` +
        `fontcolor=#C4B5FD:fontsize=${
          Math.floor(w / Math.max(6, text.length))
        }:x=(w-text_w)/2:y=(h-text_h)/2:` +
        `box=1:boxcolor=#000000@0.4:boxborderw=18`,
    ],
  },
  {
    id: "cyan_glow",
    name: "青蓝流光",
    build: ({ text, w, esc }) => [
      "-vf",
      `drawbox=x=0:y=0:w=iw:h=ih:color=#0F1B2D@0.9:t=fill,` +
        `drawtext=fontfile='':font='${pickFont()}':text='${esc(text)}':` +
        `fontcolor=#67E8F9:fontsize=${
          Math.floor(w / Math.max(6, text.length))
        }:x=(w-text_w)/2:y=(h-text_h)/2:` +
        `box=1:boxcolor=#22D3EE@0.25:boxborderw=14`,
    ],
  },
  {
    id: "manga",
    name: "漫画描边",
    build: ({ text, w, esc }) => [
      "-vf",
      `drawbox=x=0:y=0:w=iw:h=ih:color=white@0.95:t=fill,` +
        `drawtext=fontfile='':font='${pickFont()}':text='${esc(text)}':` +
        `fontcolor=#111111:fontsize=${
          Math.floor(w / Math.max(5, text.length))
        }:x=(w-text_w)/2:y=(h-text_h)/2:` +
        `borderw=8:bordercolor=#FFFFFF`,
    ],
  },
  {
    id: "douyin_shadow",
    name: "抖音阴影",
    build: ({ text, w, esc }) => [
      "-vf",
      // 底层灰底 + 描边白字 + 投影
        `drawbox=x=0:y=0:w=iw:h=ih:color=#111827@0.9:t=fill,` +
        `drawtext=fontfile='':font='${pickFont()}':text='${esc(text)}':` +
        `fontcolor=#FFFFFF:fontsize=${
          Math.floor(w / Math.max(5, text.length))
        }:x=(w-text_w)/2:y=(h-text_h)/2:` +
        `borderw=4:bordercolor=#FE2C55:shadowcolor=#000000@0.7:shadowx=4:shadowy=4`,
    ],
  },
  {
    id: "vintage",
    name: "复古胶片",
    build: ({ text, w, esc }) => [
      "-vf",
      // 加一层泛黄滤镜
        `eq=brightness=0.05:saturation=0.7:contrast=1.1,` +
        `drawbox=x=0:y=0:w=iw:h=ih:color=#3A2A1A@0.3:t=fill,` +
        `drawtext=fontfile='':font='${pickFont()}':text='${esc(text)}':` +
        `fontcolor=#F5DEB3:fontsize=${
          Math.floor(w / Math.max(6, text.length))
        }:x=(w-text_w)/2:y=(h-text_h)/2:` +
        `box=1:boxcolor=#000000@0.4:boxborderw=12`,
    ],
  },
  {
    id: "minimal",
    name: "极简留白",
    build: ({ text, w, esc }) => [
      "-vf",
      // 透明叠层 + 大字 + 底部小标
        `drawbox=x=0:y=0:w=iw:h=ih:color=#FAFAFA@1:t=fill,` +
        `drawtext=fontfile='':font='${pickFont()}':text='${esc(text)}':` +
        `fontcolor=#0B0B0F:fontsize=${
          Math.floor(w / Math.max(4, text.length))
        }:x=(w-text_w)/2:y=h*0.42-text_h/2`,
    ],
  },
];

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

/** 随机抽一个风格 id */
export function pickRandomStyle(): CoverStyle {
  return COVER_STYLES[Math.floor(Math.random() * COVER_STYLES.length)];
}

/**
 * 从视频抽首帧 + 叠加艺术字
 * - 默认 1080x1920 竖版 9:16
 * - 首帧从 0.5s 抽（避开黑场）
 */
export async function generateCover(
  videoPath: string,
  text: string,
  outPath: string,
  styleId?: string
): Promise<{ styleId: string; styleName: string }> {
  const style =
    (styleId && COVER_STYLES.find((s) => s.id === styleId)) || pickRandomStyle();
  const ffmpeg = await whichFfmpeg();
  const esc = (s: string) =>
    s.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/%/g, "\\%");
  const W = 1080;
  const H = 1920;

  // 1) 抽帧 + 缩放到目标尺寸（保持比例 + 模糊背景）
  //    简化：直接抽 0.5s 帧 + 缩放填充
  const tmpFrame = path.join(os.tmpdir(), `frame-${Date.now()}.jpg`);
  await runFfmpeg(ffmpeg, [
    "-y",
    "-ss", "0.5",
    "-i", videoPath,
    "-frames:v", "1",
    "-vf", `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=20`,
    tmpFrame,
  ]);

  // 2) 叠文字 → outPath
  const vfParts = style.build({ text, w: W, h: H, esc });
  await runFfmpeg(ffmpeg, [
    "-y",
    "-i", tmpFrame,
    ...vfParts,
    "-frames:v", "1",
    "-q:v", "3",
    outPath,
  ]);

  // 清理
  fs.unlink(tmpFrame).catch(() => {});

  return { styleId: style.id, styleName: style.name };
}

function runFfmpeg(ffmpeg: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (b) => (stderr += b.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exit ${code}：\n${stderr.slice(-400)}`));
    });
  });
}
