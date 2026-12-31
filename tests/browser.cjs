// Requires Playwright and its Chromium browser. Usage: node tests/browser.cjs [screenshots-directory]
const {chromium} = require('playwright');
const {spawn} = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const {once} = require('node:events');
const target = process.argv[2];
const preview = lang => spawn('python3',['-B',path.join(__dirname, 'preview.py'),'--language',lang],
  {stdio:['ignore','pipe','inherit']});
const address = proc => Promise.race([once(proc.stdout, 'data').then(([s])=>String(s).trim()),
  once(proc,'exit').then(()=>{throw Error('preview failed')})]);

async function englishDefault(browser) {
  const proc = preview('en');
  try {
    const page = await browser.newPage({viewport:{width:320,height:844}});
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
      get() { throw new Error('Storage disabled'); }
    }));
    await page.goto(await address(proc));
    await page.waitForSelector('#mark:enabled');
    assert.equal(await page.title(), 'Sentinel · Network');
    assert.equal(await page.textContent('#reason'), 'Beyond the router');
    await page.click('[data-language="fr"]');
    assert.match(await page.textContent('#reason'), /Au-delà/);
    await page.reload();
    await page.waitForSelector('#mark:enabled');
    assert.equal(await page.title(), 'Sentinel · Network');
    await page.close();
  } finally { proc.kill(); }
}

async function run() {
  const proc = preview('fr');
  let browser;
  try {
    const url = await address(proc);
    browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH});
    const page = await browser.newPage({viewport:{width:1180,height:940},colorScheme:'dark'});
    const errors = [];
    page.on('pageerror', e=>errors.push(String(e)));
    page.on('console', e=>{if(e.type()==='error')errors.push(e.text())});
    await page.goto(url);
    await page.waitForSelector('#mark:enabled',{timeout:6000});
    async function switchTo(lang) {
      const english = lang === 'en';
      const button = page.locator('[data-language="'+lang+'"]');
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('html').getAttribute('lang'),lang);
      assert.equal(await page.title(),english ? 'Sentinel · Network' : 'Sentinel · Réseau');
      assert.equal(await page.getAttribute('#mark','aria-label'),english ? 'Report lag' : 'Je viens de laguer');
      assert.equal(await page.getAttribute('#chart','aria-label'),english ? 'Internet latency history' : 'Historique de la latence Internet');
      assert.equal(await page.textContent('.metrics span'),english ? 'Internet uptime' : 'Disponibilité Internet');
      assert.match(await page.textContent('#availability'),english ? /99\.99/ : /99,99/);
      assert.equal(await page.textContent('.probe b'),english ? 'Router' : 'Box');
      assert.equal(await page.evaluate(()=>date(new Date(2026,11,31).getTime()/1000)),english ? '12/31' : '31/12');
      assert.equal(await page.textContent('.help summary'),english ? 'How to read the dashboard' : 'Comment lire ces mesures ?');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    }
    await page.evaluate(()=>document.fonts.ready);
    assert.deepEqual(await page.evaluate(()=>[...document.fonts].map(f=>f.status)),['loaded','loaded']);
    assert.equal(await page.textContent('#micro'),'4');
    assert.equal(await page.textContent('#longest'),'5s');
    assert.match(await page.textContent('#reason'), /Au-delà/);
    async function check(name) {
      await page.waitForTimeout(100);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),name);
      const failures = await page.evaluate(()=>{
        const issues = [], top = scrollY;
        const large = innerWidth <= 560 ? 12 : 16;
        const control = innerWidth <= 460 ? 8 : 10;
        const groups = [
          ['.metrics article',4,large], ['.panel',3,large], ['#mark',1,control],
          ['.languages',1,control], ['.panel .tabs',2,8], ['.tabs button',8,6],
          ['#feedback:not([hidden])',document.getElementById('feedback').hidden ? 0 : 1,12]
        ];
        for (const [selector,count,cut] of groups) {
          const elements = document.querySelectorAll(selector);
          if (elements.length !== count) issues.push(selector+' count');
          for (const el of elements) {
            el.scrollIntoView({block:'nearest',behavior:'instant'});
            const b = el.getBoundingClientRect();
            const inside = (x,y)=>el.contains(document.elementFromPoint(b.left+x,b.top+y));
            // Both diagonals must cross x+y=cut, measured from opposite corners.
            const symmetric = [0.25,0.5,0.75].every(f=>{
              const x=cut*f,y=cut-x;
              return !inside(x,y-2) && inside(x,y+2) &&
                !inside(b.width-x,b.height-y+2) && inside(b.width-x,b.height-y-2);
            });
            if (!symmetric || !inside(2,b.height-2) || !inside(b.width-2,2))
              issues.push(selector+' corners '+el.className);
            if (el.scrollWidth > el.clientWidth) issues.push(selector+' overflow');
          }
        }
        scrollTo(0,top);
        return issues;
      });
      assert.deepEqual(failures,[],name+' chamfers and fit');
      if (target) await page.screenshot({path:path.join(target,name+'.png'),fullPage:true});
    }
    await check('desktop');
    // Clipped controls need a visible keyboard focus indicator inside the cut.
    for (const selector of ['[data-language="fr"]','[data-language="en"]','#mark','[data-span="300"]']) {
      await page.keyboard.press('Tab');
      assert.ok(await page.locator(selector).evaluate(el=>el.matches(':focus-visible') &&
        getComputedStyle(el,'::before').backgroundColor === getComputedStyle(el).color &&
        getComputedStyle(el,'::after').backgroundColor === getComputedStyle(el).backgroundColor),selector);
    }
    await switchTo('en');
    assert.equal(await page.textContent('#reason'), 'Beyond the router');
    await check('desktop-en');
    await switchTo('fr');
    if (target) {
      const height = await page.locator('.middle').evaluate(e=>e.getBoundingClientRect().bottom+24);
      await page.screenshot({path:path.join(target,'overview.png'),clip:{x:0,y:0,width:1180,height}});
    }
    const dark = await page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
    await page.emulateMedia({colorScheme:'light'});
    await check('desktop-light');
    await switchTo('en');
    await check('desktop-light-en');
    await switchTo('fr');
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
      await switchTo('en');
      await check('mobile-en-'+width);
      await switchTo('fr');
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
    await switchTo('en');
    assert.match(await page.textContent('#feedback'),/Lag recorded at/);
    assert.match(await page.textContent('.event.marker[open]'),/Previous minute/);
    await check('marked-en');
    await switchTo('fr');
    assert.match(await page.textContent('.event.marker[open]'),/Minute précédente/);
    for (const period of ['3600','300','86400']) {
      const loaded = page.waitForResponse(resp=>resp.url().endsWith('/view/'+period));
      await page.click('[data-span="'+period+'"]');
      const info = await (await loaded).json();
      assert.equal(info.step,Number(period)/300);
    }
    await page.click('[data-kind="marker"]');
    assert.equal(await page.locator('.event').count(),2);
    await page.click('.help summary');
    await switchTo('en');
    assert.equal(await page.locator('.help[open] p:visible').count(),4);
    assert.match(await page.textContent('.help'),/two internet targets/);
    assert.equal(await page.locator('.event').count(),2);
    assert.equal(await page.getAttribute('[data-kind=marker]','aria-pressed'),'true');
    assert.equal(await page.getAttribute('[data-span="86400"]','aria-pressed'),'true');
    await page.reload();
    await page.waitForSelector('.event.marker');
    assert.equal(await page.title(), 'Sentinel · Network');
    assert.equal(await page.locator('.event.marker').count(),2);
    await page.click('[data-kind="outage"]');
    assert.equal(await page.locator('.event').count(),4);
    await switchTo('fr');
    assert.equal(await page.evaluate(()=>localStorage.getItem('sentinel.language')),null);
    const invalidResponse = route=>route.fulfill({contentType:'application/json',body:'invalid'});
    await page.route('**/api/view/*',invalidResponse);
    await page.evaluate(()=>refresh());
    assert.match(await page.textContent('#state'),/non actualisées/);
    await switchTo('en');
    assert.equal(await page.textContent('#state'),'Could not refresh data');
    await page.unroute('**/api/view/*');
    await page.evaluate(()=>refresh());
    assert.notEqual(await page.textContent('#state'),'Could not refresh data');
    await page.route('**/api/mark',invalidResponse);
    await page.click('#mark');
    await page.waitForSelector('#feedback.error');
    assert.match(await page.textContent('#feedback'),/Could not confirm/);
    await switchTo('fr');
    assert.match(await page.textContent('#feedback'),/non confirmé/);
    await page.close();
    await englishDefault(browser);
    assert.deepEqual(errors,[]);
    console.log('OK: French and English defaults, live language, reports, open help, filters, stale data and storage');
    console.log('OK: both themes, local fonts, symmetric 45° cuts, 320–1440 px, large readings, ingress subpath, periods, markers, filters and reload');
  } finally {
    proc.kill();
    if(browser) await browser.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
