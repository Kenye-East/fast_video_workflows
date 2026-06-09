/**
 * 服务端文件清理
 * - 维护 Python 端 douyin_videos/（解析时下载的原始文件）
 * - 业务产物（视频 / 封面 / 数字人成片）已切换为内存 BlobStore，
 *   不再写入 public/，因此这里不再扫 public/imports/avatars/covers/
 * - 按 mtime 倒序保留最近 N 个，其余删除
 * - 跳过根目录外的"路径越界"（参见 serverFiles）
 */

import fs from "node:fs/promises";
import path from "node:path";

/** Python 端原始下载目录（在项目根的相对路径） */
const PYTHON_DIR = "douyin_videos";

export type CleanupOptions = {
  /** 每个目录保留的文件数（mtime 倒序） */
  keep?: number;
};

export type CleanupReport = {
  ok: boolean;
  keep: number;
  perDir: Array<{
    dir: string;
    kept: number;
    removed: number;
    removedNames: string[];
  }>;
  error?: string;
};

async function cleanupOneDir(
  absDir: string,
  publicRelDir: string | null,
  keep: number
): Promise<CleanupReport["perDir"][number]> {
  const cwd = process.cwd();
  const norm = path.resolve(absDir);
  const allowPy = path.resolve(cwd, PYTHON_DIR);
  const insidePy = norm === allowPy || norm.startsWith(allowPy + path.sep);
  if (!insidePy) {
    throw new Error(`拒绝清理越界目录：${absDir}`);
  }

  let entries: string[];
  try {
    entries = await fs.readdir(norm);
  } catch {
    return { dir: publicRelDir ?? absDir, kept: 0, removed: 0, removedNames: [] };
  }
  if (entries.length === 0) {
    return { dir: publicRelDir ?? absDir, kept: 0, removed: 0, removedNames: [] };
  }

  const statTasks = await Promise.all(
    entries.map(async (name) => {
      const fp = path.join(norm, name);
      try {
        const st = await fs.stat(fp);
        return { name, fp, mtimeMs: st.mtimeMs, isFile: st.isFile() };
      } catch {
        return null;
      }
    })
  );
  const files = statTasks
    .filter((x): x is NonNullable<typeof x> => !!x && x.isFile)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const toKeep = files.slice(0, keep);
  const toRemove = files.slice(keep);
  const removedNames: string[] = [];
  for (const f of toRemove) {
    try {
      await fs.unlink(f.fp);
      removedNames.push(f.name);
    } catch {
      // 单文件失败不阻断
    }
  }
  return {
    dir: publicRelDir ?? absDir,
    kept: toKeep.length,
    removed: removedNames.length,
    removedNames,
  };
}

export async function cleanupServerFiles(
  opts: CleanupOptions = {}
): Promise<CleanupReport> {
  const keep = Math.max(1, opts.keep ?? 20);
  try {
    const abs = path.join(process.cwd(), PYTHON_DIR);
    const reports: CleanupReport["perDir"] = [
      await cleanupOneDir(abs, PYTHON_DIR, keep),
    ];
    return { ok: true, keep, perDir: reports };
  } catch (e) {
    return {
      ok: false,
      keep,
      perDir: [],
      error: e instanceof Error ? e.message : "清理失败",
    };
  }
}
