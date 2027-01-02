// Run with Node and Playwright installed. No server, network or changes to game data.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { countries } = require('../countries.json');

const gameURL = pathToFileURL(path.resolve(__dirname, '../game-10.html')).href;
const byTag = new Map(countries.map(country => [country.tag, country]));
const wrong = target => countries.filter(c => c.tag !== target.tag);

async function exercise(browser, mobile) {
  const context = await browser.newContext({
    locale: 'ru-RU', reducedMotion: 'reduce', offline: true,
    viewport: mobile ? { width: 360, height: 740 } : { width: 1366, height: 768 },
    isMobile: mobile, hasTouch: mobile,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const input = page.locator('#guess');
  const click = selector => mobile ? page.tap(selector) : page.click(selector);
  const current = async () => byTag.get(await page.evaluate(() => window.gameRound.target.tag));

  async function check(target, guesses, status = 'playing') {
    const opened = status === 'playing' ? Math.min(4, guesses.length) : 4;
    const state = await page.evaluate(() => ({
      tag: window.gameRound.target.tag,
      status: document.querySelector('#game').dataset.status,
      guesses: Array.from(document.querySelectorAll('#history .attempt'), el => el.dataset.tag),
      hints: Array.from(document.querySelectorAll('#hints .hint'), el => el.dataset.open),
    }));
    assert.deepEqual(state, {
      tag: target.tag, status, guesses: guesses.map(c => c.tag),
      hints: Array.from({ length: 4 }, (_, i) => String(i < opened)),
    });
    assert.equal(await page.isVisible('#next'), status !== 'playing');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
           'Game overflows the viewport');
    const feedback = await page.evaluate(() => window.gameRound.guesses.map(
      ({ km, direction, proximity }) => ({ km, direction, proximity })));
    assert.deepEqual(feedback, guesses.map(c => target.from_guesses[c.tag]));
    assert.deepEqual(errors, []);
  }

  async function submit(country, lang = 'ru') {
    await input.fill(country.names[lang]);
    await click('#submit');
  }

  async function next(previous) {
    await click('#next');
    const target = await current();
    assert.notEqual(target.tag, previous.tag);
    await check(target, []);
    assert.equal(await input.inputValue(), '');
    return target;
  }

  async function reject(text, target, guesses) {
    await input.fill(text);
    await input.press('Enter');
    await check(target, guesses);
    assert((await page.locator('#feedback').innerText()).trim(), 'Missing validation message');
  }

  async function checkAutocomplete() {
    const list = page.locator('#suggestions');
    async function closed() {
      assert.equal(await list.isVisible(), false);
      assert.equal(await input.getAttribute('aria-expanded'), 'false');
    }
    await click('#guess');
    await closed();
    await input.press('ArrowDown');
    await closed();
    for (const query of ['   ', '1444']) {
      await input.fill(query);
      await closed();
    }

    for (const lang of ['ru', 'en']) {
      assert.equal(await page.locator('html').getAttribute('lang'), lang);
      await input.fill('G');
      assert(await list.isVisible());
      const options = await list.locator('[role=option]').allInnerTexts();
      const labels = options.map(s => s.replace(/\s+/g, ''));
      assert.deepEqual(labels, lang === 'ru'
        ? ['ГенуяGenoa', 'ПортугалияPortugal']
        : ['Genoa', 'Portugal']);
      if (lang === 'en') assert.doesNotMatch(await list.innerText(), /\p{Script=Cyrillic}/u);
      await input.fill('');
      await closed();
      await click('#lang');
    }
    assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
  }

  try {
    await page.goto(gameURL);
    await page.waitForFunction(() => window.gameRound?.target?.tag);
    assert.equal(await page.getAttribute('html','lang'), 'en');
    assert.equal(await page.getAttribute('#game','data-mode'), 'free');
    assert(!await page.isVisible('#modes'));
    await click('#lang');
    let target = await current();
    await check(target, []);
    await checkAutocomplete();
    await check(target, []);
    await reject('Нет такой страны 987', target, []);
    await input.fill(target.names.ru.slice(0, 3));
    const option = page.locator('#suggestions [role=option]').filter({ hasText: target.names.ru }).first();
    await option.waitFor({ state: 'visible' });
    await check(target, []); // Partial input cannot spend an attempt.
    if (mobile) await option.tap(); else await option.click();
    if (await page.getAttribute('#game', 'data-status') === 'playing') await click('#submit');
    await check(target, [target], 'won');

    target = await next(target);
    const five = wrong(target).slice(0, 5);
    await submit(five[0]);
    await check(target, five.slice(0, 1));
    await reject(five[0].names.en, target, five.slice(0, 1));
    await click('#lang');
    await check(target, five.slice(0, 1));
    const first = page.locator('#history .attempt').first();
    assert((await first.innerText()).toLowerCase().includes(five[0].names.en.toLowerCase()));
    for (let i = 1; i < five.length; i++) {
      await submit(five[i], 'en');
      await check(target, five.slice(0, i + 1));
    }
    await submit(target, 'en');
    await check(target, [...five, target], 'won');

    target = await next(target);
    await click('#lang');
    const six = wrong(target).slice(0, 6);
    for (let i = 0; i < six.length; i++) {
      await submit(six[i]);
      await check(target, six.slice(0, i + 1), i === 5 ? 'lost' : 'playing');
    }
    assert((await page.locator('#game').innerText()).toLowerCase().includes(target.names.ru.toLowerCase()),
           'Loss must reveal the answer');
    await next(target);
    console.log('PASS:', mobile ? 'mobile' : 'desktop', 'autocomplete, first/last win, loss, resets, hints, validation, RU/EN');
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.GALLERY_TEST_CHANNEL || 'chrome', headless: true });
  try {
    await exercise(browser, false);
    await exercise(browser, true);
  } finally {
    await browser.close();
  }
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
