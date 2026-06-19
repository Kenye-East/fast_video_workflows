const {
  getOrCreatePage,
  fillFirst,
  fillContentEditable,
  uploadVideo,
  setDouyinCover,
  dismissCommonModals,
  waitForUploadIdle,
  clickFirst,
  inspectPage,
  savePageScreenshot,
  screenshotFailure
} = require('./browser');

const TITLE = '\u6807\u9898';
const DESC = '\u7b80\u4ecb';
const DESCRIPTION = '\u63cf\u8ff0';
const ADD_WORK_DESC = '\u6dfb\u52a0\u4f5c\u54c1\u7b80\u4ecb';
const PUBLISH = '\u53d1\u5e03';
const PUBLISH_NOW = '\u7acb\u5373\u53d1\u5e03';

async function publishToDouyin(context, options) {
  const platform = 'douyin';
  const page = await getOrCreatePage(context, options.uploadUrl || 'https://creator.douyin.com/creator-micro/content/upload');
  const checks = {};
  const tags = (options.tags || []).slice(0, 5);
  const effectiveOptions = { ...options, tags };

  try {
    await page.waitForTimeout(3000);
    await dismissCommonModals(page);
    checks.videoUploaded = await uploadVideo(page, options.videoPath);
    checks.uploadReady = await waitForUploadIdle(page, 300000);
    checks.cover = await setDouyinCover(page, options.coverPath);
    await dismissCommonModals(page);

    checks.title = await fillFirst(page, [
      `input[placeholder*="${TITLE}"]`,
      `textarea[placeholder*="${TITLE}"]`,
      `[contenteditable="true"][data-placeholder*="${TITLE}"]`,
      '[contenteditable="true"]'
    ], options.title, 15000);

    // 每个 #tag 后必须带空格，平台才会识别为话题；用换行隔开
    const descText = [options.description, ...tags.map(tag => `#${String(tag).replace(/^#/, '').trim()} `)]
      .filter(Boolean)
      .join('\n');

    checks.description = await fillFirst(page, [
      `textarea[placeholder*="${DESC}"]`,
      `textarea[placeholder*="${DESCRIPTION}"]`,
      `textarea[placeholder*="${ADD_WORK_DESC}"]`,
      'textarea'
    ], descText, 8000) || await fillContentEditable(page, [
      `[contenteditable="true"][data-placeholder*="${ADD_WORK_DESC}"]`,
      `[contenteditable="true"][data-placeholder*="${DESC}"]`,
      `[contenteditable="true"][data-placeholder*="${DESCRIPTION}"]`
    ], descText, 5000);
    checks.tagsLimit = { requested: (options.tags || []).length, applied: tags.length, max: 5 };

    if (options.submit) {
      const clicked = await clickFirst(page, [
        `button:has-text("${PUBLISH}")`,
        `button:has-text("${PUBLISH_NOW}")`,
        '[class*="publish"] button',
        '[class*="submit"] button'
      ], 15000);
      if (!clicked) throw new Error('Publish button not found');
      checks.submitted = true;
    } else {
      checks.submitted = false;
    }

    const inspection = await inspectPage(page, effectiveOptions);
    const screenshot = options.reportDir ? await savePageScreenshot(page, options.reportDir, platform) : '';
    return { platform, success: true, checks, inspection, screenshot };
  } catch (error) {
    const screenshot = options.reportDir
      ? await savePageScreenshot(page, options.reportDir, `${platform}-failure`)
      : await screenshotFailure(page, platform);
    return { platform, success: false, checks, error: error.message, screenshot };
  }
}

module.exports = { publishToDouyin };
