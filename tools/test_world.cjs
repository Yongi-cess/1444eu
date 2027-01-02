// Exercise the actual offline page, including a daily rollover with the map open.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { countries } = require('../gallery-all/countries.json');
const names = new Map(countries.map(c => [c.tag, c.names]));
const root = path.resolve(__dirname, '..');
const file = pathToFileURL(path.join(root, 'game.html')).href;

// Compare the painted pixels independently of the focus attribute, palette and DPI.
async function picture(map) {
  return map.evaluate(async canvas => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const sample = document.createElement('canvas');
    sample.width = 64;
    sample.height = 40;
    const ctx = sample.getContext('2d');
    ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
    const pixels = new Uint32Array(ctx.getImageData(0, 0, sample.width, sample.height).data.buffer);
    if (!pixels.some(pixel => pixel !== pixels[0])) throw Error('Blank map');
    return sample.toDataURL();
  });
}

async function exercise(browser, mobile) {
  const page = await browser.newPage({
    locale:'ru-RU', offline:true, reducedMotion:'reduce', hasTouch:mobile, isMobile:mobile,
    viewport:mobile ? {width:320,height:680} : {width:1366,height:768},
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (r.url().split('#')[0] !== file) errors.push(r.url()) });
  const press = sel => mobile ? page.tap(sel) : page.click(sel);
  const map = page.locator('#world #worldMap');
  const focus = tag => page.locator('#worldMap[data-focus="'+tag+'"]').waitFor();
  const target = () => page.evaluate(() => window.gameRound.target.tag);

  async function playing() {
    assert.equal(await page.getAttribute('#game','data-status'), 'playing');
    assert(!await page.isVisible('#openWorld'));
    await page.evaluate(() => document.querySelector('#openWorld')?.click());
    assert(!await page.isVisible('#world'));
    const tag = await target();
    assert(!await page.locator('#worldList [data-tag="'+tag+'"],#worldMap[data-focus="'+tag+'"]').count());
    assert.deepEqual(errors, []);
  }

  async function open(goal, guesses, lang) {
    assert.equal(await target(), goal);
    assert.equal(await page.getAttribute('#game','data-status'), guesses.includes(goal) ? 'won' : 'lost');
    assert.equal(await page.getAttribute('html','lang'), lang);
    await press('#result #openWorld');
    await focus(goal);
    const rows = await page.locator('#worldList button').evaluateAll(buttons =>
      buttons.map(b => ({tag:b.dataset.tag, label:b.textContent})));
    assert.deepEqual(rows.map(r => r.tag).sort(), [...new Set([goal, ...guesses])].sort());
    for (const {tag,label} of rows) assert(label.includes(names.get(tag)[lang]), tag+' '+label);
    assert(await page.evaluate(() => [document.documentElement, document.querySelector('#world')]
      .every(el => el.scrollWidth <= el.clientWidth + 1)), 'Horizontal overflow');
    assert.deepEqual(errors, []);
  }

  async function controls(goal) {
    let before = await picture(map);
    async function change(action, tag = 'custom') {
      await action();
      await focus(tag);
      const after = await picture(map);
      assert(before !== after, 'Map did not change after '+action);
      before = after;
    }
    await change(() => press('#worldList button[data-tag="POR"]'), 'POR');
    await change(() => press('#worldAll'), 'all');
    await change(() => press('#worldList button[data-tag="'+goal+'"]'), goal);
    await change(() => press('#worldFit'), 'world');
    await change(() => press('#worldPlus'));
    await change(() => press('#worldMinus'));
    await map.scrollIntoViewIfNeeded();
    const box = await map.boundingBox();
    const x = box.x + box.width/2, y = box.y + box.height/2;
    if (mobile) {
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, offset) => cdp.send('Input.dispatchTouchEvent', {type,
        touchPoints:offset ? [{id:1,x:x-offset,y}, {id:2,x:x+offset,y}] : []});
      await change(async () => {
        await touch('touchStart', 25);
        for (const offset of [35,50,65]) await touch('touchMove', offset);
        await touch('touchEnd');
      });
      await cdp.detach();
    } else {
      await map.focus();
      await change(() => page.keyboard.press('+'));
      await change(() => page.keyboard.press('ArrowRight'));
      await change(() => page.keyboard.press('-'));
      await page.mouse.move(x, y);
      await change(() => page.mouse.wheel(0, -150));
      await change(async () => {
        await page.mouse.down();
        await page.mouse.move(x+55, y+20, {steps:4});
        await page.mouse.up();
      });
    }
  }

  await page.clock.setFixedTime(new Date('2026-10-31T12:00:00Z'));
  await page.addInitScript(index => {
    const random = Math.random;
    Math.random = () => { Math.random = random; return index };
  }, (countries.findIndex(c => c.tag === 'MNG') + 0.5) / countries.length);
  await page.goto(file + '#free');
  await press('#lang');
  if (!mobile) {
    // Test the actual smoothed paths using the same fill rule as the browser.
    const outside = await page.evaluate(() => {
      const ctx = document.createElement('canvas').getContext('2d');
      return Object.keys(shapes).filter(tag => {
        const [x,y,ax,ay] = database.world.positions[tag];
        return !ctx.isPointInPath(new Path2D(shapes[tag].path),ax-x,ay-y,'evenodd');
      });
    });
    assert.deepEqual(outside, []);
  }
  for (const daily of [false,true]) {
    if (daily) await press('#dailyMode');
    const goal = await target();
    const misses = ['POR','AGG','ULM','INN','RYU','KOR','BYZ'].filter(t => t !== goal).slice(0,6);
    // Cover both outcomes in each mode, including a win with no wrong answers.
    const win = daily ? mobile : !mobile;
    const guesses = win ? (daily ? [goal] : [misses[0],goal]) : misses;
    // Repeat the first miss. It should still produce just one list entry.
    const attempts = guesses.length > 1 ? [guesses[0], ...guesses] : guesses;
    for (const tag of attempts) {
      await playing();
      await page.fill('#guess', tag);
      await page.press('#guess','Enter');
    }
    await open(goal, guesses, 'ru');
    if (!daily) await controls(goal);
    await press('#world .close');
    await press('#lang');
    await press('#theme');
    await page.reload();
    await open(goal, guesses, 'en');
    await picture(map);
    if (daily) {
      await page.clock.setFixedTime(new Date('2026-11-01T00:00:01Z'));
      await page.locator('#game[data-status=playing]').waitFor();
    } else {
      await page.keyboard.press('Escape');
      await press('#lang');
      await press('#next');
    }
    await playing();
  }
  await page.close();
  console.log('PASS', mobile ? '320px touch' : 'desktop', 'offline world map, free and daily, RU/EN, reload, UTC');
}

// Illustrate two free rounds without revealing the daily puzzle.
async function preview(browser, mobile) {
  const page = await browser.newPage({
    locale:'ru-RU', offline:true, reducedMotion:'reduce', hasTouch:mobile, isMobile:mobile,
    viewport:mobile ? {width:390,height:844} : {width:1440,height:900},
  });
  const guesses = mobile ? ['AAC','HAB','SAV','MUN','VEN','ULM'] : ['ENG','BUR','ARA','SAV','FRA'];
  await page.addInitScript(index=>{
    const draws = [index,0,0,0,0,0,0];
    const random = Math.random;
    Math.random = () => draws.length ? draws.shift() : random();
  }, (countries.findIndex(c=>c.tag===guesses.at(-1))+.5)/countries.length);
  await page.goto(file + '#free');
  await page.click('#lang');
  for (const tag of guesses) {
    await page.fill('#guess',tag);
    await page.press('#guess','Enter');
  }
  await page.click('#openWorld');
  if (mobile) await page.click('#worldAll');
  await page.mouse.move(0,0);
  await picture(page.locator('#worldMap'));
  await page.screenshot({path:path.join(root,mobile?'game-world-mobile.png':'game-world.png')});
  await page.close();
}

(async () => {
  const browser = await chromium.launch({channel:process.env.GALLERY_TEST_CHANNEL||'chrome', headless:true});
  try {
    for (const mobile of [false,true]) {
      await exercise(browser,mobile);
      if (process.argv.includes('--preview')) await preview(browser,mobile);
    }
  }
  finally { await browser.close() }
})().catch(err => { console.error(err); process.exitCode = 1 });
