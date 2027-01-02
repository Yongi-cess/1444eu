// Offline desktop and touch checks. Pass --preview only to refresh the README images.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { countries, rules } = require('../gallery-all/countries.json');
const root = path.resolve(__dirname, '..');
const byTag = new Map(countries.map(c => [c.tag, c]));
const directions = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];

// Pin just the next draw, keeping the normal palette and round implementation.
function nextDraw(value) {
  const random = Math.random;
  Math.random = () => { Math.random = random; return value };
}
function draw(tag, previous) {
  const pool = countries.filter(c => c.tag !== previous);
  const index = pool.findIndex(c => c.tag === tag);
  assert(index >= 0);
  return (index + 0.5) / pool.length;
}

async function exercise(browser, mobile) {
  const page = await browser.newPage({
    locale:'ru-RU', offline:true, isMobile:mobile, hasTouch:mobile, reducedMotion:'reduce',
    viewport: mobile ? {width:390, height:844} : {width:1440, height:935},
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()) });
  page.setDefaultTimeout(5000);
  const input = page.locator('#guess');
  const options = page.locator('#suggestions [role=option]');
  const click = el => mobile ? el.tap() : el.click();
  const press = sel => click(page.locator(sel));
  const submit = async text => { await input.fill(text); await input.press('Enter') };
  const paint = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--paint'));
  async function check(tag, guesses, status = 'playing') {
    const goal = byTag.get(tag);
    const state = await page.evaluate(() => ({
      tag: window.gameRound.target.tag,
      lang: document.documentElement.lang,
      status: document.querySelector('#game').dataset.status,
      hints: [...document.querySelectorAll('.hint strong')].map(e => e.textContent),
      attempts: [...document.querySelectorAll('#history li')].map(e => ({
        tag: e.dataset.tag,
        name: e.querySelector('.country').textContent.trim(),
        km: Number(e.querySelector('.dist').textContent.replace(/\D/g, '')),
        pct: e.querySelector('.score span').textContent,
        band: e.querySelector('.score').dataset.band,
        arrow: e.querySelector('.direction svg').style.transform,
        color: e.querySelector('.dot').style.getPropertyValue('--dot'),
      })),
      overflow: Math.max(document.documentElement.scrollWidth - innerWidth,
        ...[...document.querySelectorAll('.row,.country,.hint,#result')].map(e => e.scrollWidth - e.clientWidth)),
    }));
    assert.deepEqual(errors, []);
    assert.doesNotMatch(await page.innerText('#game'), /≈|приблизительн|approximate/i);
    assert.equal(state.tag, tag);
    assert.equal(state.status, status);
    assert(state.overflow <= 1, 'Horizontal overflow: ' + state.overflow);
    const lang = state.lang;
    const opened = status === 'playing' ? Math.min(4, guesses.length) : 4;
    assert.equal(state.hints.length, opened);
    if (opened > 0) assert.equal(state.hints[0], rules.size_labels[goal.size][lang]);
    if (opened > 1) assert.equal(parseInt(state.hints[1]), goal.letters[lang].length);
    if (opened > 2) assert.equal(state.hints[2], goal.neighbors.map(c => c.names[lang]).join(', '));
    if (opened > 3) assert(state.hints[3].startsWith(goal.letters[lang].initial));
    assert.deepEqual(state.attempts.map(a => a.tag), guesses);
    const targetPaint = await paint();
    const colors = new Set([targetPaint]);
    for (const a of state.attempts) {
      const f = goal.from_guesses[a.tag];
      assert.equal(a.name, byTag.get(a.tag).names[lang]);
      assert.equal(a.km, f.km);
      assert.equal(a.pct, f.proximity + '%');
      assert.equal(a.band, String(Math.min(3, Math.floor(f.proximity / 25))));
      assert.equal(a.arrow, f.direction ? 'rotate(' + directions.indexOf(f.direction)*45 + 'deg)' : '');
      assert.match(a.color, /^#[a-f\d]{6}$/i);
      if (a.tag === tag) assert.equal(a.color, targetPaint);
      else assert(!colors.has(a.color));
      colors.add(a.color);
    }
    assert.equal(await page.isVisible('#next'), status !== 'playing');
    if (status !== 'playing') {
      const summary = await page.textContent('#summary');
      assert(summary.includes(goal.names[lang]) && summary.includes(goal.capital.names[lang]));
    }
  }
  async function next(tag) {
    const previous = await page.evaluate(() => window.gameRound.target.tag);
    await page.evaluate(nextDraw, draw(tag, previous));
    await press('#next');
    assert.equal(await input.inputValue(), '');
    await check(tag, []);
  }

  await page.addInitScript(nextDraw, draw('MNG'));
  await page.goto(pathToFileURL(path.join(root, 'game.html')).href + '#free');
  assert.equal(await page.getAttribute('#game','data-mode'), 'free');
  assert.equal(await page.getAttribute('html','lang'), 'en');
  await press('#lang');
  await check('MNG', []);
  const color = await paint();
  assert.match(color, /^#[a-f\d]{6}$/i);
  await press('#help');
  assert.match(await page.textContent('#intro'), /665/);
  assert.match(await page.textContent('#version'), /1\.37/);
  assert.equal(await page.locator('#steps li').count(), 4);
  assert.match(await page.innerText('#rules'), /Меркатора/);
  assert.doesNotMatch(await page.innerText('#rules'), /≈|приблизительн/);
  await press('#rules .roundBtn');
  await press('#theme');
  assert.equal(await page.getAttribute('html','class'), 'light');
  await press('#theme');
  assert.equal(await paint(), color);
  await press('#guess');
  for (const q of ['', '1444', '  ']) {
    await input.fill(q);
    await input.press('ArrowDown');
    assert(!await page.isVisible('#suggestions'));
  }
  for (const lang of ['ru', 'en']) {
    assert.equal(await page.getAttribute('html','lang'), lang);
    await input.fill('G');
    const visible = await options.allTextContents();
    assert(visible.length > 2);
    const allowed = countries.filter(c => /g/i.test(c.names.en.normalize('NFD'))).map(c =>
      (lang === 'ru' ? c.names.ru : '') + c.names.en);
    for (const label of visible) assert(allowed.includes(label), 'Unexpected suggestion: ' + label);
    await input.press('Escape');
    await input.fill('');
    await press('#lang');
  }
  await submit('Нет такой страны 987');
  await check('MNG', []);
  await input.fill('моск');
  await click(options.filter({hasText:'Muscovy'}));
  await press('#submit');
  await check('MNG', ['MOS']);
  await submit('Muscovy');
  await check('MNG', ['MOS']);
  await submit('KOR');
  await check('MNG', ['MOS','KOR']);
  if (process.argv.includes('--preview')) {
    await input.blur();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (mobile) await page.waitForTimeout(350); // Let the browser's tap highlight fade.
    await page.screenshot({path:path.join(root, mobile?'game-mobile.png':'game-preview.png'), fullPage:true});
  }
  await press('#openMap');
  await press('#more');
  assert.equal(await page.textContent('#fit'), '200%');
  await press('#zoom .close');
  if (mobile) await page.setViewportSize({width:320, height:700});
  await input.fill('Аттигни');
  assert(await page.locator('#suggestions').evaluate(e => e.scrollWidth <= e.clientWidth + 1));
  await click(options.filter({hasText:'Attigneenongnahac'}));
  await press('#submit');
  await check('MNG', ['MOS','KOR','AGG']);
  await press('#lang');
  await check('MNG', ['MOS','KOR','AGG']);
  assert.equal(await paint(), color);
  await submit('ZNI');
  await submit('Lubeck');
  await submit('Ming');
  await check('MNG', ['MOS','KOR','AGG','ZNI','HSA','MNG'], 'won');

  await next('AGQ');
  for (const name of ['LAU','Lau','SUS','Sus','Munster','Münster']) await submit(name);
  await check('AGQ', ['LAU','LAI','SUS','SOS','MCM','MUN'], 'lost');
  await next('MUN');
  await input.fill('Munster');
  await click(options.filter({hasText:'Münster'}));
  await press('#lang');
  assert.equal(await input.inputValue(), 'Мюнстер');
  await press('#lang');
  await press('#submit');
  await check('MUN', ['MUN'], 'won');
  await next('AGG');
  await input.fill('Attignee');
  await input.press('ArrowDown');
  await input.press('Enter');
  await check('AGG', ['AGG'], 'won');
  await next('PHA');
  await submit('U');
  await check('PHA', ['PHA'], 'won');
  assert.equal(await page.locator('.hint strong').nth(1).textContent(), '1 letter');
  await press('#lang');
  await check('PHA', ['PHA'], 'won');
  assert.equal(await page.locator('.hint strong').nth(1).textContent(), '1 буква');
  await next('INN');
  await submit('Мин');
  await check('INN', ['MNG']);
  const first = page.locator('#history li').first();
  assert.equal(await first.locator('.direction').getAttribute('aria-label'), 'Запад');
  assert.equal((await first.locator('.dist').innerText()).replace(/\s/g,''), '21018км');
  assert.equal(await first.locator('.score').innerText(), '0%');
  if (!mobile && process.argv.includes('--preview')) {
    await input.blur();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('#game').screenshot({path:path.join(root, 'game-mercator.png')});
  }
  await page.reload();
  await check('INN', ['MNG']);
  await press('#lang');
  await check('INN', ['MNG']);
  assert.equal(await first.locator('.direction').getAttribute('aria-label'), 'West');

  await submit('INN');
  await press('#lang');
  await next('HWK');
  const guesses = ['HTK','TIM','SWE','CCQ','ZNI','HWK'];
  for (const tag of guesses) await submit(tag);
  await check('HWK', guesses, 'won');
  assert.equal(await first.locator('.direction').getAttribute('aria-label'), 'Запад');
  assert.equal((await first.locator('.dist').innerText()).replace(/\s/g,''), '24362км');
  assert.equal(await first.locator('.score').innerText(), '0%');
  if (!mobile && process.argv.includes('--preview')) {
    await page.locator('#log').screenshot({path:path.join(root, 'game-proximity.png')});
  }
  for (const light of [false, true]) {
    if (light) await press('#theme');
    assert.equal(await page.locator('html').evaluate(el => el.classList.contains('light')), light);
    const bars = await page.locator('#history .score').evaluateAll(scores => scores.map(score => {
      const bar = score.querySelector('i'), fill = getComputedStyle(bar, '::before');
      const {width,height} = bar.getBoundingClientRect();
      return {width, height, visible:bar.checkVisibility({visibilityProperty:true, opacityProperty:true}),
        pct:parseInt(score.querySelector('span').textContent), band:score.dataset.band,
        filled:parseFloat(fill.width), color:fill.backgroundColor};
    }));
    const colors = new Map();
    for (const bar of bars) {
      assert(bar.visible && bar.width > 0 && bar.height > 0, 'Hidden bar at ' + bar.pct + '%');
      assert(Math.abs(bar.filled - bar.width * bar.pct / 100) < 0.1, 'Wrong bar width at ' + bar.pct + '%');
      assert.notEqual(bar.color, 'rgba(0, 0, 0, 0)');
      if (colors.has(bar.band)) assert.equal(bar.color, colors.get(bar.band));
      colors.set(bar.band, bar.color);
    }
    assert.equal(new Set(colors.values()).size, 4);
  }
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS', mobile?'mobile':'desktop', '665-country offline game, search, feedback, long names, win/loss');
}

(async () => {
  assert.equal(byTag.size, 665);
  const browser = await chromium.launch({channel:process.env.GALLERY_TEST_CHANNEL||'chrome', headless:true});
  try { await exercise(browser,false); await exercise(browser,true) }
  finally { await browser.close() }
})().catch(err => { console.error(err); process.exitCode = 1 });
