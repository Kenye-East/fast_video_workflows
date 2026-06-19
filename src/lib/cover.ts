import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

export type CoverAspect = "auto" | "4:3" | "3:4";
export type ResolvedCoverAspect = Exclude<CoverAspect, "auto">;

export type CoverTemplate = {
  id: string;
  name: string;
  description: string;
};

export const COVER_STYLES: CoverTemplate[] = [
  {
    id: "editorial_tech",
    name: "编辑科技",
    description: "大标题与人物主视觉，适合教程、评测和产品介绍",
  },
  {
    id: "product_demo",
    name: "产品演示",
    description: "视频、音频、结果三段式，适合功能演示和工作流",
  },
  {
    id: "strong_opinion",
    name: "强观点拆解",
    description: "对比画面与结论标题，适合原理、争议和观点内容",
  },
  {
    id: "centered_title",
    name: "居中标题",
    description: "极简黑底，标题居中突出，适合金句、公告和短文案",
  },
];

export function pickRandomStyle(): CoverTemplate {
  return COVER_STYLES[Math.floor(Math.random() * COVER_STYLES.length)];
}

export async function generateCover(
  videoPath: string | undefined,
  text: string,
  outPath: string,
  styleId?: string,
  requestedAspect: CoverAspect = "auto"
): Promise<{
  styleId: string;
  styleName: string;
  aspect: ResolvedCoverAspect;
  width: number;
  height: number;
}> {
  const template =
    (styleId && COVER_STYLES.find((item) => item.id === styleId)) ||
    pickRandomStyle();
  const aspect = await resolveAspect(videoPath, requestedAspect);
  const { width, height } =
    aspect === "4:3"
      ? { width: 1600, height: 1200 }
      : { width: 1080, height: 1440 };
  const ffmpeg = await whichFfmpeg();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cover-template-"));
  const framePath = path.join(tmpDir, "frame.jpg");
  const titlePath = path.join(tmpDir, "title.txt");
  const wrappedTitle = wrapTitle(
    text,
    template.id === "product_demo"
      ? aspect === "4:3"
        ? 12
        : 7
      : template.id === "editorial_tech"
        ? 6
        : template.id === "centered_title"
          ? aspect === "4:3"
            ? 10
            : 6
          : aspect === "4:3"
            ? 9
            : 7
  );
  await fs.writeFile(titlePath, wrappedTitle, "utf8");

  try {
    if (videoPath) {
      // 有视频：抽首帧
      await runFfmpeg(ffmpeg, [
        "-y",
        "-ss",
        "0.8",
        "-i",
        videoPath,
        "-frames:v",
        "1",
        "-q:v",
        "2",
        framePath,
      ]);
    } else {
      // 无视频：合成纯黑底 jpg 作为底图，模板走原样逻辑
      await runFfmpeg(ffmpeg, [
        "-y",
        "-f",
        "lavfi",
        "-i",
        `color=c=#0B0F14:s=${width}x${height}`,
        "-frames:v",
        "1",
        "-q:v",
        "2",
        framePath,
      ]);
    }

    const render = buildTemplate({
      templateId: template.id,
      aspect,
      width,
      height,
      titlePath,
      titleLength: text.replace(/\s+/g, "").length,
    });
    const args = ["-y"];
    for (let i = 0; i < render.inputCount; i++) {
      args.push("-i", framePath);
    }
    args.push(
      "-filter_complex",
      render.filter,
      "-map",
      "[out]",
      "-frames:v",
      "1",
      "-q:v",
      "2",
      outPath
    );
    await runFfmpeg(ffmpeg, args);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  return {
    styleId: template.id,
    styleName: template.name,
    aspect,
    width,
    height,
  };
}

function buildTemplate(args: {
  templateId: string;
  aspect: ResolvedCoverAspect;
  width: number;
  height: number;
  titlePath: string;
  titleLength: number;
}): { inputCount: number; filter: string } {
  if (args.templateId === "product_demo") {
    return buildProductDemo(args);
  }
  if (args.templateId === "strong_opinion") {
    return buildStrongOpinion(args);
  }
  if (args.templateId === "centered_title") {
    return buildCenteredTitle(args);
  }
  return buildEditorialTech(args);
}

function buildEditorialTech(args: {
  aspect: ResolvedCoverAspect;
  width: number;
  height: number;
  titlePath: string;
  titleLength: number;
}): { inputCount: number; filter: string } {
  const { aspect, width: w, height: h, titleLength } = args;
  const vertical = aspect === "3:4";
  const fontSize = vertical
    ? titleLength > 13
      ? 76
      : 92
    : titleLength > 15
      ? 82
      : 104;
  const titleFile = escapeFilterPath(args.titlePath);

  if (vertical) {
    const panelY = 830;
    return {
      inputCount: 1,
      filter:
        `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},` +
        `eq=contrast=1.08:saturation=0.84:brightness=-0.025,vignette=PI/5,` +
        `drawbox=x=0:y=${panelY}:w=iw:h=610:color=#090D12@0.91:t=fill,` +
        `drawbox=x=76:y=${panelY + 58}:w=130:h=8:color=#2DD4BF@1:t=fill,` +
        `drawtext=font='Microsoft YaHei':text='AI 产品实测':fontcolor=#5EEAD4:fontsize=28:x=76:y=${panelY + 88},` +
        `drawtext=font='Microsoft YaHei':textfile='${titleFile}':fontcolor=#FFFFFF:fontsize=${fontSize}:line_spacing=20:x=76:y=${panelY + 148}:borderw=1:bordercolor=#090D12:shadowcolor=#000000@0.65:shadowx=4:shadowy=5,` +
        `drawtext=font='Microsoft YaHei':text='KENYE · DIGITAL CREATOR':fontcolor=#94A3B8:fontsize=22:x=76:y=h-76[out]`,
    };
  }

  return {
    inputCount: 1,
    filter:
      `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},` +
      `eq=contrast=1.1:saturation=0.86:brightness=-0.025,vignette=PI/5,` +
      `drawbox=x=0:y=0:w=760:h=ih:color=#080D12@0.78:t=fill,` +
      `drawbox=x=94:y=156:w=150:h=9:color=#2DD4BF@1:t=fill,` +
      `drawtext=font='Microsoft YaHei':text='AI 产品实测':fontcolor=#5EEAD4:fontsize=30:x=94:y=194,` +
      `drawtext=font='Microsoft YaHei':textfile='${titleFile}':fontcolor=#FFFFFF:fontsize=${fontSize}:line_spacing=18:x=94:y=270:borderw=1:bordercolor=#080D12:shadowcolor=#000000@0.65:shadowx=4:shadowy=5,` +
      `drawtext=font='Microsoft YaHei':text='KENYE · DIGITAL CREATOR':fontcolor=#94A3B8:fontsize=23:x=94:y=h-100,` +
      `drawbox=x=760:y=0:w=7:h=ih:color=#2DD4BF@0.85:t=fill[out]`,
  };
}

function buildProductDemo(args: {
  aspect: ResolvedCoverAspect;
  width: number;
  height: number;
  titlePath: string;
  titleLength: number;
}): { inputCount: number; filter: string } {
  const { aspect, width: w, height: h, titleLength } = args;
  const vertical = aspect === "3:4";
  const titleFile = escapeFilterPath(args.titlePath);
  const fontSize = vertical
    ? titleLength > 13
      ? 90
      : 105
    : titleLength > 16
      ? 96
      : 115;

  if (vertical) {
    return {
      inputCount: 2,
      filter:
        `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=24,eq=brightness=-0.23:saturation=0.75[bg];` +
        `[1:v]scale=780:600:force_original_aspect_ratio=increase,crop=780:600,eq=contrast=1.08:saturation=0.9[portrait];` +
        `[bg]drawbox=x=0:y=0:w=iw:h=ih:color=#07110F@0.38:t=fill[base];` +
        `[base][portrait]overlay=x=150:y=128,` +
        `drawbox=x=130:y=108:w=820:h=640:color=#34D399@0.8:t=4,` +
        `drawtext=font='Microsoft YaHei':text='01  VIDEO':fontcolor=#6EE7B7:fontsize=24:x=150:y=78,` +
        `drawbox=x=74:y=806:w=270:h=122:color=#0B1714@0.94:t=fill,` +
        `drawtext=font='Microsoft YaHei':text='视频':fontcolor=#FFFFFF:fontsize=30:x=110:y=840,` +
        `drawbox=x=405:y=806:w=270:h=122:color=#0B1714@0.94:t=fill,` +
        `drawtext=font='Microsoft YaHei':text='音频':fontcolor=#FFFFFF:fontsize=30:x=441:y=840,` +
        `drawbox=x=736:y=806:w=270:h=122:color=#143329@0.96:t=fill,` +
        `drawtext=font='Microsoft YaHei':text='数字人':fontcolor=#A7F3D0:fontsize=30:x=772:y=840,` +
        `${workflowBars(455, 892, 180, "#22D3EE")},` +
        `drawtext=font='Microsoft YaHei':text='→':fontcolor=#34D399:fontsize=44:x=355:y=842,` +
        `drawtext=font='Microsoft YaHei':text='→':fontcolor=#34D399:fontsize=44:x=686:y=842,` +
        `drawtext=font='Microsoft YaHei':textfile='${titleFile}':fontcolor=#FFFFFF:fontsize=${fontSize}:line_spacing=18:x=74:y=1005:borderw=1:bordercolor=#07110F:shadowcolor=#000000@0.7:shadowx=3:shadowy=4,` +
        `drawtext=font='Microsoft YaHei':text='开源方案实测':fontcolor=#6EE7B7:fontsize=25:x=74:y=h-74[out]`,
    };
  }

  return {
    inputCount: 2,
    filter:
      `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=25,eq=brightness=-0.25:saturation=0.72[bg];` +
      `[1:v]scale=590:780:force_original_aspect_ratio=increase,crop=590:780,eq=contrast=1.08:saturation=0.92[portrait];` +
      `[bg]drawbox=x=0:y=0:w=iw:h=ih:color=#07110F@0.4:t=fill[base];` +
      `[base][portrait]overlay=x=72:y=250,` +
      `drawbox=x=52:y=230:w=630:h=820:color=#34D399@0.82:t=4,` +
      `drawtext=font='Microsoft YaHei':text='01  VIDEO':fontcolor=#6EE7B7:fontsize=24:x=72:y=190,` +
      `drawtext=font='Microsoft YaHei':textfile='${titleFile}':fontcolor=#FFFFFF:fontsize=${fontSize}:line_spacing=16:x=750:y=112:borderw=1:bordercolor=#07110F:shadowcolor=#000000@0.7:shadowx=3:shadowy=4,` +
      `drawtext=font='Microsoft YaHei':text='开源方案实测':fontcolor=#6EE7B7:fontsize=26:x=754:y=350,` +
      `drawbox=x=754:y=440:w=700:h=132:color=#0B1714@0.95:t=fill,` +
      `drawtext=font='Microsoft YaHei':text='视频素材':fontcolor=#FFFFFF:fontsize=30:x=800:y=480,` +
      `drawbox=x=754:y=608:w=700:h=132:color=#0B1714@0.95:t=fill,` +
      `drawtext=font='Microsoft YaHei':text='口播音频':fontcolor=#FFFFFF:fontsize=30:x=800:y=648,` +
      `${workflowBars(1010, 654, 320, "#22D3EE")},` +
      `drawbox=x=754:y=776:w=700:h=156:color=#143329@0.97:t=fill,` +
      `drawtext=font='Microsoft YaHei':text='生成会说话的数字人':fontcolor=#A7F3D0:fontsize=34:x=800:y=827,` +
      `drawtext=font='Microsoft YaHei':text='↓':fontcolor=#34D399:fontsize=42:x=1080:y=566,` +
      `drawtext=font='Microsoft YaHei':text='↓':fontcolor=#34D399:fontsize=42:x=1080:y=734[out]`,
  };
}

function buildStrongOpinion(args: {
  aspect: ResolvedCoverAspect;
  width: number;
  height: number;
  titlePath: string;
  titleLength: number;
}): { inputCount: number; filter: string } {
  const { aspect, height: h, titleLength } = args;
  const vertical = aspect === "3:4";
  const titleFile = escapeFilterPath(args.titlePath);
  const fontSize = vertical
    ? titleLength > 13
      ? 102
      : 122
    : titleLength > 15
      ? 112
      : 134;

  if (vertical) {
    return {
      inputCount: 2,
      filter:
        `[0:v]scale=540:${h}:force_original_aspect_ratio=increase,crop=540:${h},eq=saturation=0.55:contrast=1.08[left];` +
        `[1:v]scale=540:${h}:force_original_aspect_ratio=increase,crop=540:${h},eq=saturation=1.05:contrast=1.14[right];` +
        `[left][right]hstack=inputs=2,` +
        `drawbox=x=536:y=0:w=8:h=ih:color=#F97316@1:t=fill,` +
        `drawbox=x=0:y=0:w=iw:h=380:color=#08090C@0.84:t=fill,` +
        `drawtext=font='Microsoft YaHei':text='原始画面':fontcolor=#CBD5E1:fontsize=25:x=72:y=410,` +
        `drawtext=font='Microsoft YaHei':text='嘴型驱动':fontcolor=#FDBA74:fontsize=25:x=650:y=410,` +
        `drawtext=font='Microsoft YaHei':text='数字人原理拆解':fontcolor=#FB923C:fontsize=30:x=72:y=48,` +
        `drawtext=font='Microsoft YaHei':textfile='${titleFile}':fontcolor=#FFFFFF:fontsize=${fontSize}:line_spacing=28:x=72:y=110:borderw=4:bordercolor=#08090C:shadowcolor=#000000@0.85:shadowx=6:shadowy=8,` +
        `drawbox=x=72:y=350:w=240:h=10:color=#F97316@1:t=fill,` +
        `drawbox=x=750:y=720:w=190:h=190:color=#F97316@0.16:t=4,` +
        `drawbox=x=782:y=764:w=126:h=62:color=#22D3EE@0.16:t=3[out]`,
    };
  }

  return {
    inputCount: 2,
    filter:
      `[0:v]scale=800:${h}:force_original_aspect_ratio=increase,crop=800:${h},eq=saturation=0.55:contrast=1.08[left];` +
      `[1:v]scale=800:${h}:force_original_aspect_ratio=increase,crop=800:${h},eq=saturation=1.05:contrast=1.14[right];` +
      `[left][right]hstack=inputs=2,` +
      `drawbox=x=796:y=0:w=8:h=ih:color=#F97316@1:t=fill,` +
      `drawbox=x=0:y=0:w=iw:h=430:color=#08090C@0.82:t=fill,` +
      `drawtext=font='Microsoft YaHei':text='数字人原理拆解':fontcolor=#FB923C:fontsize=32:x=86:y=54,` +
      `drawtext=font='Microsoft YaHei':textfile='${titleFile}':fontcolor=#FFFFFF:fontsize=${fontSize}:line_spacing=24:x=86:y=118:borderw=4:bordercolor=#08090C:shadowcolor=#000000@0.85:shadowx=6:shadowy=8,` +
      `drawbox=x=86:y=388:w=270:h=11:color=#F97316@1:t=fill,` +
      `drawtext=font='Microsoft YaHei':text='原始画面':fontcolor=#CBD5E1:fontsize=27:x=86:y=468,` +
      `drawtext=font='Microsoft YaHei':text='嘴型驱动':fontcolor=#FDBA74:fontsize=27:x=890:y=468,` +
      `drawbox=x=1120:y=690:w=240:h=240:color=#F97316@0.16:t=4,` +
      `drawbox=x=1160:y=748:w=160:h=74:color=#22D3EE@0.16:t=3[out]`,
  };
}

function buildCenteredTitle(args: {
  aspect: ResolvedCoverAspect;
  width: number;
  height: number;
  titlePath: string;
  titleLength: number;
}): { inputCount: number; filter: string } {
  const { aspect, width: w, height: h, titleLength } = args;
  const vertical = aspect === "3:4";
  const titleFile = escapeFilterPath(args.titlePath);
  const fontSize = vertical
    ? titleLength > 6
      ? 110
      : 135
    : titleLength > 10
      ? 130
      : 160;
  const lineSpacing = vertical ? 30 : 36;
  const lineWidth = vertical ? 90 : 200;
  const lineY = vertical ? h - 280 : h - 200;

  return {
    inputCount: 1,
    filter:
      `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},` +
      `gblur=sigma=18,eq=brightness=-0.42:saturation=0.55,` +
      `drawbox=x=0:y=0:w=iw:h=ih:color=#05080C@0.72:t=fill,` +
      `drawbox=x=${(w - lineWidth) / 2}:y=${lineY}:w=${lineWidth}:h=4:color=#2DD4BF@0.85:t=fill,` +
      `drawtext=font='Microsoft YaHei':textfile='${titleFile}':fontcolor=#FFFFFF:fontsize=${fontSize}:line_spacing=${lineSpacing}:x=(w-text_w)/2:y=(h-text_h)/2:borderw=5:bordercolor=#05080C:shadowcolor=#000000@0.9:shadowx=8:shadowy=10,` +
      `drawbox=x=${(w - lineWidth) / 2}:y=${lineY + 30}:w=${lineWidth}:h=2:color=#2DD4BF@0.45:t=fill[out]`,
  };
}

function workflowBars(
  x: number,
  y: number,
  width: number,
  color: string
): string {
  const bars = [0.34, 0.68, 0.92, 0.5, 0.78, 0.42, 0.88, 0.58];
  const gap = Math.round(width / bars.length);
  return bars
    .map((ratio, index) => {
      const barHeight = Math.round(42 * ratio);
      return `drawbox=x=${x + index * gap}:y=${y - barHeight / 2}:w=${Math.max(7, gap - 9)}:h=${barHeight}:color=${color}@0.92:t=fill`;
    })
    .join(",");
}

function wrapTitle(input: string, maxChars: number): string {
  const text = input.replace(/\s+/g, "").trim();
  if (text.length <= maxChars) return text;
  const punctuation = /[，。！？：；、,.!?:;]/;
  let split = Math.min(maxChars, Math.ceil(text.length / 2));
  for (let offset = 0; offset <= 3; offset++) {
    const left = split - offset;
    const right = split + offset;
    if (left > 2 && punctuation.test(text[left - 1] ?? "")) {
      split = left;
      break;
    }
    if (right < text.length - 2 && punctuation.test(text[right - 1] ?? "")) {
      split = right;
      break;
    }
  }
  return `${text.slice(0, split)}\n${text.slice(split)}`;
}

async function resolveAspect(
  videoPath: string | undefined,
  requested: CoverAspect
): Promise<ResolvedCoverAspect> {
  if (requested !== "auto") return requested;
  if (!videoPath) return "4:3";
  const dimensions = await probeVideoDimensions(videoPath).catch(() => null);
  if (!dimensions) return "4:3";
  return dimensions.width >= dimensions.height ? "4:3" : "3:4";
}

function probeVideoDimensions(
  videoPath: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height",
      "-of",
      "json",
      videoPath,
    ]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `ffprobe exit ${code}`));
        return;
      }
      const parsed = JSON.parse(stdout) as {
        streams?: Array<{ width?: number; height?: number }>;
      };
      const stream = parsed.streams?.[0];
      if (!stream?.width || !stream.height) {
        reject(new Error("无法读取视频尺寸"));
        return;
      }
      resolve({ width: stream.width, height: stream.height });
    });
  });
}

function escapeFilterPath(value: string): string {
  return value
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'");
}

function whichFfmpeg(): Promise<string> {
  return new Promise((resolve) => {
    const command = process.platform === "win32" ? "where" : "which";
    const child = spawn(command, ["ffmpeg"]);
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += chunk.toString()));
    child.on("close", () => {
      const first = stdout
        .split(/\r?\n/)
        .find((line) => line.includes("ffmpeg"));
      resolve(first || "ffmpeg");
    });
  });
}

function runFfmpeg(ffmpeg: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exit ${code}:\n${stderr.slice(-1200)}`));
    });
  });
}
