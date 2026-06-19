/**
 * Duix 容器与 Next.js 之间的共享文件目录
 *
 * 设计前提：
 * - 用户机器（Windows 宿主机）上的 `D:/Duix.Avatar_data/` 同时被：
 *   1) Duix 容器以 `/app/data` 挂载（容器内视角）
 *   2) Next.js 进程直接读写（宿主机视角，路径是 `D:/Duix.Avatar_data/`）
 * - 我们写到共享盘的文件，要以容器内的路径形式传给 Duix API
 *
 * 路径映射规则：
 *   主机路径  D:/Duix.Avatar_data/shared/abc.wav
 *   容器路径  /app/data/shared/abc.wav
 *   转换公式  container = CONTAINER_PREFIX + rel(host, SHARED_DIR).replace(\, /)
 */

import path from "node:path";
import fs from "node:fs/promises";

const HOST_SHARED_DIR =
  process.env.DUIX_SHARED_DIR || "D:/Duix.Avatar_data/shared";

const CONTAINER_PREFIX =
  process.env.DUIX_CONTAINER_DATA_PREFIX || "/app/data";

/** 确保共享目录存在（Next.js 进程视角） */
export async function ensureSharedDir(): Promise<void> {
  await fs.mkdir(HOST_SHARED_DIR, { recursive: true });
}

/** 主机路径 -> 容器路径，供 Duix API 使用 */
export function hostPathToContainerPath(hostPath: string): string {
  const rel = path.relative(HOST_SHARED_DIR, hostPath).replace(/\\/g, "/");
  // 防止相对路径越界（rel 会以 ../ 开头）
  if (rel.startsWith("..")) {
    throw new Error(
      `路径 ${hostPath} 不在共享目录 ${HOST_SHARED_DIR} 内，无法映射到容器路径`
    );
  }
  return `${CONTAINER_PREFIX}/${rel}`.replace(/\/+/g, "/");
}

/** 容器路径 -> 主机路径，用于读取 Duix 生成的本地结果文件 */
export function containerPathToHostPath(containerPath: string): string {
  const normalizedPrefix = CONTAINER_PREFIX.replace(/\\/g, "/").replace(/\/$/, "");
  const normalizedInput = containerPath.replace(/\\/g, "/");
  if (
    normalizedInput !== normalizedPrefix &&
    !normalizedInput.startsWith(`${normalizedPrefix}/`)
  ) {
    throw new Error(
      `路径 ${containerPath} 不在容器共享前缀 ${CONTAINER_PREFIX} 内，无法映射到主机路径`
    );
  }
  const rel = normalizedInput.slice(normalizedPrefix.length).replace(/^\/+/, "");
  const resolved = path.resolve(HOST_SHARED_DIR, rel);
  const root = path.resolve(HOST_SHARED_DIR);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (resolved !== root && !resolved.startsWith(rootWithSep)) {
    throw new Error("容器结果路径越界");
  }
  return resolved;
}

/**
 * 写入字节到共享目录，返回主机路径与容器路径
 * - 容器路径供 Duix API 使用
 * - 主机路径供 ffmpeg 等 Next.js 侧工具读取
 */
export async function writeToShared(
  buf: Buffer | Uint8Array,
  filename: string
): Promise<{ hostPath: string; containerPath: string; size: number }> {
  await ensureSharedDir();
  // 防越界：filename 不允许包含 .. 或绝对路径前缀
  const safe = filename.replace(/[\\/]/g, "_");
  const hostPath = path.join(HOST_SHARED_DIR, safe);
  await fs.writeFile(hostPath, buf);
  return {
    hostPath,
    containerPath: hostPathToContainerPath(hostPath),
    size: buf.byteLength,
  };
}

/** 把任意主机上的文件复制到共享目录（不读入内存） */
export async function stageFile(
  srcPath: string,
  filename: string
): Promise<{ hostPath: string; containerPath: string; size: number }> {
  await ensureSharedDir();
  const safe = filename.replace(/[\\/]/g, "_");
  const hostPath = path.join(HOST_SHARED_DIR, safe);
  await fs.copyFile(srcPath, hostPath);
  const stat = await fs.stat(hostPath);
  return {
    hostPath,
    containerPath: hostPathToContainerPath(hostPath),
    size: stat.size,
  };
}

export const DUIX_SHARED_CONFIG = {
  HOST_SHARED_DIR,
  CONTAINER_PREFIX,
} as const;
