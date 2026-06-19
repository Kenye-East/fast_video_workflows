import re
import os
import sys
import json
import time
import argparse
from urllib.parse import unquote
from playwright.sync_api import sync_playwright
import requests

SAVE_DIR = "douyin_videos"


def ensure_save_dir():
    os.makedirs(SAVE_DIR, exist_ok=True)


def extract_video_id(url):
    """从抖音链接中提取视频ID"""
    for pattern in (r"/video/(\d+)", r"/note/(\d+)", r"item_ids=(\d+)"):
        m = re.search(pattern, url)
        if m:
            return m.group(1)
    return None


def get_video_info_with_playwright(douyin_url, page):
    """使用 Playwright 获取视频信息（复用外部 page）"""
    print(f"正在访问: {douyin_url}", file=sys.stderr)

    page.goto(douyin_url, wait_until="domcontentloaded", timeout=30000)
    time.sleep(5)

    final_url = page.url
    print(f"最终URL: {final_url}", file=sys.stderr)

    video_id = extract_video_id(final_url)
    if not video_id:
        print(f"无法从URL提取视频ID: {final_url}", file=sys.stderr)
        return None

    print(f"视频ID: {video_id}", file=sys.stderr)

    api_url = (
        f"https://www.douyin.com/aweme/v1/web/aweme/detail/?aweme_id={video_id}"
        f"&aid=6383&version_name=23.5.0&device_platform=android&os_version=2333"
    )

    api_response = page.evaluate(
        """
        async (url) => {
            try {
                const response = await fetch(url, {
                    credentials: 'include',
                    headers: { 'Accept': 'application/json' }
                });
                return await response.json();
            } catch (e) {
                return { error: e.message };
            }
        }
        """,
        api_url,
    )

    time.sleep(2)

    if api_response and "aweme_detail" in api_response:
        aweme = api_response["aweme_detail"]
        video_info = aweme.get("video", {})
        play_addr = video_info.get("play_addr", {})
        url_list = play_addr.get("url_list", [])
        if url_list:
            video_url = url_list[0].replace("playwm", "play")
            title = aweme.get("desc", f"douyin_video_{video_id}")
            title = re.sub(r'[\\/:*?"<>|]', "", title) or f"douyin_video_{video_id}"
            duration_ms = aweme.get("duration") or 0
            author = (aweme.get("author") or {}).get("nickname")
            cover_list = ((aweme.get("video") or {}).get("cover") or {}).get(
                "url_list"
            ) or []
            cover = cover_list[0] if cover_list else None
            return {
                "video_url": video_url,
                "title": title,
                "duration": round(duration_ms / 1000, 2) if duration_ms else None,
                "author": author,
                "cover": cover,
            }

    if api_response and "error" in api_response:
        print(f"API调用失败: {api_response['error']}", file=sys.stderr)
    return None


MAX_VIDEOS = 10


def trim_save_dir():
    """保持 douyin_videos 最多 MAX_VIDEOS 个 mp4，超出时删除最旧的"""
    try:
        files = [
            os.path.join(SAVE_DIR, f)
            for f in os.listdir(SAVE_DIR)
            if f.lower().endswith(".mp4")
        ]
        if len(files) <= MAX_VIDEOS:
            return
        files.sort(key=lambda p: os.path.getmtime(p))
        for old in files[: len(files) - MAX_VIDEOS]:
            os.remove(old)
            print(f"已删除旧视频: {old}", file=sys.stderr)
    except Exception as e:
        print(f"清理旧视频失败: {e}", file=sys.stderr)


def download_video(video_url, video_title):
    """下载视频到本地并返回绝对路径"""
    ensure_save_dir()
    trim_save_dir()
    base_path = os.path.join(SAVE_DIR, f"{video_title}.mp4")
    file_path = base_path
    count = 1
    while os.path.exists(file_path):
        file_path = os.path.join(SAVE_DIR, f"{video_title}_{count}.mp4")
        count += 1

    print(f"正在下载视频 → {file_path}", file=sys.stderr)

    response = requests.get(
        video_url,
        stream=True,
        timeout=60,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
            ),
            "Referer": "https://www.douyin.com/",
        },
    )
    response.raise_for_status()

    total_size = 0
    with open(file_path, "wb") as f:
        for chunk in response.iter_content(chunk_size=1024 * 1024):
            if chunk:
                f.write(chunk)
                total_size += len(chunk)
                print(
                    f"\r已下载: {total_size / 1024 / 1024:.2f} MB",
                    end="",
                    file=sys.stderr,
                )

    print(
        f"\n视频下载完成: {file_path} ({total_size / 1024 / 1024:.2f} MB)",
        file=sys.stderr,
    )
    return os.path.abspath(file_path)


def parse_one(share_url):
    """解析单个链接，返回 dict（最后一行 JSON 打印用）"""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
            ),
            viewport={"width": 1920, "height": 1080},
            locale="zh-CN",
        )
        page = context.new_page()
        try:
            info = get_video_info_with_playwright(share_url, page)
            if not info:
                return None
            local_path = download_video(info["video_url"], info["title"])
            return {
                "video_url": info["video_url"],
                "local_path": local_path,
                "title": info["title"],
                "author": info.get("author"),
                "duration": info.get("duration"),
                "cover": info.get("cover"),
            }
        finally:
            browser.close()


def main():
    parser = argparse.ArgumentParser(description="抖音无水印视频解析（命令行）")
    parser.add_argument("url", nargs="?", help="抖音分享链接（v.douyin.com / www.douyin.com）")
    parser.add_argument("--json", action="store_true", help="仅在最后一行打印 JSON 结果")
    args = parser.parse_args()

    if not args.url:
        # 兼容旧用法：脚本内置链接
        urls = ["https://v.douyin.com/VWFhzZ_8uzw/"]
        for u in urls:
            print(f"\n正在处理: {u}", file=sys.stderr)
            parse_one(u)
        return

    result = parse_one(args.url)
    if args.json:
        # 仅打印 JSON（解析后端读取）
        print(json.dumps(result or {}, ensure_ascii=False))
    else:
        if result:
            print(json.dumps(result, ensure_ascii=False, indent=2))
        else:
            print("处理失败", file=sys.stderr)
            sys.exit(1)


if __name__ == "__main__":
    main()
