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
    const page = await browser.newPage({viewport:{width:1180,height:940},colorScheme:'dark'});
    const errors = [];
    page.on('pageerror', e=>errors.push(String(e)));
    page.on('console', e=>{if(e.type()==='error')errors.push(e.text())});
    await page.goto(url);
    await page.waitForSelector('#mark:enabled',{timeout:6000});
    await page.evaluate(()=>document.fonts.ready);
    assert.deepEqual(await page.evaluate(()=>[...document.fonts].map(f=>f.status)),['loaded','loaded']);
    assert.equal(await page.textContent('#micro'),'4');
    assert.equal(await page.textContent('#longest'),'5s');
    assert.match(await page.textContent('#reason'), /Au-delà/);
    async function check(name) {
      await page.waitForTimeout(100);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),name);
      const measurements = await page.evaluate(()=>{
        const cards = [...document.querySelectorAll('.metrics article')];
        return cards.map(card=>{
          const css = getComputedStyle(card);
          const cut = parseFloat(css.getPropertyValue('--cut'));
          const bounds = card.getBoundingClientRect();
          const inside = (x,y)=>card.contains(document.elementFromPoint(bounds.left+x,bounds.top+y));
          // On both diagonals the change from outside to inside must occur at x+y=cut.
          const symmetric = [0.25,0.5,0.75].every(f=>{
            const x=cut*f,y=cut-x;
            return !inside(x,y-2) && inside(x,y+2) &&
              !inside(bounds.width-x,bounds.height-y+2) && inside(bounds.width-x,bounds.height-y-2);
          });
          return {cut, symmetric, square:inside(2,bounds.height-2)&&inside(bounds.width-2,2),
                  fits:card.scrollWidth <= card.clientWidth};
        });
      });
      assert.deepEqual(measurements,Array(4).fill({cut:page.viewportSize().width<=560?12:16,
        symmetric:true,square:true,fits:true}),name+' chamfers');
      if (target) await page.screenshot({path:path.join(target,name+'.png'),fullPage:true});
    }
    await check('desktop');
    if (target) {
      const height = await page.locator('.middle').evaluate(e=>e.getBoundingClientRect().bottom+24);
      await page.screenshot({path:path.join(target,'overview.png'),clip:{x:0,y:0,width:1180,height}});
    }
    const dark = await page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
    await page.emulateMedia({colorScheme:'light'});
    await check('desktop-light');
    assert.notEqual(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),dark);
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
    for (const width of [390,320,768,820,960,1440]) {
      await page.setViewportSize({width,height:844});
      await check('mobile-'+width);
      assert.ok(await page.evaluate(()=>{
        // Test the longest formatted durations and largest readings at each width.
        try {
          for (const value of [3599,86399]) {
            incidentDuration(value);
            metric('micro',fmt(43200));
            metric('mean',fmt(799.9),'ms');
            metric('availability','99,99','%');
            if ([...document.querySelectorAll('.metrics strong')].some(el=>el.scrollWidth>el.clientWidth+1)) return false;
          }
          return true;
        } finally { render(); }
      }),'large readings at '+width);
    }
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({colorScheme:'dark'});
    await check('mobile-dark');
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
    console.log('OK: both themes, local fonts, symmetric 45° cuts, 320–1440 px, large readings, ingress subpath, periods, markers, filters and reload');
  } finally {
    proc.kill();
    if(browser) await browser.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
