const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFileSync } = require('child_process');

const DEFAULT_CDP_URL = 'http://127.0.0.1:9222';
const DEFAULT_PORT = 9222;
const DEFAULT_PROFILE_DIR = path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'User Data-Publish');
const DEFAULT_CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function canReachChrome(cdpUrl) {
  try {
    const response = await fetch(`${cdpUrl}/json/version`);
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForChrome(cdpUrl, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await canReachChrome(cdpUrl)) return true;
    await sleep(500);
  }
  return false;
}

async function launchChromeForPublishing(config = {}) {
  const port = config.debuggingPort || DEFAULT_PORT;
  const cdpUrl = config.cdpUrl || `http://127.0.0.1:${port}`;
  const chromePath = config.chromePath || DEFAULT_CHROME_PATH;
  const userDataDir = config.userDataDir || DEFAULT_PROFILE_DIR;

  if (await canReachChrome(cdpUrl)) return true;
  if (!fs.existsSync(chromePath)) throw new Error(`Chrome not found: ${chromePath}`);

  console.log(`Chrome remote debugging is not running. Starting publish Chrome on port ${port}...`);
  console.log(`Publish profile: ${userDataDir}`);

  if (config.closeExistingChrome === true) {
    try {
      execFileSync('taskkill', ['/F', '/IM', 'chrome.exe'], { stdio: 'ignore' });
      await sleep(2500);
    } catch {
      // Chrome may not be running.
    }
  }

  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    'https://creator.douyin.com',
    'https://creator.xiaohongshu.com',
    'https://member.bilibili.com'
  ];

  const child = spawn(chromePath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false
  });
  child.unref();

  let ready = await waitForChrome(cdpUrl, 25000);
  if (!ready && config.closeExistingChrome === true) {
    console.log('Retrying after closing existing Chrome processes...');
    try {
      execFileSync('taskkill', ['/F', '/IM', 'chrome.exe'], { stdio: 'ignore' });
      await sleep(2500);
    } catch {}
    const retry = spawn(chromePath, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    retry.unref();
    ready = await waitForChrome(cdpUrl, 25000);
  }
  if (!ready) {
    throw new Error(`Chrome started but remote debugging did not become available at ${cdpUrl}.`);
  }
  return true;
}

async function connectToChrome(config = {}) {
  const cdpUrl = config.cdpUrl || `http://127.0.0.1:${config.debuggingPort || DEFAULT_PORT}`;

  await launchChromeForPublishing(config);
  console.log(`Connecting to logged-in Chrome: ${cdpUrl}`);
  const browser = await chromium.connectOverCDP(cdpUrl);
  const context = browser.contexts()[0] || await browser.newContext();
  return { browser, context };
}

async function getOrCreatePage(context, url) {
  const host = new URL(url).hostname;
  for (const page of context.pages()) {
    if (page.url().includes(host)) {
      console.log(`Reusing page: ${page.url()}`);
      await page.bringToFront();
      if (page.url() !== url) {
        console.log(`Navigating reused page to: ${url}`);
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForTimeout(2500);
      }
      return page;
    }
  }

  console.log(`Opening page: ${url}`);
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2500);
  return page;
}

async function firstVisible(page, selectors, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const selector of selectors) {
      const locator = page.locator(selector).first();
      try {
        if (await locator.count() && await locator.isVisible({ timeout: 500 })) return locator;
      } catch {
        // Try next selector.
      }
    }
    await page.waitForTimeout(300);
  }
  return null;
}

async function clickFirst(page, selectors, timeout = 10000) {
  const locator = await firstVisible(page, selectors, timeout);
  if (!locator) return false;
  await locator.click({ timeout: 10000 });
  return true;
}

async function fillFirst(page, selectors, value, timeout = 10000) {
  if (!value) return true;
  const locator = await firstVisible(page, selectors, timeout);
  if (!locator) return false;
  await locator.click({ timeout: 10000 });
  await locator.fill(value, { timeout: 10000 });
  return true;
}

async function fillContentEditable(page, selectors, value, timeout = 10000) {
  if (!value) return true;
  const locator = await firstVisible(page, selectors, timeout);
  if (!locator) return false;
  await locator.click({ timeout: 10000 });
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.type(value, { delay: 5 });
  return true;
}

async function uploadVideo(page, videoPath) {
  const absolutePath = path.resolve(videoPath);
  if (!fs.existsSync(absolutePath)) throw new Error(`Video file not found: ${absolutePath}`);

  const input = page.locator('input[type="file"]').first();
  try {
    await input.waitFor({ state: 'attached', timeout: 30000 });
  } catch {
    const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    if (/登录|扫码|验证码|密码|账号|手机号|login/i.test(bodyText)) {
      throw new Error('Upload input not found because this platform is showing a login page. Log in in the publish Chrome window, then rerun.');
    }
    if (/页面不见了|不存在|404|not found/i.test(bodyText)) {
      throw new Error(`Upload page is unavailable or URL changed. Current URL: ${page.url()}`);
    }
    throw new Error(`Upload input not found on ${page.url()}. The platform UI may have changed.`);
  }

  const marker = `publish-upload-${Date.now()}`;
  await input.evaluate((el, value) => el.setAttribute('data-publish-upload', value), marker);
  const session = await page.context().newCDPSession(page);
  const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
  const { nodeId } = await session.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: `input[data-publish-upload="${marker}"]`
  });
  if (!nodeId) throw new Error('Upload input disappeared before file selection.');
  await session.send('DOM.setFileInputFiles', { nodeId, files: [absolutePath] });
  console.log(`Uploaded file: ${absolutePath}`);
  return true;
}

async function setFileInputByElementHandle(page, handle, filePath, markerPrefix) {
  const absolutePath = path.resolve(filePath);
  const marker = `${markerPrefix}-${Date.now()}`;
  await handle.evaluate((el, value) => el.setAttribute('data-publish-upload', value), marker);
  const session = await page.context().newCDPSession(page);
  const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
  const { nodeId } = await session.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: `input[data-publish-upload="${marker}"]`
  });
  if (!nodeId) throw new Error('File input disappeared before file selection.');
  await session.send('DOM.setFileInputFiles', { nodeId, files: [absolutePath] });
}

async function dismissCommonModals(page) {
  for (const selectors of [
    ['button:has-text("确认同步")', 'button:has-text("不同步，手动编辑")'],
    ['button:has-text("我知道了")', 'button:has-text("知道了")'],
    ['button:has-text("允许")', 'button:has-text("暂不开启")'],
    ['button:has-text("跳过")', 'button:has-text("关闭")']
  ]) {
    await clickFirst(page, selectors, 1500).catch(() => false);
  }
}

async function waitForUploadIdle(page, timeout = 240000) {
  const start = Date.now();
  const doneText = /上传成功|上传完成|处理完成|已上传|完成|Upload complete|Uploaded/i;
  const activeText = /上传中|处理中|转码中|校验中|解析中|Uploading|Processing/i;

  while (Date.now() - start < timeout) {
    const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    if (/作品描述|设置封面|发布设置|谁可以看|发布暂存离开|视频文件|智能推荐封面|基本设置|封面/.test(bodyText)) {
      console.log('Upload form is ready.');
      return true;
    }
    if (doneText.test(bodyText) && !activeText.test(bodyText)) {
      console.log('Upload appears complete.');
      return true;
    }
    await page.waitForTimeout(3000);
  }

  console.log('Upload wait timed out; continuing so you can inspect the page.');
  return false;
}

async function addTagsByInput(page, selectors, tags, options = {}) {
  if (!tags || tags.length === 0) return true;
  const locator = await firstVisible(page, selectors, options.timeout || 10000);
  if (!locator) return false;

  for (const rawTag of tags) {
    const tag = String(rawTag).replace(/^#/, '').trim();
    if (!tag) continue;
    await locator.click({ timeout: 10000 });
    await locator.fill(tag, { timeout: 10000 });
    await page.keyboard.press(options.confirmKey || 'Enter');
    await page.waitForTimeout(options.delay || 800);
  }
  return true;
}

async function addXhsTopics(page, tags) {
  if (!tags || tags.length === 0) return true;
  // 每个 #tag 后必须带空格，小红书才会识别为话题
  const text = tags.map(tag => `#${String(tag).replace(/^#/, '').trim()} `).join('');
  const locator = await firstVisible(page, [
    'textarea[placeholder*="正文"]',
    '[contenteditable="true"]',
    'textarea'
  ], 10000);
  if (!locator) return false;
  await locator.click();
  await page.keyboard.type(`\n${text}`, { delay: 5 });
  return true;
}

function createReportDir(baseDir = path.resolve('publish', 'reports')) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(baseDir, stamp);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function savePageScreenshot(page, reportDir, platform) {
  fs.mkdirSync(reportDir, { recursive: true });
  const file = path.join(reportDir, `${platform}.png`);
  await page.screenshot({ path: file, fullPage: true }).catch(() => {});
  return file;
}

async function inspectPage(page, expected = {}) {
  const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
  const title = expected.title || '';
  const description = expected.description || '';
  const tags = expected.tags || [];
  return {
    url: page.url(),
    titleFound: title ? bodyText.includes(title) : null,
    descriptionFound: description ? bodyText.includes(description.slice(0, Math.min(description.length, 20))) : null,
    tagsFound: tags.length ? tags.filter(tag => bodyText.includes(String(tag).replace(/^#/, ''))) : [],
    publishButtonVisible: await firstVisible(page, [
      'button:has-text("发布")',
      'button:has-text("立即发布")',
      'button:has-text("立即投稿")',
      '[class*="submit"] button'
    ], 1500).then(Boolean).catch(() => false)
  };
}

async function screenshotFailure(page, platform) {
  const dir = path.resolve('publish', 'failures');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${platform}-${Date.now()}.png`);
  await page.screenshot({ path: file, fullPage: true }).catch(() => {});
  console.log(`Failure screenshot: ${file}`);
  return file;
}

async function clickByTexts(page, texts, timeout = 5000) {
  const selectors = texts.flatMap(text => [
    `button:has-text("${text}")`,
    `[role="button"]:has-text("${text}")`,
    `text=${text}`
  ]);
  return clickFirst(page, selectors, timeout);
}

async function findImageFileInputs(page) {
  const inputs = await page.$$('input[type="file"]');
  const candidates = [];
  for (const handle of inputs) {
    const info = await handle.evaluate((el) => ({
      accept: el.getAttribute('accept') || '',
      marker: el.getAttribute('data-publish-upload') || '',
      html: el.outerHTML || ''
    }));
    const text = `${info.accept} ${info.html}`.toLowerCase();
    if (info.marker) continue;
    if (text.includes('image') || text.includes('png') || text.includes('jpg') || text.includes('jpeg') || text.includes('cover')) {
      candidates.push(handle);
    }
  }
  return candidates;
}

async function openCoverEditorV2(page) {
  const coverTexts = [
    '\u8bbe\u7f6e\u5c01\u9762',
    '\u5c01\u9762\u8bbe\u7f6e',
    '\u66f4\u6362\u5c01\u9762',
    '\u4fee\u6539\u5c01\u9762',
    '\u7f16\u8f91\u5c01\u9762',
    '\u4e0a\u4f20\u5c01\u9762',
    '\u4e0a\u4f20\u56fe\u7247'
  ];
  await clickByTexts(page, coverTexts, 4000).catch(() => false);
  await page.locator('.cover-plugin-preview .default.row').first().hover({ timeout: 1500 }).catch(() => {});
  await page.locator('.cover-plugin-preview .default.row').first().click({ timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(1500);
  await clickByTexts(page, ['\u4e0a\u4f20\u56fe\u7247', '\u4e0a\u4f20\u5c01\u9762'], 2000).catch(() => false);
  await page.waitForTimeout(1000);
}

async function closeCoverDialogsV2(page) {
  const loadingButton = page.locator('.d-modal .d-button-loading, .cover-editor .submit-disabled').first();
  for (let i = 0; i < 60; i++) {
    const visible = await loadingButton.isVisible({ timeout: 300 }).catch(() => false);
    if (!visible) break;
    await page.waitForTimeout(1000);
  }
  if (await loadingButton.isVisible({ timeout: 300 }).catch(() => false)) {
    await clickByTexts(page, ['\u53d6\u6d88'], 1000).catch(() => false);
    await page.locator('.cover-editor-head-close, .close-icon').first().click({ timeout: 1000 }).catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(1000);
    return false;
  }

  const processing = page.locator('text=/(\u5236\u4f5c\u4e2d|\u5904\u7406\u4e2d|\u4e0a\u4f20\u4e2d|\u751f\u6210\u4e2d)/').first();
  for (let i = 0; i < 60; i++) {
    const visible = await processing.isVisible({ timeout: 300 }).catch(() => false);
    if (!visible) break;
    await page.waitForTimeout(1000);
  }
  if (await processing.isVisible({ timeout: 300 }).catch(() => false)) {
    await clickByTexts(page, ['\u53d6\u6d88'], 1000).catch(() => false);
    await page.locator('.cover-editor-head-close, .close-icon').first().click({ timeout: 1000 }).catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(1000);
    return false;
  }

  let closed = await clickByTexts(page, [
    '\u786e\u5b9a',
    '\u5b8c\u6210',
    '\u4fdd\u5b58',
    '\u5e94\u7528',
    '\u786e\u8ba4',
    '\u786e\u8ba4\u540c\u6b65'
  ], 5000).catch(() => false);

  if (!closed) {
    closed = await page.evaluate(() => {
      const wanted = new Set(['\u786e\u5b9a', '\u5b8c\u6210', '\u4fdd\u5b58', '\u5e94\u7528', '\u786e\u8ba4', '\u786e\u8ba4\u540c\u6b65']);
      const nodes = Array.from(document.querySelectorAll('.cover-editor-button *, .bcc-dialog__footer *, .d-modal *'));
      const target = nodes.find(el => wanted.has((el.innerText || el.textContent || '').trim()));
      if (!target) return false;
      target.click();
      return true;
    }).catch(() => false);
  }

  await page.waitForTimeout(1200);
  const stillOpen = await page.locator('.cover-editor, .cover-modal, .bcc-dialog__wrap-mask, .d-modal-mask').first().isVisible({ timeout: 500 }).catch(() => false);
  if (stillOpen) await page.keyboard.press('Escape').catch(() => {});
  return closed && !stillOpen;
}

async function uploadCoverV2(page, coverPath) {
  if (!coverPath) return { ok: false, reason: 'not-provided' };
  const absolutePath = path.resolve(coverPath);
  if (!fs.existsSync(absolutePath)) throw new Error(`Cover file not found: ${absolutePath}`);

  let candidates = await findImageFileInputs(page);
  if (candidates.length === 0) {
    await openCoverEditorV2(page);
    candidates = await findImageFileInputs(page);
  }

  if (candidates.length === 0) {
    await closeCoverDialogsV2(page);
    console.log('Cover upload input was not found; please set cover manually if the platform requires it.');
    return { ok: false, reason: 'input-not-found' };
  }

  await setFileInputByElementHandle(page, candidates[0], absolutePath, 'publish-cover');
  console.log(`Uploaded cover: ${absolutePath}`);
  await page.waitForTimeout(1500);
  const closed = await closeCoverDialogsV2(page);
  return closed ? { ok: true } : { ok: false, reason: 'processing-timeout' };
}

async function clickDouyinCoverModalText(page, text, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const clicked = await page.evaluate((wanted) => {
      const root = document.querySelector('.dy-creator-content-modal');
      if (!root) return false;
      const nodes = Array.from(root.querySelectorAll('button, [role="button"], *')).reverse();
      const target = nodes.find(el => (el.innerText || el.textContent || '').trim() === wanted);
      if (!target) return false;
      target.click();
      return true;
    }, text).catch(() => false);
    if (clicked) return true;
    await page.waitForTimeout(300);
  }
  return false;
}

async function waitForDouyinCoverModal(page, timeout = 8000) {
  const modal = page.locator('.dy-creator-content-modal').first();
  await modal.waitFor({ state: 'visible', timeout });
  return modal;
}

async function setDouyinCover(page, coverPath) {
  if (!coverPath) return { ok: false, reason: 'not-provided' };
  const absolutePath = path.resolve(coverPath);
  if (!fs.existsSync(absolutePath)) throw new Error(`Cover file not found: ${absolutePath}`);

  const missingText = '\u6a2a/\u7ad6\u53cc\u5c01\u9762\u7f3a\u5931';
  const selectText = '\u9009\u62e9\u5c01\u9762';
  const setVerticalText = '\u8bbe\u7f6e\u7ad6\u5c01\u9762';
  const doneText = '\u5b8c\u6210';

  const modalAlreadyOpen = await page.locator('.dy-creator-content-modal').first().isVisible({ timeout: 500 }).catch(() => false);
  if (!modalAlreadyOpen) {
    const coverSlot = page.locator('.coverControl-CjlzqC').first();
    await coverSlot.waitFor({ state: 'attached', timeout: 90000 }).catch(() => {});
    if (!(await coverSlot.count())) return uploadCoverV2(page, coverPath);
    await coverSlot.click({ timeout: 8000 });
  }

  const modal = await waitForDouyinCoverModal(page, 10000).catch(() => null);
  if (!modal) return uploadCoverV2(page, coverPath);

  const imageInput = modal.locator('input[type="file"][accept*="image"]').first();
  await imageInput.setInputFiles(absolutePath, { timeout: 15000 });
  console.log(`Uploaded Douyin cover: ${absolutePath}`);
  await page.waitForTimeout(3500);

  const switchedToVertical = await clickDouyinCoverModalText(page, setVerticalText, 8000);
  await page.waitForTimeout(switchedToVertical ? 2500 : 1000);

  const completed = await clickDouyinCoverModalText(page, doneText, 10000);
  if (!completed) {
    await page.keyboard.press('Escape').catch(() => {});
    return { ok: false, reason: 'done-button-not-found' };
  }

  await page.locator('.dy-creator-content-modal').first().waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2000);

  const verified = await page.evaluate(({ missingText, selectText }) => {
    const bodyText = document.body.innerText || '';
    const controls = Array.from(document.querySelectorAll('.coverControl-CjlzqC')).map(el => el.innerText || '');
    return !bodyText.includes(missingText)
      && controls.length >= 2
      && controls.every(text => !text.includes(selectText));
  }, { missingText, selectText }).catch(() => false);

  return verified
    ? { ok: true, horizontal: true, vertical: true }
    : { ok: false, reason: 'not-applied' };
}

async function chooseBilibiliCreationStatement(page) {
  const trigger = await firstVisible(page, [
    'input[placeholder*="\u521b\u4f5c\u58f0\u660e"]',
    'text=\u521b\u4f5c\u58f0\u660e'
  ], 5000);
  if (!trigger) return false;
  await trigger.click({ timeout: 5000 }).catch(() => false);
  await page.waitForTimeout(800);
  return clickByTexts(page, [
    '\u81ea\u5236',
    '\u4e2a\u4eba\u539f\u521b',
    '\u539f\u521b',
    '\u975e\u8f6c\u8f7d'
  ], 5000).catch(() => false);
}

module.exports = {
  DEFAULT_CDP_URL,
  connectToChrome,
  getOrCreatePage,
  firstVisible,
  clickFirst,
  fillFirst,
  fillContentEditable,
  uploadVideo,
  uploadCover: uploadCoverV2,
  setDouyinCover,
  dismissCommonModals,
  waitForUploadIdle,
  addTagsByInput,
  addXhsTopics,
  chooseBilibiliCreationStatement,
  createReportDir,
  savePageScreenshot,
  inspectPage,
  screenshotFailure
};
