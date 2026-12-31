// Requires Playwright and its Chromium browser. Usage: node tests/browser.cjs [screenshots-directory]
const {chromium} = require('playwright');
const {spawn} = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const {once} = require('node:events');
const target = process.argv[2];
async function run() {
  const proc = spawn('python3',['-B',path.join(__dirname, 'preview.py')],{stdio:['ignore','pipe','inherit']});
  let browser;
  try {
    const url = await Promise.race([once(proc.stdout, 'data').then(([s])=>String(s).trim()),
      once(proc,'exit').then(()=>{throw Error('preview failed')})]);
    browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH});
    const page = await browser.newPage({viewport:{width:1180,height:940}});
    const errors = [];
    page.on('pageerror', e=>errors.push(String(e)));
    page.on('console', e=>{if(e.type()==='error')errors.push(e.text())});
    await page.goto(url);
    await page.waitForSelector('#mark:enabled',{timeout:6000});
    assert.equal(await page.textContent('#micro'),'4');
    assert.equal(await page.textContent('#longest'),'5s');
    assert.match(await page.textContent('#reason'), /Au-delà/);
    async function check(name) {
      await page.waitForTimeout(100);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),name);
      if (target) await page.screenshot({path:path.join(target,name+'.png'),fullPage:true});
    }
    await check('desktop');
    if (target) {
      const logo = await browser.newPage({viewport:{width:128,height:128}});
      await logo.setContent(await page.evaluate(()=>document.querySelector('.symbols').outerHTML +
        document.querySelector('.logo').outerHTML));
      await logo.addStyleTag({path:path.join(__dirname,'../sentinel/web/style.css')});
      await logo.addStyleTag({content:
        'body{background:transparent}.logo{display:grid;width:128px;height:128px;border-radius:36px}.logo svg{width:85px;height:85px}'});
      await logo.screenshot({path:path.join(target,'icon.png'),omitBackground:true});
      await logo.close();
    }
    for (const width of [390,320,768,960]) {
      await page.setViewportSize({width,height:844});
      await check('mobile-'+width);
    }
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({colorScheme:'dark'});
    await page.click('#mark');
    await page.waitForSelector('#feedback:not([hidden])');
    assert.match(await page.textContent('#feedback'),/Lag enregistré/);
    await page.waitForSelector('.event.marker[open]');
    await check('marked');
    for (const period of ['3600','86400','300']) {
      const loaded = page.waitForResponse(resp=>resp.url().endsWith('/view/'+period));
      await page.click('[data-span="'+period+'"]');
      const info = await (await loaded).json();
      assert.equal(info.step,Number(period)/300);
    }
    await page.click('[data-kind="marker"]');
    assert.equal(await page.locator('.event').count(),2);
    await page.reload();
    await page.waitForSelector('.event.marker');
    assert.equal(await page.locator('.event.marker').count(),2);
    await page.click('[data-kind="outage"]');
    assert.equal(await page.locator('.event').count(),4);
    assert.deepEqual(errors,[]);
    console.log('OK: desktop, mobile, dark, ingress subpath, periods, markers, filters and reload');
  } finally {
    proc.kill();
    if(browser) await browser.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
