import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { getBlob, putBlob, type BlobEntry } from "@/lib/blobStore";

const PRIVATE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);

export type TempFile = {
  path: string;
  cleanup: () => Promise<void>;
};

export function publicPathFromUrl(publicUrl: string): string {
  if (!publicUrl.startsWith("/") || publicUrl.startsWith("//")) {
    throw new Error("只允许使用站内 public 文件路径");
  }
  const publicRoot = path.join(process.cwd(), "public");
  const decoded = decodeURIComponent(publicUrl.split(/[?#]/, 1)[0]);
  const relative = decoded.replace(/^\/+/, "");
  const resolved = path.resolve(publicRoot, relative);
  const rootWithSep = publicRoot.endsWith(path.sep)
    ? publicRoot
    : `${publicRoot}${path.sep}`;
  if (resolved !== publicRoot && !resolved.startsWith(rootWithSep)) {
    throw new Error("文件路径越界");
  }
  return resolved;
}

export async function copyFileToPublic(
  sourcePath: string,
  folder: string,
  extension = ".mp4"
): Promise<string> {
  // ⚠️ 已废弃：内容会落到 public/ 目录下被外网直接访问。
  // 推荐使用 stageFileIntoBlobStore()，产物仅在内存中保留 30 分钟。
  const stat = await fs.stat(sourcePath);
  if (!stat.isFile()) throw new Error("源文件不存在");
  const safeExt = extension.startsWith(".") ? extension : `.${extension}`;
  const dir = path.join(process.cwd(), "public", folder);
  await fs.mkdir(dir, { recursive: true });
  const filename = `${folder}-${Date.now()}-${crypto.randomUUID()}${safeExt}`;
  await fs.copyFile(sourcePath, path.join(dir, filename));
  return `/${folder}/${filename}`;
}

/**
 * 把磁盘文件读入内存 BlobStore，返回前端可拉的临时 URL。
 * 文件不会落盘到 public/；进程重启或 TTL 到期后 404。
 */
export async function stageFileIntoBlobStore(
  sourcePath: string,
  folder: BlobEntry["folder"],
  mime: string,
  meta?: Record<string, unknown>
): Promise<{ url: string; entry: BlobEntry }> {
  const buf = await fs.readFile(sourcePath);
  const entry = putBlob({
    folder,
    mime,
    bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
    meta,
  });
  return { url: `/api/stream/${folder}/${entry.id}`, entry };
}

/**
 * 直接把字节入 BlobStore（用于已经在内存里的 mp4/jpg 数据）。
 */
export function stageBytesIntoBlobStore(
  bytes: Uint8Array,
  folder: BlobEntry["folder"],
  mime: string,
  meta?: Record<string, unknown>
): { url: string; entry: BlobEntry } {
  const entry = putBlob({ folder, mime, bytes, meta });
  return { url: `/api/stream/${folder}/${entry.id}`, entry };
}

export async function stageRemoteUrlIntoBlobStore(
  input: string,
  options: {
    folder: BlobEntry["folder"];
    maxBytes: number;
    fallbackMime: string;
    timeoutMs?: number;
    headers?: HeadersInit;
    meta?: Record<string, unknown>;
  }
): Promise<{ url: string; entry: BlobEntry }> {
  const url = parseSafeRemoteUrl(input);
  await assertSafeRemoteHost(url);

  const ctrl = new AbortController();
  const timer = setTimeout(
    () => ctrl.abort(),
    options.timeoutMs ?? 60_000
  );
  try {
    const res = await fetch(url, {
      cache: "no-store",
      redirect: "follow",
      signal: ctrl.signal,
      headers: options.headers,
    });

    if (!res.ok) throw new Error(`下载失败 ${res.status}`);
    const length = Number(res.headers.get("content-length") || 0);
    if (length > options.maxBytes) {
      throw new Error(`远程文件超过 ${formatMb(options.maxBytes)}MB`);
    }

    const chunks: Buffer[] = [];
    let total = 0;
    const reader = res.body?.getReader();
    if (!reader) throw new Error("远程响应不可读");
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > options.maxBytes) {
        throw new Error(`远程文件超过 ${formatMb(options.maxBytes)}MB`);
      }
      chunks.push(Buffer.from(value));
    }

    const mime = res.headers.get("content-type") || options.fallbackMime;
    return stageBytesIntoBlobStore(
      new Uint8Array(Buffer.concat(chunks)),
      options.folder,
      mime,
      options.meta
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function ensureLocalPublicOrRemoteFile(
  input: string,
  options: {
    tempPrefix: string;
    defaultName: string;
    maxBytes: number;
    allowedExtensions?: string[];
    timeoutMs?: number;
  }
): Promise<TempFile> {
  const blobMatch = input.match(/^\/api\/stream\/(imports|avatars|covers)\/([^/?#]+)/);
  if (blobMatch) {
    const entry = getBlob(blobMatch[1], blobMatch[2]);
    if (!entry) throw new Error("临时文件已过期，请重新生成");
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), options.tempPrefix));
    const ext = mimeToExtension(entry.mime, options.defaultName);
    const out = path.join(tmp, `${entry.folder}-${entry.id}${ext}`);
    await fs.writeFile(out, Buffer.from(entry.bytes));
    return {
      path: out,
      cleanup: async () => {
        await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
      },
    };
  }

  if (input.startsWith("/") && !input.startsWith("//")) {
    const localPath = publicPathFromUrl(input);
    await fs.access(localPath);
    return { path: localPath, cleanup: async () => {} };
  }

  if (/^[a-zA-Z]:[\\/]/.test(input) || input.startsWith("\\\\")) {
    throw new Error("不允许从请求参数读取服务器绝对路径");
  }

  const url = parseSafeRemoteUrl(input);
  await assertSafeRemoteHost(url);

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), options.tempPrefix));
  const name = safeBasename(url.pathname, options.defaultName);
  const out = path.join(tmp, name);
  const cleanup = async () => {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  };

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(
      () => ctrl.abort(),
      options.timeoutMs ?? 30_000
    );
    const res = await fetch(url, {
      cache: "no-store",
      redirect: "follow",
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) throw new Error(`下载失败 ${res.status}`);
    const length = Number(res.headers.get("content-length") || 0);
    if (length > options.maxBytes) {
      throw new Error(`远程文件超过 ${formatMb(options.maxBytes)}MB`);
    }

    const chunks: Buffer[] = [];
    let total = 0;
    const reader = res.body?.getReader();
    if (!reader) throw new Error("远程响应不可读");
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > options.maxBytes) {
        throw new Error(`远程文件超过 ${formatMb(options.maxBytes)}MB`);
      }
      chunks.push(Buffer.from(value));
    }
    if (options.allowedExtensions?.length) {
      const ext = path.extname(out).toLowerCase();
      if (!options.allowedExtensions.includes(ext)) {
        throw new Error("远程文件扩展名不在允许列表内");
      }
    }
    await fs.writeFile(out, Buffer.concat(chunks));
    return { path: out, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

function parseSafeRemoteUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("URL 格式无效");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("只允许下载 http/https 文件");
  }
  return url;
}

async function assertSafeRemoteHost(url: URL) {
  const host = url.hostname.toLowerCase();
  if (PRIVATE_HOSTS.has(host) || isPrivateIp(host)) {
    throw new Error("不允许访问本机或内网地址");
  }
  const records = await dns.lookup(host, { all: true }).catch(() => []);
  if (records.some((record) => isPrivateIp(record.address))) {
    throw new Error("不允许访问解析到内网的地址");
  }
}

function isPrivateIp(value: string): boolean {
  const ipType = net.isIP(value);
  if (ipType === 4) {
    const parts = value.split(".").map(Number);
    return (
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 169 && parts[1] === 254) ||
      parts[0] === 0
    );
  }
  if (ipType === 6) {
    return (
      value === "::1" ||
      value.startsWith("fc") ||
      value.startsWith("fd") ||
      value.startsWith("fe80:")
    );
  }
  return false;
}

function safeBasename(urlPath: string, fallback: string): string {
  const base = path.basename(decodeURIComponent(urlPath || ""));
  return base && base !== "." && base !== "/" ? base : fallback;
}

function mimeToExtension(mime: string, fallbackName: string): string {
  const fallback = path.extname(fallbackName) || ".bin";
  if (mime.includes("video/mp4")) return ".mp4";
  if (mime.includes("image/jpeg")) return ".jpg";
  if (mime.includes("image/png")) return ".png";
  if (mime.includes("image/webp")) return ".webp";
  return fallback;
}

function formatMb(bytes: number): number {
  return Math.floor(bytes / 1024 / 1024);
}
