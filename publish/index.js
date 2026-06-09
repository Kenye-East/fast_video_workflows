const { connectToChrome, createReportDir } = require('./browser');
const { publishToDouyin } = require('./douyin');
const { publishToXiaohongshu } = require('./xiaohongshu');
const { publishToBilibili } = require('./bilibili');
const path = require('path');
const fs = require('fs');

const CONFIG_CANDIDATES = [
  path.join(process.cwd(), 'publish-config.json'),
  path.join(__dirname, '..', 'publish-config.json'),
  path.join(__dirname, 'publish-config.json')
];

const DEFAULT_CONFIG = {
  chrome: {
    debuggingPort: 9222,
    closeExistingChrome: false
  },
  platforms: {
    douyin: {
      enabled: true,
      uploadUrl: 'https://creator.douyin.com/creator-micro/content/upload',
      defaultTitle: '未命名视频',
      defaultDescription: '',
      defaultTags: []
    },
    xiaohongshu: {
      enabled: true,
      uploadUrl: 'https://creator.xiaohongshu.com/publish/publish?from=homepage&target=video&openFilePicker=true',
      defaultTitle: '未命名视频',
      defaultDescription: '',
      defaultTags: []
    },
    bilibili: {
      enabled: true,
      uploadUrl: 'https://member.bilibili.com/platform/upload/video/frame',
      defaultTitle: '未命名视频',
      defaultDescription: '',
      defaultTags: []
    }
  }
};

function loadConfig() {
  const configPath = CONFIG_CANDIDATES.find(file => fs.existsSync(file));
  if (!configPath) return DEFAULT_CONFIG;
  return {
    ...DEFAULT_CONFIG,
    ...JSON.parse(fs.readFileSync(configPath, 'utf8'))
  };
}

function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    platforms: [],
    videoPath: '',
    coverPath: '',
    title: '',
    description: '',
    tags: [],
    submit: false,
    confirmPublish: false,
    report: true
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--platform' || arg === '-p') options.platforms = args[++i].split(',').map(s => s.trim()).filter(Boolean);
    else if (arg === '--video' || arg === '-v') options.videoPath = args[++i];
    else if (arg === '--cover' || arg === '-c') options.coverPath = args[++i];
    else if (arg === '--title' || arg === '-t') options.title = args[++i];
    else if (arg === '--desc' || arg === '-d') options.description = args[++i];
    else if (arg === '--tags') options.tags = args[++i].split(',').map(s => s.trim()).filter(Boolean);
    else if (arg === '--submit') options.submit = true;
    else if (arg === '--confirm-publish') options.confirmPublish = true;
    else if (arg === '--no-submit') options.submit = false;
    else if (arg === '--no-report') options.report = false;
    else if (arg === '--help' || arg === '-h') {
      showHelp();
      process.exit(0);
    }
  }

  return options;
}

function showHelp() {
  console.log(`
Multi-platform publishing workbench

Usage:
  node publish/index.js -p all -v video.mp4 -c cover.png -t "标题" -d "描述" --tags "标签1,标签2"

Options:
  -p, --platform      douyin,xiaohongshu,bilibili or all
  -v, --video         video file path
  -c, --cover         cover image path
  -t, --title         title
  -d, --desc          description/body
  --tags              comma-separated tags, without # preferred
  --submit            click the final publish button
  --confirm-publish   required together with --submit
  --no-submit         fill everything but do not click publish (default)
  --no-report         skip report screenshots and JSON summary
`);
}

function resolveInput(file) {
  return path.resolve(process.cwd(), file);
}

function buildPlatformOptions(args, platformConfig, reportDir) {
  return {
    videoPath: args.videoPath,
    coverPath: args.coverPath,
    title: args.title || platformConfig.defaultTitle,
    description: args.description || platformConfig.defaultDescription || args.title || platformConfig.defaultTitle,
    tags: args.tags.length ? args.tags : platformConfig.defaultTags,
    submit: args.submit && args.confirmPublish,
    uploadUrl: platformConfig.uploadUrl,
    reportDir
  };
}

function printResult(result) {
  const status = result.success ? 'OK' : 'FAIL';
  console.log(`${status} ${result.platform}${result.error ? ` - ${result.error}` : ''}`);
  if (result.checks) {
    const compact = {
      video: !!result.checks.videoUploaded,
      form: !!result.checks.uploadReady,
      title: !!result.checks.title,
      desc: !!result.checks.description,
      tags: result.checks.tags == null ? undefined : !!result.checks.tags,
      cover: result.checks.cover && result.checks.cover.ok ? 'ok' : (result.checks.cover && result.checks.cover.reason) || 'unknown',
      submitted: !!result.checks.submitted
    };
    console.log(`  checks: ${JSON.stringify(compact)}`);
  }
  if (result.screenshot) console.log(`  screenshot: ${result.screenshot}`);
}

async function main() {
  const args = parseArgs();
  const config = loadConfig();

  if (!args.videoPath) throw new Error('Missing --video');
  if (!fs.existsSync(args.videoPath)) throw new Error(`Video file does not exist: ${args.videoPath}`);
  if (args.coverPath && !fs.existsSync(args.coverPath)) throw new Error(`Cover image does not exist: ${args.coverPath}`);
  if (args.submit && !args.confirmPublish) {
    throw new Error('Refusing to publish: --submit requires --confirm-publish. Omit both for safe dry-run.');
  }

  args.videoPath = resolveInput(args.videoPath);
  if (args.coverPath) args.coverPath = resolveInput(args.coverPath);

  let platforms = args.platforms;
  if (platforms.includes('all') || platforms.length === 0) {
    platforms = Object.keys(config.platforms).filter(name => config.platforms[name].enabled);
  }

  const reportDir = args.report ? createReportDir() : '';

  console.log('========================================');
  console.log('Multi-platform publishing workbench');
  console.log('========================================');
  console.log(`Video: ${args.videoPath}`);
  console.log(`Cover: ${args.coverPath || '(none)'}`);
  console.log(`Title: ${args.title || '(platform default)'}`);
  console.log(`Description: ${args.description || '(platform default)'}`);
  console.log(`Tags: ${args.tags.length ? args.tags.join(', ') : '(platform default)'}`);
  console.log(`Platforms: ${platforms.join(', ')}`);
  console.log(`Mode: ${args.submit && args.confirmPublish ? 'submit' : 'dry-run, stop before publish'}`);
  console.log(`Report: ${reportDir || '(disabled)'}`);
  console.log('========================================');

  const { browser, context } = await connectToChrome(config.chrome || {});
  const results = [];

  try {
    for (const platform of platforms) {
      const platformConfig = config.platforms[platform];
      if (!platformConfig || !platformConfig.enabled) {
        results.push({ platform, success: false, error: 'platform disabled or unknown' });
        continue;
      }

      const options = buildPlatformOptions(args, platformConfig, reportDir);
      if (platform === 'douyin') results.push(await publishToDouyin(context, options));
      else if (platform === 'xiaohongshu') results.push(await publishToXiaohongshu(context, options));
      else if (platform === 'bilibili') results.push(await publishToBilibili(context, options));
      else results.push({ platform, success: false, error: 'platform adapter not implemented' });
    }
  } finally {
    await browser.close().catch(() => {});
  }

  if (reportDir) {
    const reportFile = path.join(reportDir, 'summary.json');
    fs.writeFileSync(reportFile, JSON.stringify({
      createdAt: new Date().toISOString(),
      mode: args.submit && args.confirmPublish ? 'submit' : 'dry-run',
      video: args.videoPath,
      cover: args.coverPath,
      platforms,
      results
    }, null, 2), 'utf8');
    console.log(`\nReport summary: ${reportFile}`);
  }

  console.log('\nResults');
  console.log('========================================');
  for (const result of results) printResult(result);

  const failed = results.filter(result => !result.success);
  if (failed.length) process.exitCode = 1;
}

main().catch(error => {
  console.error(error.stack || error.message);
  process.exit(1);
});
