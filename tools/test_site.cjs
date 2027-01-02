// Exercise only dist/index.html in fresh browser contexts and an empty directory.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const key = '1444.silhouettes.v1';
const route = '/1444/index.html';
const unexpected = [];
const misses = target => ['POR','CAS','BUR','BYZ','MNG','ENG','ZNI'].filter(t => t !== target).slice(0, 6);

async function open(browser, url, {storageState, denied, mobile = false, free = false} = {}) {
  const page = await browser.newPage({
    locale:'ru-RU', reducedMotion:'reduce', serviceWorkers:'block', storageState,
    isMobile:mobile, hasTouch:mobile, viewport: mobile ? {width:375, height:812} : {width:1366, height:768},
  });
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => unexpected.push(e.message));
  await page.context().route('**/*', intercepted => {
    const r = intercepted.request();
    if (r.url() === url && r.method() === 'GET' && r.resourceType() === 'document') {
      return intercepted.continue();
    }
    unexpected.push(r.url());
    return intercepted.abort();
  });
  if (denied) await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage blocked', 'SecurityError') },
    });
  });
  await page.goto(url + (free ? '#free' : ''));
  assert.deepEqual(unexpected, []);
  await page.waitForFunction(() => window.gameRound?.target?.tag);
  assert.equal(await page.getAttribute('#game','data-mode'), free ? 'free' : 'daily');
  if (!storageState) assert.equal(await page.getAttribute('html','lang'), 'en');
  return page;
}

async function submit(page, tag) {
  const input = page.locator('#guess');
  await input.fill(tag);
  await input.press('Enter');
}

async function snapshot(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const $ = sel => document.querySelector(sel);
    const rows = [...document.querySelectorAll('#history li')];
    return {
      target: window.gameRound.target.tag,
      lang: root.lang, light: root.classList.contains('light'),
      status: $('#game').dataset.status, summary: $('#summary').textContent,
      next: !$('#result').hidden, progress: $('#progress span').textContent,
      guesses: rows.map(row => row.dataset.tag),
      colors: [root.style.getPropertyValue('--paint'),
        ...rows.map(row => row.querySelector('.dot').style.getPropertyValue('--dot'))],
      hints: [...document.querySelectorAll('.hint strong')].map(e => e.textContent),
      results: rows.map(row => [row.textContent, row.querySelector('.direction').getAttribute('aria-label')]),
    };
  });
}

async function reload(page, status, guesses) {
  const before = await snapshot(page);
  assert.equal(before.status, status);
  assert.deepEqual(before.guesses, guesses);
  assert.equal(before.hints.length, status === 'playing' ? Math.min(guesses.length, 4) : 4);
  assert.equal(before.next, status !== 'playing');
  for (const color of before.colors) assert.match(color, /^#[0-9a-f]{6}$/i);
  const shape = await page.getAttribute('#openMap path', 'd');
  assert(shape.length > 0);
  await page.reload();
  assert.deepEqual(await snapshot(page), before);
  assert(await page.getAttribute('#openMap path', 'd') === shape, 'Silhouette changed on reload');
  assert.deepEqual(unexpected, []);
  return before;
}

async function persistence(browser, url) {
  let page = await open(browser, url, {free:true});
  const first = await reload(page, 'playing', []);
  const two = misses(first.target).slice(0, 2);
  for (const tag of two) await submit(page, tag);
  await page.click('#theme');
  await page.click('#lang');
  const ongoing = await reload(page, 'playing', two);
  assert.equal(ongoing.lang, 'ru');
  assert.equal(ongoing.light, true);
  assert.equal(ongoing.colors[0], first.colors[0]);
  const storageState = await page.context().storageState();
  const saved = storageState.origins.find(o => o.origin === new URL(url).origin).localStorage;
  assert.deepEqual(saved.map(item => item.name), [key]);
  const data = JSON.parse(saved[0].value);
  assert.equal(data.target, first.target);
  assert.deepEqual(data.guesses, two);
  await page.close();

  page = await open(browser, url, {storageState, free:true});
  assert.deepEqual(await snapshot(page), ongoing);
  await submit(page, two[0]);
  assert.deepEqual(await snapshot(page), ongoing, 'Duplicate guess consumed an attempt after restore');
  await submit(page, first.target);
  const won = await reload(page, 'won', [...two, first.target]);
  assert.equal(won.colors.at(-1), won.colors[0]);
  await page.click('#next');
  const second = await reload(page, 'playing', []);
  assert.notEqual(second.target, first.target);
  assert.equal(second.lang, 'ru');
  assert.equal(second.light, true);
  const six = misses(second.target);
  for (const tag of six) await submit(page, tag);
  await reload(page, 'lost', six);
  await page.click('#next');
  assert.notEqual((await reload(page, 'playing', [])).target, second.target);
  await page.close();

  // Corrupt syntax and a structurally valid but impossible round must both be recoverable.
  for (const value of ['{', ...[
    {...data, target:'???'}, {...data, catalog:'previous'},
    {...data, guesses:[two[0],two[0]], colors:data.colors.slice(0,2)},
    {...data, guesses:[first.target,two[0]], colors:data.colors.slice(0,2)},
    {...data, colors:['invalid', ...data.colors.slice(1)]}
  ].map(item=>JSON.stringify(item))]) {
    saved[0].value = value;
    page = await open(browser, url, {storageState, free:true});
    const clean = await snapshot(page);
    assert.deepEqual(clean.guesses, []);
    assert.match(clean.target, /^[A-Z0-9]{3}$/);
    await submit(page, clean.target);
    await reload(page, 'won', [clean.target]);
    await page.close();
  }
}

async function noStorage(browser, url) {
  const page = await open(browser, url, {denied:true, free:true});
  assert(await page.isVisible('#storageWarning'));
  await page.click('#help');
  assert((await page.locator('#saveState').innerText()).trim());
  await page.click('#rules .roundBtn');
  const {target} = await snapshot(page);
  await submit(page, misses(target)[0]);
  await submit(page, target);
  assert.equal((await snapshot(page)).status, 'won');
  await page.click('#next');
  assert.notEqual((await snapshot(page)).target, target);
  await page.close();
}

async function desktopKeys(browser, url) {
  const page = await open(browser, url);
  const {target} = await snapshot(page);
  const key = name => page.keyboard.press(name);
  await key('Tab');
  assert(await page.evaluate(()=>document.activeElement.id === 'help'));
  await key('Enter');
  assert(await page.isVisible('#rules'));
  await key('Escape');
  for(const id of ['openStats','lang','theme','dailyMode','freeMode','openMap']){
    await key('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id), id);
  }
  await key('Enter');
  assert(await page.isVisible('#zoom'));
  await key('=');
  assert.equal(await page.textContent('#fit'), '200%');
  await key('ArrowRight');
  assert.match(await page.getAttribute('#pan .land', 'style'), /translate\(-/);
  await key('0');
  assert.equal(await page.textContent('#fit'), '100%');
  await key('Escape');
  await key('Tab');
  assert(await page.evaluate(()=>document.activeElement.id === 'guess'));
  await page.keyboard.type('gen');
  await key('ArrowDown');
  assert(await page.getAttribute('#guess','aria-activedescendant'));
  await key('Escape');
  assert(!await page.isVisible('#suggestions'));
  await page.keyboard.type('oa');
  await key('ArrowDown');
  await key('Enter');
  await reload(page, target === 'GEN' ? 'won' : 'playing', ['GEN']);
  await page.close();
}

async function keyboard(browser, url) {
  const page = await open(browser, url, {mobile:true});
  const {target} = await snapshot(page);
  await page.tap('#lang');
  await page.tap('#guess');
  // Simulate reduced usable height, without Playwright scrolling the input into view for us.
  await page.setViewportSize({width:375, height:410});
  await page.keyboard.type('G');
  await page.waitForFunction(() => {
    const bounds = sel => document.querySelector(sel).getBoundingClientRect();
    const field = bounds('#guess'), list = bounds('#suggestions');
    const {offsetTop:y, height:h} = window.visualViewport;
    return [field,list].every(r => r.height >= 32 && r.top >= y - 1 && r.bottom <= y + h + 1)
      && (list.bottom <= field.top || list.top >= field.bottom);
  });
  await page.keyboard.type('enoa');
  await page.locator('#suggestions [role=option]').filter({hasText:'Genoa'}).tap();
  assert.equal(await page.inputValue('#guess'), 'Генуя');
  assert(!await page.isVisible('#suggestions'));
  await page.tap('#submit');
  await page.setViewportSize({width:375, height:812});
  await reload(page, target === 'GEN' ? 'won' : 'playing', ['GEN']);
  await page.close();
}

(async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), '1444-site-'));
  const file = path.join(folder, 'index.html');
  let browser, server;
  try {
    await fs.copyFile(path.resolve(__dirname, '../dist/index.html'), file);
    const html = await fs.readFile(file);
    server = http.createServer((req, res) => {
      if (req.url === '/favicon.ico') return res.writeHead(204).end();
      if (req.url !== route || req.method !== 'GET') return res.writeHead(404).end();
      res.writeHead(200, {'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store'});
      res.end(html);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port + route;
    browser = await chromium.launch({channel:process.env.GALLERY_TEST_CHANNEL||'chrome', headless:true,
      args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    await persistence(browser, url);
    await noStorage(browser, url);
    await keyboard(browser, url);
    await desktopKeys(browser, url);
    await desktopKeys(browser, pathToFileURL(file).href);
    assert.deepEqual(unexpected, []);
    console.log('PASS isolated site, restoration, wins, loss, damaged and blocked storage, mobile input, keyboard, offline file');
  } finally {
    await browser?.close();
    server?.close();
    await fs.rm(file, {force:true});
    await fs.rmdir(folder);
  }
})().catch(err => { console.error(err); process.exitCode = 1 });
