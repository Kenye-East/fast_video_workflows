/**
 * 内存 BlobStore —— 服务端临时文件存储
 *
 * 目的：解析 / 数字人合成 / 封面生成 等产物不落盘，
 *       只在内存里活到 TTL 到期。
 *       服务端进程重启即丢；客户端刷新也会因 id 失效而拿不到。
 *
 * 容量保护：
 *  - 每条记录有 TTL（默认 30 分钟）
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
  /** 毫秒时间戳 */
  expiresAt: number;
  /** LRU 计数器 */
  lastAccessAt: number;
  /** 关联元数据（可选） */
  meta?: Record<string, unknown>;
};

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_MAX_TOTAL_BYTES = 500 * 1024 * 1024;
const DEFAULT_MAX_ITEM_BYTES = 50 * 1024 * 1024;

declare global {
  // 防止 Next.js dev 模式热更新时多份实例
  var __videoAgentBlobStore: Map<string, BlobEntry> | undefined;
  var __videoAgentBlobSweeper: NodeJS.Timeout | undefined;
}

function store(): Map<string, BlobEntry> {
  if (!globalThis.__videoAgentBlobStore) {
    globalThis.__videoAgentBlobStore = new Map();
  }
  return globalThis.__videoAgentBlobStore;
}

function ensureSweeper() {
  if (globalThis.__videoAgentBlobSweeper) return;
  // 每 5 分钟扫一次过期
  const t = setInterval(
    () => {
      const m = store();
      const now = Date.now();
      for (const [id, e] of m) {
        if (e.expiresAt <= now) m.delete(id);
      }
    },
    5 * 60 * 1000
  );
  // unref：别阻塞进程退出
  t.unref?.();
  globalThis.__videoAgentBlobSweeper = t;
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
  ttlMs?: number;
};

export function putBlob(opts: PutOptions): BlobEntry {
  ensureSweeper();
  const m = store();
  if (opts.bytes.byteLength > DEFAULT_MAX_ITEM_BYTES) {
    throw new Error(
      `单条数据超过 ${DEFAULT_MAX_ITEM_BYTES} 字节上限，拒绝写入`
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
    expiresAt: now + (opts.ttlMs ?? DEFAULT_TTL_MS),
    lastAccessAt: now,
    meta: opts.meta,
  };
  m.set(e.id, e);
  return e;
}

export function getBlob(folder: string, id: string): BlobEntry | null {
  ensureSweeper();
  const m = store();
  const e = m.get(id);
  if (!e) return null;
  if (e.folder !== folder) return null;
  const now = Date.now();
  if (e.expiresAt <= now) {
    m.delete(id);
    return null;
  }
  e.lastAccessAt = now;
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
