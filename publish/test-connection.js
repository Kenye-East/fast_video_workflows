const { connectToChrome } = require('./browser');

async function test() {
  try {
    const { browser, context, page } = await connectToChrome();
    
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

test();
