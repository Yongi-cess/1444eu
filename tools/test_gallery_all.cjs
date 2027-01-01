// Offline smoke tests for the generated file. Pass --preview for README screenshots.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../gallery-all');
const { catalog } = require('../gallery-all/report.json');
const shapes = require('../gallery-all/silhouettes.json');

async function exercise(browser, mobile) {
  const context = await browser.newContext({
    locale: 'ru-RU', offline: true, reducedMotion: 'reduce', isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? { width: 375, height: 812 } : { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => { if (e.type() === 'error') errors.push(e.text()) });
    page.setDefaultTimeout(5000);
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    const cards = page.locator('.tile');
    const query = page.locator('#query');
    const first = () => cards.first().locator('.serial').textContent();
    const tags = () => page.locator('.serial').allTextContents();
    const choose = locator => mobile ? locator.tap() : locator.click();
    const colors = () => cards.evaluateAll(tiles => tiles.map(t => t.style.getPropertyValue('--paint')));
    const screenshot = async name => {
      if (process.argv.includes('--preview')) {
        await page.screenshot({path: path.join(root, name + (mobile ? '-mobile' : '') + '.png')});
      }
    };
    assert.deepEqual(errors, []);
    assert.equal(await cards.count(), 665);
    assert.equal(await first(), 'MNG');
    await screenshot('preview');
    const before = await colors();
    await choose(page.locator('#colors'));
    assert((await colors()).every((color, i) => /^#[0-9a-f]{6}$/.test(color) && color !== before[i]));
    for (const [region, count] of Object.entries(catalog.by_continent)) {
      await page.selectOption('#continent', region);
      assert.equal(await cards.count(), count);
    }
    await page.selectOption('#continent', '');
    for (const [text, tag] of [['московия','MOS'], ['ottomans','TUR'], ['Кельн','KOL'], ['Lubeck','HSA'], ['GEN','GEN']]) {
      await query.fill(text);
      assert.equal(await first(), tag);
    }
    await query.fill('NoSuchCountry');
    assert.equal(await cards.count(), 0);
    await choose(page.locator('#resetFilters'));
    assert.equal(await cards.count(), 665);
    for (const order of ['tag', 'random', 'ru', 'en']) {
      await page.selectOption('#sort', order);
      assert.deepEqual((await tags()).sort(), shapes.map(s => s.tag).sort());
    }
    for (const [order, value] of [['parts', c => c.parts], ['area', c => c.area_px], ['small', c => -c.area_px]]) {
      await page.selectOption('#sort', order);
      const actualTag = await first();
      assert.equal(value(shapes.find(c => c.tag === actualTag)), Math.max(...shapes.map(value)));
    }
    await query.fill('Рюкю');
    await choose(cards.first().locator('.art'));
    assert.equal(await page.textContent('#modalName'), 'Рюкю');
    assert(await page.isDisabled('#prev'));
    await choose(page.locator('#in'));
    assert.equal(await page.textContent('output'), '200%');
    const pathData = () => page.getAttribute('#viewer path','d');
    const smooth = await pathData();
    await choose(page.locator('dialog .mode button').last());
    assert.notEqual(await pathData(), smooth);
    await page.keyboard.press('0');
    assert.equal(await page.textContent('output'), '100%');
    await page.keyboard.press('Escape');
    await choose(page.locator('#clear'));
    await page.selectOption('#sort', 'count');
    await choose(page.locator('.filters .mode button').first());
    await choose(page.locator('#names'));
    assert.equal(await first(), '');
    assert.equal(await page.locator('.native').count(), 0);
    await choose(cards.first().locator('.reveal'));
    assert.equal(await first(), 'MNG');
    await choose(cards.first().locator('.art'));
    await page.keyboard.press('ArrowRight');
    await choose(page.locator('dialog .reveal'));
    assert.equal(await page.locator('.native').count(), 2);
    await page.keyboard.press('ArrowLeft');
    assert.match(await page.textContent('#alias'), /Ming/);
    await choose(page.locator('#dismiss'));
    await choose(page.locator('#names'));
    await choose(page.locator('#theme'));
    assert.equal(await page.getAttribute('html','class'), 'light');
    await query.fill('Венеция');
    await query.press('Enter');
    assert.equal(await page.textContent('#modalName'), 'Венеция');
    await choose(page.locator('#dismiss'));
    await query.fill('');
    await page.selectOption('#sort', 'parts');
    await choose(cards.filter({ hasText: 'Венеция' }).locator('.art'));
    assert.match(await page.textContent('.meta'), /16 провинций · 19 частей/);
    await screenshot('detail');
    await choose(page.locator('#dismiss'));
    await cards.last().scrollIntoViewIfNeeded();
    await choose(page.locator('#top'));
    assert.equal(await page.evaluate(() => scrollY), 0);
    for (const width of (mobile ? [320,375,430,700] : [720,768,941,1024,1200,1440])) {
      await page.setViewportSize({width,height:800});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1), 'Overflow at '+width);
    }
    await choose(page.getByRole('link', {name:'Играть'}));
    await page.waitForSelector('#game[data-status=playing]');
    assert.equal(await page.evaluate(() => database.countries.length), 665);
    assert.deepEqual(errors, []);
    console.log('PASS', mobile ? 'mobile' : 'desktop', '665 cards, colors, filters, search, zoom, outlines, hide/reveal, theme, scrolling, game link');
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({channel: process.env.GALLERY_TEST_CHANNEL || 'chrome', headless:true});
  try {
    await exercise(browser,false);
    await exercise(browser,true);
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
