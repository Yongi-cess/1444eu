// Run against the local, generated file. --preview updates the two README images.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const root = path.resolve(__dirname, '../gallery-all');
const rows = require('../gallery-all/countries.json').countries;

async function verify(browser, mobile) {
  const page = await browser.newPage({
    locale:'ru-RU', offline:true, isMobile:mobile, hasTouch:mobile,
    viewport: mobile ? {width:375, height:812} : {width:1440, height:900},
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type()==='error') errors.push(e.text()) });
  page.setDefaultTimeout(4500);
  const click = p => mobile ? page.tap(p) : page.click(p);
  const input = page.locator('#guess');
  const target = page.locator('#target');
  const match = () => page.getAttribute('.match button','data-tag');
  const total = () => page.locator('tbody tr').count();
  const select = async (text, tag) => {
    await input.fill(text);
    await input.press('Enter');
    assert.equal(await match(), tag);
  };
  await page.goto(pathToFileURL(path.join(root,'hints.html')).href);
  assert.deepEqual(errors, []);
  assert.equal(await total(),665);
  assert.equal(await match(),'POR');
  assert.equal(await page.locator('#sort option').count(),4);
  assert.doesNotMatch(await page.innerText('main'), /≈|ориентир|приблизительн/i);
  if (process.argv.includes('--preview')) {
    await page.screenshot({path:path.join(root, mobile?'hints-mobile.png':'hints-preview.png')});
  }
  await click('#guess');
  assert(!await page.isVisible('#options'));
  await input.fill('адал');
  await click('[role=option]');
  assert.equal(await match(),'ADA');
  await target.fill('Малакка');
  assert.equal(await total(),1);
  assert.match((await page.innerText('tbody')).replace(/\s/g,''), /6733км→84%/);
  await click('tbody .country');
  assert.match(await page.innerText('dialog'), /MLC/);
  await click('#use');
  assert.equal(await match(),'MLC');
  await select('MNG','MNG');
  await target.fill('Инну');
  assert.match((await page.innerText('tbody tr:first-child')).replace(/\s/g,''), /21018км←49%/);
  await click('tbody [data-tag=INN]');
  assert.doesNotMatch(await page.innerText('dialog'), /≈|приблизительн/i);
  assert.match(await page.innerText('dialog'), /Mashteuiatsh/);
  assert.equal(await page.locator('dialog .details a').count(),1);
  await click('#use');
  assert.equal(await match(),'INN');
  await click('#about');
  assert.match((await page.innerText('dialog')).replace(/\s/g,''), /Меркатора.*41000км/);
  await click('.close');
  await click('.switch [lang=en]');
  await target.fill('MNG');
  assert.match((await page.innerText('tbody tr:first-child')).replace(/\s/g,''), /21,018km→49%/);
  await target.fill('');
  for (const [text,tag] of [['Lau','LAI'], ['LAU','LAU'], ['SUS','SUS'], ['Sus','SOS'], ['Münster','MUN'], ['Munster','MCM']]) {
    await select(text,tag);
  }
  await input.fill('ENG');
  await input.press('ArrowDown');
  await input.press('Enter');
  assert.equal(await match(),'ENG');
  const cells = await page.locator('tbody tr').evaluateAll(items=>items.map(tr=>[
    tr.querySelector('button').dataset.tag,Number(tr.cells[5].textContent.replace(/\D/g,'')),
    tr.cells[6].textContent,parseInt(tr.cells[7].textContent)
  ]));
  assert.equal(cells.length,665);
  const decoded = new Map(cells.map(([tag,...pair])=>[tag,pair]));
  const arrows = {N:'↑',NE:'↗',E:'→',SE:'↘',S:'↓',SW:'↙',W:'←',NW:'↖'};
  for(const c of rows){
    const f=c.from_guesses.ENG;
    assert.deepEqual(decoded.get(c.tag),[f.km,arrows[f.direction]||'✓',f.proximity]);
  }
  await target.fill('NoSuchCountry');
  assert.equal(await total(),0);
  await click('#empty button');
  await page.selectOption('#sort','3');
  assert.equal(await page.getAttribute('tbody tr:first-child .country','data-tag'),rows.map(c=>c.tag).sort()[0]);
  assert.doesNotMatch(await page.innerText('main'), /≈|proxies|approximate/i);
  await click('#about');
  assert.match((await page.innerText('dialog')).replace(/\s/g,''), /Mercator.*41,000km/);
  assert.doesNotMatch(await page.innerText('dialog'), /≈|approximate/i);
  await click('.close');
  await click('.switch [lang=ru]');
  assert.equal(await match(),'ENG');
  for(const width of (mobile?[320,375,430,700]:[740,1035,1110,1280,1440])){
    await page.setViewportSize({width,height:800});
    const overflow = await page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,
      ...Array.from(document.querySelectorAll('th'), c=>c.scrollWidth-c.clientWidth)]);
    assert(Math.max(...overflow)<=1, 'Overflow at '+width+': '+overflow);
  }
  assert.deepEqual(errors, []);
  console.log('PASS',mobile?'mobile':'desktop','offline hints, RU/EN, search, 665 feedback rows, Mercator, layout');
  await page.close();
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.GALLERY_TEST_CHANNEL||'chrome',headless:true});
  try {await verify(browser,false);await verify(browser,true)}
  finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
