// Serve the built game locally and keep both the clock and clipboard under test control.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const url = 'https://1444.test/';
const key = '1444.silhouettes.v1';
const errors = [];
const target = page => page.evaluate(() => window.gameRound.target.tag);
const misses = tag => ['POR','CAS','BUR','BYZ','MNG','ENG','ZNI'].filter(t => t !== tag).slice(0,6);

async function open(browser, {daily = false, mobile = false, blocked = false} = {}) {
  const context = await browser.newContext({
    locale:'ru-RU', reducedMotion:'reduce', serviceWorkers:'block',
    timezoneId:mobile ? 'Pacific/Kiritimati' : 'America/Los_Angeles',
    isMobile:mobile, hasTouch:mobile, viewport:mobile ? {width:320,height:680} : {width:1366,height:768},
  });
  const page = await context.newPage();
  context.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message));
  await page.context().route('**/*', route => {
    const req = route.request();
    if (req.url() === url && req.resourceType() === 'document') {
      return route.fulfill({path:path.resolve(__dirname, '../game.html')});
    }
    errors.push(req.url());
    return route.abort();
  });
  await page.addInitScript(({blocked, denyCopy}) => {
    if (blocked) Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage blocked', 'SecurityError') },
    });
    Object.defineProperty(navigator, 'clipboard', {value:{
      async writeText(text) {
        if (denyCopy) throw new DOMException('Clipboard blocked', 'NotAllowedError');
        window.copied = text;
      },
    }});
  }, {blocked, denyCopy:mobile});
  await page.clock.install({time:new Date('2027-12-31T23:59:00Z')});
  await page.clock.pauseAt(new Date('2027-12-31T23:59:55Z'));
  await page.goto(url + (daily ? '#daily' : ''));
  assert.deepEqual(errors, []);
  assert.equal(await page.getAttribute('html','lang'), 'en', 'English first, including on ru-RU devices');
  assert.equal(await page.getAttribute('#game','data-mode'), 'daily');
  assert.deepEqual(await page.locator('#modes button').allTextContents(), ['Daily puzzle','Free play']);
  const [left, right] = await page.locator('#modes button').evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().toJSON()));
  assert(left.width > 0 && right.width > 0 && left.right <= right.left, 'Daily puzzle must be visible to the left of Free play');
  return page;
}

async function submit(page, tag) {
  await page.fill('#guess', tag);
  await page.press('#guess', 'Enter');
}

async function check(page, mode, tag, guesses = [], status = 'playing') {
  assert.deepEqual(errors, []);
  assert.equal(await target(page), tag);
  for (const name of ['free','daily']) {
    assert.equal(await page.getAttribute('#'+name+'Mode','aria-pressed'), String(mode === name));
  }
  assert.equal(await page.getAttribute('#game','data-status'), status);
  assert.deepEqual(await page.locator('#history li').evaluateAll(rows => rows.map(r => r.dataset.tag)), guesses);
  assert.equal(await page.isVisible('#guess'), status === 'playing');
  assert.equal(await page.isVisible('#next'), mode === 'free' && status !== 'playing');
  assert.equal(await page.isVisible('#share'), mode === 'daily' && status !== 'playing');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Horizontal overflow');
}

async function share(page, score, fallback = false) {
  await page.click('#share');
  const box = page.locator('textarea#shareText[readonly]');
  if (fallback) await box.waitFor();
  else assert(!await page.isVisible('#shareText'));
  const text = fallback ? await box.inputValue() : await page.evaluate(() => window.copied);
  assert.match(text, /2027-12-31/);
  const percentages = await page.locator('#history .score').allTextContents();
  const tiles = percentages.map(value => {
    const percent = parseInt(value, 10);
    return percent === 100 ? '✅' : percent >= 75 ? '🟩' : percent >= 50 ? '🟢' : percent >= 25 ? '🟨' : '🟧';
  });
  assert.equal(text.split('\n')[1], tiles.join('') + '⬜'.repeat(6 - tiles.length) + ' ' + score + '/6');
  assert(text.includes('https://1444eu.com/#daily'));
  const country = await page.evaluate(() => window.gameRound.target);
  for (const spoiler of [country.tag, ...Object.values(country.names), ...Object.values(country.capital.names)]) {
    assert(!text.includes(spoiler), 'Shared answer: ' + spoiler);
  }
}

async function winAndRollover(browser) {
  const page = await open(browser);
  const today = await target(page);
  await check(page, 'daily', today);
  await page.click('#freeMode');
  const free = await target(page), guess = misses(free)[0];
  await check(page, 'free', free);
  await submit(page, guess);
  await page.click('#dailyMode');
  await check(page, 'daily', today);
  assert.equal(await page.innerText('#countdown'), '00:00:05');
  await submit(page, today);
  await check(page, 'daily', today, [today], 'won');
  await share(page, '1');
  await page.click('#freeMode');
  assert.equal(new URL(page.url()).hash, '#free');
  await page.reload();
  await check(page, 'free', free, [guess]);
  // Even an old saved mode preference must not redirect a fresh visit to the root.
  await page.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({...data, mode:'free'}));
  }, key);
  await page.goto('about:blank');
  await page.goto(url);
  await check(page, 'daily', today, [today], 'won');
  await page.click('#freeMode');
  await check(page, 'free', free, [guess]);
  await page.click('#dailyMode');
  await page.reload();
  await check(page, 'daily', today, [today], 'won');
  if (await page.isEnabled('#dailyMode')) await page.click('#dailyMode');
  await page.clock.runFor(2000);
  await check(page, 'daily', today, [today], 'won');
  assert.equal(await page.innerText('#countdown'), '00:00:03');
  await page.clock.runFor(5000);
  assert.equal(await page.innerText('#countdown'), '23:59:58');
  const tomorrow = await target(page);
  assert.notEqual(tomorrow, today);
  await check(page, 'daily', tomorrow);
  await page.reload();
  await check(page, 'daily', tomorrow);
  await page.click('#freeMode');
  await check(page, 'free', free, [guess]);
  await submit(page, free);
  await check(page, 'free', free, [guess,free], 'won');
  await page.click('#next');
  assert.notEqual(await target(page), free);
  await page.close();
  return {today, tomorrow};
}

async function mobileLoss(browser, today) {
  const page = await open(browser, {mobile:true});
  const six = misses(today);
  await check(page, 'daily', today);
  await submit(page, six[0]);
  await page.tap('#lang');
  assert.equal(await page.innerText('#dailyMode'), 'Страна дня');
  await page.reload();
  assert.equal(await page.getAttribute('html','lang'), 'ru');
  assert.equal(await page.innerText('#freeMode'), 'Свободная игра');
  await check(page, 'daily', today, [six[0]]);
  await page.tap('#lang');
  await page.reload();
  assert.equal(await page.getAttribute('html','lang'), 'en');
  assert.equal(await page.innerText('#dailyMode'), 'Daily puzzle');
  await check(page, 'daily', today, [six[0]]);
  for (const tag of six.slice(1)) await submit(page, tag);
  await page.reload();
  await check(page, 'daily', today, six, 'lost');
  await share(page, 'X', true);
  await check(page, 'daily', today, six, 'lost');
  await page.tap('#freeMode');
  assert(!await page.isVisible('#shareText'));
  await page.tap('#dailyMode');
  await check(page, 'daily', today, six, 'lost');
  await page.close();
}

async function noStorage(browser, today, tomorrow) {
  const page = await open(browser, {daily:true, blocked:true});
  assert(await page.isVisible('#storageWarning'));
  const guess = misses(today)[0];
  await submit(page, guess);
  await page.click('#freeMode');
  const free = await target(page);
  await submit(page, free);
  await page.click('#dailyMode');
  await check(page, 'daily', today, [guess]);
  await submit(page, today);
  await check(page, 'daily', today, [guess,today], 'won');
  await page.click('#freeMode');
  await page.clock.runFor(7000);
  await check(page, 'free', free, [free], 'won');
  await page.click('#dailyMode');
  await check(page, 'daily', tomorrow);
  await page.close();
}

async function migrationAndTabs(browser, today) {
  const page = await open(browser);
  await page.click('#freeMode');
  const free = await target(page), guess = misses(free)[0];
  await submit(page, guess);
  await page.click('#theme');
  await page.click('#lang');
  // Simulate the previous release, then follow a daily link as the first visit.
  const colors = await page.evaluate(key => {
    const {catalog,target,guesses,colors,lang,light} = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key,JSON.stringify({catalog,target,guesses,colors,lang,light}));
    return colors;
  }, key);
  await page.goto('about:blank');
  await page.goto(url+'#daily');
  await check(page, 'daily', today);
  assert.equal(await page.getAttribute('html','class'), 'light');
  assert.equal(await page.getAttribute('html','lang'), 'ru');
  const other = await page.context().newPage();
  await other.goto(url+'#daily');
  const wrong = misses(today)[0];
  await submit(page, wrong);
  await other.waitForFunction(()=>window.gameRound.guesses.length===1);
  await check(other, 'daily', today, [wrong]);
  await submit(other, today);
  await page.waitForFunction(()=>window.gameRound.status==='won');
  await check(page, 'daily', today, [wrong,today], 'won');
  await other.close();
  await page.click('#backToFree');
  await check(page, 'free', free, [guess]);
  assert.deepEqual(await page.evaluate(()=>[
    document.documentElement.style.getPropertyValue('--paint'),
    document.querySelector('.dot').style.getPropertyValue('--dot')
  ]), colors);
  // A valid but wrong puzzle must not be accepted as today's completed game.
  await page.evaluate(({key,wrong})=>{
    const data = JSON.parse(localStorage.getItem(key));
    data.daily.target = wrong;
    data.daily.guesses = [wrong];
    data.daily.colors = data.daily.colors.slice(0,1);
    localStorage.setItem(key,JSON.stringify(data));
  }, {key,wrong});
  await page.click('#dailyMode');
  await check(page, 'daily', today);
  await page.click('#freeMode');
  await check(page, 'free', free, [guess]);
  await page.close();
}

async function backgroundRollover(browser, tomorrow) {
  const daily = await open(browser, {daily:true});
  const free = await daily.context().newPage();
  await free.goto(url+'#free');
  const tag = await target(free);
  await free.click('#lang');
  await free.click('#theme');
  await submit(free,tag);
  await daily.clock.runFor(7000);
  await check(daily, 'daily', tomorrow);
  await free.goto('about:blank');
  await free.goto(url);
  await check(free, 'daily', tomorrow);
  assert.equal(await free.getAttribute('html','lang'), 'ru');
  assert.equal(await free.getAttribute('html','class'), 'light');
  await free.click('#freeMode');
  await check(free, 'free', tag, [tag], 'won');
  await daily.click('#freeMode');
  await free.click('#next');
  const next = await target(free);
  await daily.waitForFunction(tag=>window.gameRound.target.tag===tag, next);
  await submit(free,next);
  await daily.click('#theme');
  await free.reload();
  await check(free, 'free', next, [next], 'won');
  await daily.context().close();
}

async function preview(browser) {
  const page = await open(browser, {daily:true});
  // Use a past puzzle so the sample cannot spoil today's answer.
  await page.clock.setFixedTime(new Date('2026-10-31T12:34:56Z'));
  await page.reload();
  await page.click('#lang');
  const tag = await target(page);
  await submit(page,'POR');
  await submit(page,tag);
  await check(page, 'daily', tag, ['POR',tag], 'won');
  await page.evaluate(()=>{ document.activeElement.blur(); window.scrollTo(0,0) });
  await page.screenshot({path:path.resolve(__dirname,'../game-daily.png'), fullPage:true});
  await page.close();
}

(async () => {
  const browser = await chromium.launch({channel:process.env.GALLERY_TEST_CHANNEL||'chrome', headless:true});
  try {
    const {today, tomorrow} = await winAndRollover(browser);
    await mobileLoss(browser, today);
    await noStorage(browser, today, tomorrow);
    await migrationAndTabs(browser, today);
    await backgroundRollover(browser, tomorrow);
    if (process.argv.includes('--preview')) await preview(browser);
    assert.deepEqual(errors, []);
    console.log('PASS daily default, mode order, EN/RU persistence, UTC rollover, time zones, migration, tabs, sharing, 320px, blocked storage');
  } finally { await browser.close() }
})().catch(err => { console.error(err); process.exitCode = 1 });
