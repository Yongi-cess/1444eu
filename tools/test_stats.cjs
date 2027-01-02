// Exercise the compiled page, including UTC rollovers, tab sync and blocked storage.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');

const url = 'https://1444.test/';
const errors = [];
const target = page => page.evaluate(() => window.gameRound.target.tag);
const misses = tag => ['POR','CAS','BUR','BYZ','MNG','ENG','ZNI'].filter(t => t !== tag).slice(0,6);
const empty = [0,0,'0%',0,0];
const secondTry = [1,1,'100%',1,1];

async function open(browser, mobile = false) {
  const context = await browser.newContext({
    locale:'ru-RU', timezoneId:'Pacific/Kiritimati', reducedMotion:'reduce', serviceWorkers:'block',
    isMobile:mobile, hasTouch:mobile, viewport:mobile ? {width:320,height:680} : {width:1366,height:768}
  });
  context.setDefaultTimeout(5000);
  context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
  await context.route('**/*', route => {
    const request = route.request();
    if (request.url() === url && request.resourceType() === 'document') {
      return route.fulfill({path:path.resolve(__dirname, '../game.html')});
    }
    errors.push(request.url());
    return route.abort();
  });
  if (mobile) await context.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Storage blocked', 'SecurityError') }
  }));
  const page = await context.newPage();
  await page.clock.install({time:new Date('2027-12-31T23:59:00Z')});
  await page.clock.pauseAt(new Date('2027-12-31T23:59:55Z'));
  await page.goto(url);
  return page;
}

async function guess(page, tag) {
  await page.fill('#guess', tag);
  await page.press('#guess', 'Enter');
}

async function check(page, mode, totals, bins = []) {
  if (!await page.isVisible('#stats')) await page.click('#openStats');
  assert.equal(await page.getAttribute('#stats'+mode,'aria-pressed'), 'true');
  const values = await page.locator('#stats dd').allTextContents();
  assert.deepEqual(values.map(v => v.replace(/\s/g,'')), totals.map(String));
  assert.equal(await page.isVisible('#statsEmpty'), !bins.length);
  assert.equal(await page.isVisible('#distribution'), !!bins.length);
  if (bins.length) {
    assert.deepEqual((await page.locator('#distribution li strong').allTextContents()).map(Number), bins);
  }
  assert(await page.locator('#stats').evaluate(d => d.scrollWidth <= d.clientWidth + 1
    && document.documentElement.scrollWidth <= innerWidth + 1), 'Statistics overflow');
  assert.deepEqual(errors, []);
}

async function persisted(browser) {
  const page = await open(browser);
  const daily = await target(page);
  await guess(page, misses(daily)[0]);
  await check(page, 'Daily', empty);
  const other = await page.context().newPage();
  await other.goto(url);
  await guess(other, daily);
  await page.waitForFunction(() => window.gameRound.status === 'won');
  assert(await page.isVisible('#stats'));
  await check(page, 'Daily', secondTry, [0,1,0,0,0,0]);
  await other.close();
  await page.reload();
  await check(page, 'Daily', secondTry, [0,1,0,0,0,0]);
  await page.click('#statsFree');
  await check(page, 'Free', empty);
  await page.click('#stats .close');
  assert.equal(await page.getAttribute('#game','data-mode'), 'daily');

  await page.click('#freeMode');
  await guess(page, await target(page));
  await page.click('#next');
  for (const tag of misses(await target(page))) await guess(page, tag);
  await page.reload();
  await check(page, 'Free', [2,1,'50%',0,1], [1,0,0,0,0,0]);
  await page.click('#statsDaily');
  await check(page, 'Daily', secondTry, [0,1,0,0,0,0]);
  await page.click('#stats .close');
  assert.equal(await page.getAttribute('#game','data-mode'), 'free');

  await page.click('#dailyMode');
  await page.clock.runFor(6000);
  await check(page, 'Daily', secondTry, [0,1,0,0,0,0]);
  await page.keyboard.press('Escape');
  await guess(page, await target(page));
  await check(page, 'Daily', [2,2,'100%',2,2], [1,1,0,0,0,0]);
  await page.clock.fastForward(2 * 86400000);
  assert(await page.isVisible('#stats'));
  await check(page, 'Daily', [2,2,'100%',0,2], [1,1,0,0,0,0]);
  await page.context().close();
}

async function mobileWithoutStorage(browser) {
  const page = await open(browser, true);
  await page.tap('#lang');
  assert(await page.isVisible('#storageWarning'));
  for (const tag of misses(await target(page))) await guess(page, tag);
  await check(page, 'Daily', [1,0,'0%',0,0]);
  await page.tap('#stats .close');
  await page.tap('#freeMode');
  const free = await target(page);
  await guess(page, misses(free)[0]);
  await guess(page, free);
  await check(page, 'Free', secondTry, [0,1,0,0,0,0]);
  await page.tap('#statsDaily');
  await check(page, 'Daily', [1,0,'0%',0,0]);
  await page.reload();
  await check(page, 'Free', empty);
  await page.context().close();
}

async function previousRelease(browser) {
  const page = await open(browser);
  await guess(page, await target(page));
  await page.click('#freeMode');
  const free = await target(page);
  await guess(page, misses(free)[0]);
  // The old release kept the completed daily puzzle and the unfinished free
  // round, but had no reliable history of games or free-round identifier.
  await page.evaluate(() => {
    const key = '1444.silhouettes.v1';
    const saved = JSON.parse(localStorage.getItem(key));
    delete saved.stats;
    delete saved.freeId;
    localStorage.setItem(key,JSON.stringify({...saved, mode:'free', lang:'ru'}));
  });
  await page.goto('about:blank');
  await page.goto(url);
  assert.equal(await page.getAttribute('html','lang'), 'ru');
  assert.equal(await page.getAttribute('#game','data-status'), 'won');
  await check(page, 'Daily', empty);
  await page.keyboard.press('Escape');
  await page.click('#freeMode');
  await guess(page, free);
  await page.reload();
  await check(page, 'Free', secondTry, [0,1,0,0,0,0]);
  await page.context().close();
}

async function preview(browser) {
  const page = await open(browser);
  // Example scores in a disposable browser profile, without storing any answers.
  await page.evaluate(scores => {
    const key = '1444.silhouettes.v1';
    const data = JSON.parse(localStorage.getItem(key));
    scores.forEach((value,i) => {
      data.stats = Stats1444.record(data.stats,'daily',{
        day:'2027-12-'+String(i+1).padStart(2,'0'), status:value?'won':'lost', attempts:value||6
      });
    });
    localStorage.setItem(key,JSON.stringify(data));
  }, [0,2,4,0,1,3,2,5,4,3,3,2,6,0,3,4,3,3,2,5,3,4,0,4,6,2,3,5,3,2,4]);
  for (const mobile of [false,true]) {
    if (mobile) {
      await page.setViewportSize({width:375,height:760});
      await page.click('#lang');
      await page.click('#theme');
    }
    await page.click('#openStats');
    await page.evaluate(() => document.activeElement.blur());
    await page.locator('#stats').screenshot({
      path:path.resolve(__dirname, mobile?'../game-stats-mobile.png':'../game-stats.png')
    });
    await page.click('#stats .close');
  }
  await page.context().close();
}

(async () => {
  const browser = await chromium.launch({channel:process.env.GALLERY_TEST_CHANNEL||'chrome', headless:true});
  try {
    await persisted(browser);
    await mobileWithoutStorage(browser);
    await previousRelease(browser);
    if (process.argv.includes('--preview')) await preview(browser);
    console.log('PASS statistics, streaks, UTC gap, mode isolation, restoration, tabs, 320px, blocked storage');
  } finally { await browser.close() }
})().catch(err => { console.error(err); process.exitCode = 1 });
