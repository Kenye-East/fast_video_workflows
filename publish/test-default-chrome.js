const { chromium } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');

async function connectToDefaultChrome() {
  console.log('正在连接默认 Chrome 浏览器...');
  
  const defaultUserDataDir = path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'User Data');
  const debugUserDataDir = path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'User Data-Debug');
  
  if (!fs.existsSync(debugUserDataDir)) {
    console.log('📁 首次使用，正在复制 Chrome 用户数据（这可能需要一些时间）...');
    console.log(`  源目录: ${defaultUserDataDir}`);
    console.log(`  目标目录: ${debugUserDataDir}`);
    
    fs.cpSync(defaultUserDataDir, debugUserDataDir, { 
      recursive: true, 
      dereference: true,
      filter: (src) => {
        if (src.includes('Lock') || src.includes('lock')) return false;
        return true;
      }
    });
    console.log('✅ 用户数据复制完成');
  } else {
    console.log('✅ 找到已存在的调试配置文件');
  }
  
  try {
    const browser = await chromium.launchPersistentContext(debugUserDataDir, {
      channel: 'chrome',
      headless: false,
      args: [
        '--remote-debugging-port=9222'
      ],
      timeout: 30000
    });
    
    console.log('✅ 成功启动 Chrome 浏览器（带调试端口）');
    console.log(`📋 已打开页面数: ${browser.pages().length}`);
    
    return { browser, context: browser, page: browser.pages()[0] };
  } catch (error) {
    console.error('❌ 启动 Chrome 失败:', error.message);
    throw error;
  }
}

async function main() {
  try {
    const { browser, context, page } = await connectToDefaultChrome();
    
    console.log('\n📋 浏览器信息:');
    console.log(`  当前页面: ${page.url()}`);
    
    const pages = context.pages();
    console.log(`  已打开页面数: ${pages.length}`);
    pages.forEach((p, i) => {
      console.log(`    ${i + 1}. ${p.url()}`);
    });
    
    console.log('\n✅ Chrome 连接测试成功！');
    console.log('你现在可以使用发布脚本了。');
    
    await browser.close();
  } catch (error) {
    console.error('\n❌ 连接失败:', error.message);
  }
}

main();
