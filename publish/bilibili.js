const {
  getOrCreatePage,
  fillFirst,
  fillContentEditable,
  uploadVideo,
  uploadCover,
  dismissCommonModals,
  waitForUploadIdle,
  addTagsByInput,
  chooseBilibiliCreationStatement,
  clickFirst,
  inspectPage,
  savePageScreenshot,
  screenshotFailure
} = require('./browser');

const TITLE = '\u6807\u9898';
const INPUT_TITLE = '\u8bf7\u8f93\u5165\u7a3f\u4ef6\u6807\u9898';
const DESC = '\u7b80\u4ecb';
const DESCRIPTION = '\u63cf\u8ff0';
const FILL_DESC = '\u586b\u5199\u7b80\u4ecb';
const TAG = '\u6807\u7b7e';
const TAG_PLACEHOLDER = '\u6309\u56de\u8f66\u952e\u751f\u6210\u6807\u7b7e';
const SUBMIT = '\u7acb\u5373\u6295\u7a3f';
const PUBLISH = '\u53d1\u5e03';
const PUBLISH_NOW = '\u7acb\u5373\u53d1\u5e03';

async function publishToBilibili(context, options) {
  const platform = 'bilibili';
  const page = await getOrCreatePage(context, options.uploadUrl || 'https://member.bilibili.com/platform/upload/video/frame');
  const checks = {};

  try {
    await page.waitForTimeout(3000);
    await dismissCommonModals(page);
    checks.videoUploaded = await uploadVideo(page, options.videoPath);
    checks.uploadReady = await waitForUploadIdle(page, 420000);
    checks.cover = await uploadCover(page, options.coverPath);
    await dismissCommonModals(page);

    checks.title = await fillFirst(page, [
      `input[placeholder*="${TITLE}"]`,
      `input[placeholder*="${INPUT_TITLE}"]`,
      '.b-input input',
      '[class*="title"] input'
    ], options.title, 15000);

    checks.creationStatement = await chooseBilibiliCreationStatement(page);

    checks.description = await fillFirst(page, [
      `textarea[placeholder*="${DESC}"]`,
      `textarea[placeholder*="${DESCRIPTION}"]`,
      `textarea[placeholder*="${FILL_DESC}"]`,
      '.b-textarea textarea',
      'textarea'
    ], options.description, 12000) || await fillContentEditable(page, [
      `[contenteditable="true"][data-placeholder*="${DESC}"]`,
      '[contenteditable="true"]'
    ], options.description, 5000);

    checks.tags = await addTagsByInput(page, [
      `input[placeholder*="${TAG}"]`,
      `input[placeholder*="${TAG_PLACEHOLDER}"]`,
      '.tag-input input',
      '[class*="tag"] input'
    ], options.tags, { timeout: 12000, delay: 1000 });

    if (options.submit) {
      const clicked = await clickFirst(page, [
        `button:has-text("${SUBMIT}")`,
        `button:has-text("${PUBLISH}")`,
        `button:has-text("${PUBLISH_NOW}")`,
        '.submit-btn',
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

module.exports = { publishToBilibili };
