export function Footer() {
  return (
    <footer className="mt-auto border-t border-white/5">
      <div className="mx-auto max-w-7xl px-4 md:px-8 py-4 flex flex-wrap items-center gap-2 md:gap-4 text-[11px] text-ink-400">
        <span>视频解析 · 文案改写 · 配音 · 成片生成</span>
        <span className="hidden md:inline text-ink-500">·</span>
        <span>请求繁忙时会自动重试，请保持页面打开</span>
        <span className="ml-auto text-ink-500">2026 · 仅作研究与学习用途</span>
      </div>
    </footer>
  );
}
