// Check the public files on loopback. Canonical and sharing URLs are metadata only.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('playwright');

const canonical = 'https://1444eu.com/';
const unexpected = [];

async function open(browser, url, javaScriptEnabled) {
  const page = await browser.newPage({javaScriptEnabled, locale:'ru-RU', serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => unexpected.push(e.message));
  await page.context().route('**/*', route => {
    const r = route.request();
    if (r.url() === url && r.resourceType() === 'document' && r.method() === 'GET') return route.continue();
    unexpected.push(r.url());
    return route.abort();
  });
  assert.equal((await page.goto(url)).status(), 200);
  return page;
}

async function metadata(page, lang) {
  const head = page.locator('head');
  const content = selector => head.locator('meta[' + selector + ']').getAttribute('content');
  assert.equal(await page.locator('html').getAttribute('lang'), lang);
  assert.equal(await head.locator('link[rel="canonical"]').getAttribute('href'), canonical);
  assert.equal(await content('property="og:url"'), canonical);
  assert.equal(await content('property="og:image"'), canonical + 'preview.png');
  assert.equal(await content('name="twitter:card"'), 'summary_large_image');
  for (const tag of ['og:title', 'og:description']) assert.match(await content('property="' + tag + '"'), /\S/);
  const title = await head.locator('title').textContent();
  const description = await content('name="description"');
  const alphabet = lang === 'ru' ? /[а-яё]{3}/i : /[a-z]{3}/i;
  assert.match(title, alphabet);
  assert.match(description, alphabet);
  assert.match(title + ' ' + description, /\b(EU4|Europa Universalis (IV|4))\b/i);
  return {title, description};
}

async function assets(page, url) {
  // Resolve only the local equivalents, never the public URLs found in the document.
  async function get(name) {
    const response = await page.request.get(url + name, {maxRedirects:0});
    assert.equal(response.status(), 200, name);
    return response;
  }
  const robots = await (await get('robots.txt')).text();
  assert.match(robots, /^User-agent:\s*\*\s*$/im);
  assert.match(robots, /^Sitemap:\s*https:\/\/1444eu\.com\/sitemap\.xml\s*$/im);
  assert.doesNotMatch(robots, /^Disallow:\s*\/\s*$/im);
  const xml = await (await get('sitemap.xml')).text();
  const urls = await page.evaluate(source => {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    return [...doc.querySelectorAll('urlset > url > loc')].map(e => e.textContent.trim());
  }, xml);
  assert.deepEqual(urls, [canonical]);
  const image = await (await get('preview.png')).body();
  assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630]);
}

async function checkFanNotice(page, lang, withRules = true) {
  const footer = page.locator('footer#disclaimer');
  assert(await footer.isVisible());
  const text = await footer.innerText();
  assert.match(text, lang === 'ru' ? /фанатский проект/ : /fan project/);
  assert.match(text, lang === 'ru' ? /не связан с Paradox Interactive AB/ : /not affiliated with or endorsed by Paradox Interactive AB/);
  assert(await footer.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  if (withRules) {
    await page.click('#help');
    assert.equal(await page.locator('#rules [data-i="unofficial"]').innerText(), text);
    await page.keyboard.press('Escape');
  }
}

async function exercise(browser, url) {
  const crawler = await open(browser, url, false);
  const english = await metadata(crawler, 'en');
  assert.match(await crawler.locator('h1:visible').innerText(), /[a-z]{3}/i);
  const visible = await crawler.locator('body').innerText();
  assert.match(visible, /\b(EU4|Europa Universalis (IV|4))\b/i);
  assert.match(visible, /\b(country|countries|silhouettes?|guess|puzzle|map)\b/i);
  await checkFanNotice(crawler, 'en', false);
  await crawler.close();

  const page = await open(browser, url, true);
  await assets(page, url);
  await checkFanNotice(page, 'en');
  for (const hash of ['', '#daily', '#free']) {
    if (hash) await page.goto(url + hash);
    const mode = hash === '#free' ? 'free' : 'daily';
    await page.locator('#game[data-mode="' + mode + '"]').waitFor();
    assert.deepEqual(await metadata(page, 'en'), english);
  }
  await page.setViewportSize({width:320,height:680});
  await page.click('#lang');
  const russian = await metadata(page, 'ru');
  await page.reload();
  assert.deepEqual(await metadata(page, 'ru'), russian);
  await checkFanNotice(page, 'ru');
  await page.click('#lang');
  await checkFanNotice(page, 'en');
  assert.deepEqual(await metadata(page, 'en'), english);
  assert.deepEqual(unexpected, []);
}

(async () => {
  const files = new Map();
  for (const [name, type] of Object.entries({
    'index.html':'text/html; charset=utf-8', 'robots.txt':'text/plain; charset=utf-8',
    'sitemap.xml':'application/xml', 'preview.png':'image/png'
  })) {
    const body = await fs.readFile(path.resolve(__dirname, '../dist', name));
    files.set(name === 'index.html' ? '/' : '/' + name, {type, body});
  }
  const server = http.createServer((req, res) => {
    const file = files.get(req.url);
    if (!file || req.method !== 'GET') return res.writeHead(404).end();
    res.writeHead(200, {'Content-Type':file.type}).end(file.body);
  });
  let browser;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    browser = await chromium.launch({channel:process.env.GALLERY_TEST_CHANNEL||'chrome', headless:true,
      args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    await exercise(browser, 'http://127.0.0.1:' + server.address().port + '/');
    console.log('PASS static and localized metadata, canonical modes, robots, sitemap and 1200x630 preview');
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1 });
