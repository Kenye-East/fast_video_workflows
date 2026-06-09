import { Sparkles } from "lucide-react";

export function Header() {
  return (
    <header className="sticky top-0 z-30 glass-strong border-b border-white/5">
      <div className="mx-auto max-w-[1600px] px-4 md:px-8 h-14 flex items-center gap-3">
        <a
          href="https://kenyeeast.com"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 hover:opacity-90 transition"
        >
          <div className="size-8 rounded-xl gradient-iris grid place-items-center shadow-[0_0_24px_-4px_rgba(139,92,246,0.5)]">
            <Sparkles className="size-4 text-white" />
          </div>
          <div className="flex flex-col leading-none">
            <span className="text-sm md:text-base font-semibold tracking-tight">
              视频仿写工作台
            </span>
            <span className="text-[10px] md:text-[11px] text-ink-300 mt-0.5">
              抖音爆款 → 你的口播成片
            </span>
          </div>
        </a>
        <div className="ml-auto flex items-center gap-2">
          <a
            href="https://kenyeeast.com"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Kenyeeast"
            className="size-9 grid place-items-center rounded-lg hover:bg-white/5 text-ink-200 transition"
            title="访问 kenyeeast.com"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="size-4"
            >
              <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.55v-2.13c-3.2.7-3.88-1.36-3.88-1.36-.52-1.32-1.28-1.67-1.28-1.67-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.74.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.7 0-1.26.45-2.29 1.18-3.1-.12-.29-.51-1.46.11-3.05 0 0 .96-.31 3.15 1.18.92-.26 1.9-.39 2.88-.39s1.96.13 2.88.39c2.19-1.49 3.15-1.18 3.15-1.18.62 1.59.23 2.76.11 3.05.73.81 1.18 1.84 1.18 3.1 0 4.43-2.7 5.41-5.27 5.69.41.36.78 1.05.78 2.12v3.14c0 .3.21.66.79.55C20.21 21.38 23.5 17.08 23.5 12 23.5 5.65 18.35.5 12 .5z" />
            </svg>
          </a>
        </div>
      </div>
    </header>
  );
}

