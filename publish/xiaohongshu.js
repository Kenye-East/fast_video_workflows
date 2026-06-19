const {
  getOrCreatePage,
  fillFirst,
  fillContentEditable,
  uploadVideo,
  uploadCover,
  dismissCommonModals,
  waitForUploadIdle,
  addXhsTopics,
  firstVisible,
  clickFirst,
  inspectPage,
  savePageScreenshot,
  screenshotFailure
} = require('./browser');

const TITLE = '\u6807\u9898';
const BODY = '\u6b63\u6587';
const DESC = '\u63cf\u8ff0';
const SHARE = '\u5206\u4eab';
const PUBLISH = '\u53d1\u5e03';
const PUBLISH_NOW = '\u7acb\u5373\u53d1\u5e03';

async function typeXiaohongshuTopics(page, tags) {
  if (!tags || tags.length === 0) return true;
  const locator = await firstVisible(page, [
    `textarea[placeholder*="${BODY}"]`,
    `textarea[placeholder*="${DESC}"]`,
    `textarea[placeholder*="${SHARE}"]`,
    'textarea',
    '[contenteditable="true"]'
  ], 8000);
  if (!locator) return false;
  await locator.click({ timeout: 5000 });
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+End' : 'Control+End').catch(() => {});
  await page.keyboard.type('\n\n', { delay: 5 });
  for (const rawTag of tags) {
    const tag = String(rawTag).replace(/^#/, '').trim();
    if (!tag) continue;
    // 每个 #tag 后必须带空格，小红书才会识别为话题
    await page.keyboard.type(`#${tag} `, { delay: 25 });
    await page.waitForTimeout(300);
  }
  return true;
}

async function ensureXiaohongshuUploadPage(page) {
  const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
  if (!/\u9875\u9762\u4e0d\u89c1\u4e86|\u8bbf\u95ee\u7684\u9875\u9762\u4e0d\u89c1\u4e86|\u4e0d\u5b58\u5728|404/i.test(bodyText)) return true;

  await page.goto('https://creator.xiaohongshu.com/new/home', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => {
    const target = '\u53d1\u5e03\u89c6\u9891\u7b14\u8bb0';
    const nodes = Array.from(document.querySelectorAll('*'));
    const el = nodes.find(n => (n.innerText || n.textContent || '').trim() === target) ||
      nodes.find(n => (n.innerText || n.textContent || '').includes(target));
    if (el) el.click();
  });
  await page.waitForTimeout(3000);
  return true;
}

async function publishToXiaohongshu(context, options) {
  const platform = 'xiaohongshu';
  const page = await getOrCreatePage(context, options.uploadUrl || 'https://creator.xiaohongshu.com/publish/publish?from=homepage&target=video&openFilePicker=true');
  const checks = {};

  try {
    await page.goto(options.uploadUrl || 'https://creator.xiaohongshu.com/publish/publish?from=homepage&target=video&openFilePicker=true', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3000);
    await dismissCommonModals(page);
    checks.uploadPage = await ensureXiaohongshuUploadPage(page);
    checks.videoUploaded = await uploadVideo(page, options.videoPath);
    checks.uploadReady = await waitForUploadIdle(page, 300000);
    await dismissCommonModals(page);

    checks.title = await fillFirst(page, [
      `input[placeholder*="${TITLE}"]`,
      `textarea[placeholder*="${TITLE}"]`,
      `[contenteditable="true"][data-placeholder*="${TITLE}"]`,
      '[contenteditable="true"]'
    ], options.title, 15000);

    checks.description = await fillFirst(page, [
      `textarea[placeholder*="${BODY}"]`,
      `textarea[placeholder*="${DESC}"]`,
      `textarea[placeholder*="${SHARE}"]`,
      'textarea'
    ], options.description, 12000) || await fillContentEditable(page, [
      `[contenteditable="true"][data-placeholder*="${BODY}"]`,
      '[contenteditable="true"]'
    ], options.description, 5000);
    checks.topicTrailingSpace = await typeXiaohongshuTopics(page, options.tags);

    if (!checks.topicTrailingSpace) checks.topics = await addXhsTopics(page, options.tags);

    checks.cover = await uploadCover(page, options.coverPath);
    await dismissCommonModals(page);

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

    const inspection = await inspectPage(page, options);
    const screenshot = options.reportDir ? await savePageScreenshot(page, options.reportDir, platform) : '';
    return { platform, success: true, checks, inspection, screenshot };
  } catch (error) {
    const screenshot = options.reportDir
      ? await savePageScreenshot(page, options.reportDir, `${platform}-failure`)
      : await screenshotFailure(page, platform);
    return { platform, success: false, checks, error: error.message, screenshot };
  }
}

module.exports = { publishToXiaohongshu };
