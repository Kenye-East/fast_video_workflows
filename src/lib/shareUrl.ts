/**
 * 抖音分享文本 / 链接归一化
 *
 * 抖音 App 复制的「分享文本」通常是这样：
 *   "4.61 HVL:/ n@d.Ag 05/23 :1pm 我心既知足，我身自安止。# 一般人不告诉他 # 烦恼 ...
 *    https://v.douyin.com/3Q3QOFyn5Ag/ 复制此链接，打开Dou音搜索，直接观看视频！"
 *
 * 整段里：
 *   - 含 emoji、日期、话题标签、文案、引导语
 *   - 真正有效信息只有一个 `v.douyin.com/xxx/` 短链
 *
 * 本工具负责从这种混合文本中**抽取第一个有效抖音链接**并归一化。
 * 同时支持 `www.iesdouyin.com / www.douyin.com / m.douyin.com` 站内长链。
 */

export type ExtractResult = {
  /** 归一化后的链接（必带 scheme） */
  url: string;
  /** 抽取方式：纯 URL / 短链 / 长链 / 自动 */
  kind: "short" | "long" | "raw" | "auto";
};

/** 抖音体系域名白名单 */
const ALLOWED_HOST_RE =
  /(?:^|[^a-z0-9.])(v\.douyin\.com|www\.iesdouyin\.com|www\.douyin\.com|m\.douyin\.com|iesdouyin\.com|douyin\.com)(?::\d+)?(?=\/|$|\?|#|"|'|<|\s)/i;

/**
 * 顺序匹配：
 *  1) 带 scheme 的 https://v.douyin.com/xxx  /  https://www.iesdouyin.com/share/video/...
 *  2) 裸链 v.douyin.com/xxx（少见于 UI 复制）
 *  3) iesdouyin / douyin.com 长链 item_ids
 *
 * 返回最长、最靠前的那个（避免在 iesdouyin 后面出现 v.douyin.com 短链时拿错）
 */
function findCandidates(text: string): Array<{ start: number; end: number; url: string; kind: ExtractResult["kind"] }> {
  const out: Array<{ start: number; end: number; url: string; kind: ExtractResult["kind"] }> = [];

  // 1) https://<抖音域名>/<path>
  //    path 段：字母数字 _ - = /（一直到空白、引号、中文标点）
  const withScheme = /https?:\/\/(?:v\.douyin\.com|www\.iesdouyin\.com|www\.douyin\.com|m\.douyin\.com|iesdouyin\.com|douyin\.com)(?::\d+)?\/[A-Za-z0-9_\-./=?&#%@:+]+/gi;
  let m: RegExpExecArray | null;
  while ((m = withScheme.exec(text)) !== null) {
    const raw = m[0];
    // 去掉尾部分隔符（中文逗号、句号、感叹号、空格、引号、括号）
    const cleaned = raw.replace(/[，。！？、,.\!?;:"'\)\]\}】」』\s]+$/g, "");
    const isShort = /v\.douyin\.com\/[^/]+\/?$/.test(cleaned);
    out.push({
      start: m.index,
      end: m.index + cleaned.length,
      url: cleaned,
      kind: isShort ? "short" : "long",
    });
  }

  // 2) 裸链 v.douyin.com/xxx（无 scheme，紧贴空白 / 文本）
  const bareShort = /(?:^|[^a-z0-9.])(v\.douyin\.com\/[A-Za-z0-9_\-]+)\/?(?=$|[\s，。！？、,.\!?;:"'\)\]\}】」』])/gi;
  while ((m = bareShort.exec(text)) !== null) {
    const idx = m.index + (m[0].startsWith("v.") ? 0 : m[0].indexOf("v."));
    const url = "https://" + m[1] + "/";
    // 去重（避免和 withScheme 重叠）
    if (out.some((c) => Math.abs(c.start - idx) < 4)) continue;
    out.push({ start: idx, end: idx + url.length, url, kind: "short" });
  }

  return out;
}

/**
 * 从混合文本中提取一个有效抖音链接。
 * - 命中：返回 { url, kind }
 * - 没命中：返回 null
 */
export function extractDouyinUrl(input: string): ExtractResult | null {
  if (!input) return null;
  const text = String(input).trim();
  if (!text) return null;

  // 快路径：整段本身就是 URL
  if (/^https?:\/\//i.test(text)) {
    const m = text.match(/^https?:\/\/[^\s]+$/i);
    if (m) {
      const hostOk = ALLOWED_HOST_RE.test(text);
      if (hostOk) {
        const isShort = /v\.douyin\.com\/[^/]+\/?$/i.test(text);
        return { url: text, kind: isShort ? "short" : "long" };
      }
    }
  }

  const cands = findCandidates(text);
  if (cands.length === 0) return null;

  // 优先级：短链 > 长链；同优先级取最早出现
  cands.sort((a, b) => {
    if (a.kind !== b.kind) {
      // short 排前
      if (a.kind === "short") return -1;
      if (b.kind === "short") return 1;
    }
    return a.start - b.start;
  });

  return { url: cands[0].url, kind: cands[0].kind };
}

/** 简易 URL 校验：仅看是否在抖音域内。 */
export function isLikelyDouyinUrl(input: string): boolean {
  if (!input) return false;
  return ALLOWED_HOST_RE.test(input);
}
