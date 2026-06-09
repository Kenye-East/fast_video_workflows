import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 列出 public/bgm 下所有 mp3
 * - 排除子目录
 * - 名字去扩展名
 */
export async function GET() {
  try {
    const dir = path.join(process.cwd(), "public", "bgm");
    let files: string[] = [];
    try {
      files = await fs.readdir(dir);
    } catch {
      return NextResponse.json({ ok: true, list: [] });
    }
    const mp3s = files
      .filter((f) => f.toLowerCase().endsWith(".mp3"))
      .sort();
    const list = mp3s.map((name) => ({
      name: name.replace(/\.mp3$/i, ""),
      url: `/bgm/${encodeURIComponent(name)}`,
    }));
    return NextResponse.json({ ok: true, list });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "读取失败" },
      { status: 500 }
    );
  }
}
