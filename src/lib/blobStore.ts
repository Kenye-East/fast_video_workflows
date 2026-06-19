/**
 * 内存 BlobStore —— 服务端临时文件存储
 *
 * 目的：解析 / 数字人合成 / 封面生成 等产物不落盘，
 *       常驻内存直到进程重启或被 LRU 淘汰。
 *       服务端进程重启即丢；客户端刷新也会因 id 失效而拿不到。
 *
 * 容量保护：
 *  - 总体字节上限（默认 500 MB），超出按 LRU 淘汰
 *  - 单条上限（默认 50 MB），超出拒绝写入
 */

export type BlobEntry = {
  id: string;
  folder: "imports" | "avatars" | "covers";
  mime: string;
  bytes: ArrayBuffer;
  size: number;
  /** 毫秒时间戳 */
  createdAt: number;
  /** LRU 计数器 */
  lastAccessAt: number;
  /** 关联元数据（可选） */
  meta?: Record<string, unknown>;
};

const DEFAULT_MAX_TOTAL_BYTES = 500 * 1024 * 1024;
const DEFAULT_MAX_ITEM_BYTES = 50 * 1024 * 1024;

/**
 * 特殊文件夹的单条上限（覆盖 DEFAULT_MAX_ITEM_BYTES）
 * - avatars：数字人成片带字幕+BGM 重编码后通常 30-200MB，需要更高上限
 * - imports：用户原始视频（抖音/视频号等），可能 100-300MB
 */
const FOLDER_MAX_ITEM_BYTES: Record<string, number> = {
  avatars: 500 * 1024 * 1024,
  imports: 500 * 1024 * 1024,
};

declare global {
  // 防止 Next.js dev 模式热更新时多份实例
  var __videoAgentBlobStore: Map<string, BlobEntry> | undefined;
}

function store(): Map<string, BlobEntry> {
  if (!globalThis.__videoAgentBlobStore) {
    globalThis.__videoAgentBlobStore = new Map();
  }
  return globalThis.__videoAgentBlobStore;
}

function genId(): string {
  // 16 字节随机 → 22 字符 base64url
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function toArrayBuffer(src: Uint8Array): ArrayBuffer {
  // 拷成独立的 ArrayBuffer（避免 SharedArrayBuffer / 视图共享带来的类型问题）
  const out = new ArrayBuffer(src.byteLength);
  new Uint8Array(out).set(src);
  return out;
}

function totalBytes(m: Map<string, BlobEntry>): number {
  let n = 0;
  for (const e of m.values()) n += e.size;
  return n;
}

function evictLru(m: Map<string, BlobEntry>, need: number) {
  const sorted = [...m.entries()].sort(
    (a, b) => a[1].lastAccessAt - b[1].lastAccessAt
  );
  for (const [, e] of sorted) {
    void e;
    if (totalBytes(m) + need <= DEFAULT_MAX_TOTAL_BYTES) break;
    m.delete(e.id);
  }
}

export type PutOptions = {
  folder: BlobEntry["folder"];
  mime: string;
  bytes: Uint8Array;
  meta?: Record<string, unknown>;
};

export function putBlob(opts: PutOptions): BlobEntry {
  const m = store();
  const itemCap = FOLDER_MAX_ITEM_BYTES[opts.folder] ?? DEFAULT_MAX_ITEM_BYTES;
  if (opts.bytes.byteLength > itemCap) {
    throw new Error(
      `单条数据超过 ${itemCap} 字节上限（${opts.folder} 文件夹），拒绝写入`
    );
  }
  evictLru(m, opts.bytes.byteLength);
  if (totalBytes(m) + opts.bytes.byteLength > DEFAULT_MAX_TOTAL_BYTES) {
    throw new Error("内存 BlobStore 容量不足，无法写入");
  }
  const now = Date.now();
  const e: BlobEntry = {
    id: genId(),
    folder: opts.folder,
    mime: opts.mime,
    bytes: toArrayBuffer(opts.bytes),
    size: opts.bytes.byteLength,
    createdAt: now,
    lastAccessAt: now,
    meta: opts.meta,
  };
  m.set(e.id, e);
  return e;
}

export function getBlob(folder: string, id: string): BlobEntry | null {
  const m = store();
  const e = m.get(id);
  if (!e) return null;
  if (e.folder !== folder) return null;
  e.lastAccessAt = Date.now();
  return e;
}

export function stats() {
  const m = store();
  const perFolder: Record<string, { count: number; bytes: number }> = {
    imports: { count: 0, bytes: 0 },
    avatars: { count: 0, bytes: 0 },
    covers: { count: 0, bytes: 0 },
  };
  for (const e of m.values()) {
    perFolder[e.folder].count += 1;
    perFolder[e.folder].bytes += e.size;
  }
  return {
    count: m.size,
    totalBytes: totalBytes(m),
    maxTotalBytes: DEFAULT_MAX_TOTAL_BYTES,
    perFolder,
  };
}
