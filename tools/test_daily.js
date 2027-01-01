'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Daily1444 = require('./daily.js');
const sample = require('../countries.json');
const full = require('../gallery-all/countries.json');
const epoch = Date.UTC(2027, 0, 1);
const day = 86400000;

test('UTC midnight changes the puzzle, with the countdown rounded up', () => {
  const schedule = Daily1444.create(sample);
  assert.deepEqual(schedule.at(epoch - 1), {
    day: '2026-12-31', target: 'ULM', remaining: '00:00:01'
  });
  for (const [ms, remaining] of [
    [0, '24:00:00'], [999, '24:00:00'], [1000, '23:59:59'],
    [Date.parse('2027-01-01T10:54:57+03:00') - epoch, '16:05:03'],
    [day - 1001, '00:00:02'], [day - 1000, '00:00:01'], [day - 1, '00:00:01']
  ]) {
    assert.deepEqual(schedule.at(epoch + ms), {day: '2027-01-01', target: 'GEN', remaining});
  }
  assert.deepEqual(schedule.at(epoch + day), {
    day: '2027-01-02', target: 'ULM', remaining: '24:00:00'
  });
  assert.equal(schedule.at(Date.UTC(2028, 2, 1) - 1).day, '2028-02-29');
});

test('browser and CommonJS agree after reordering the catalogue and jumping between dates', () => {
  // No module loader, storage, locale data or random source is needed.
  const browser = vm.createContext({});
  vm.runInContext('Math.random = () => { throw Error("Unexpected randomness") }; Date.now = () => now;', browser);
  vm.runInContext(fs.readFileSync(require.resolve('./daily.js'), 'utf8'), browser);
  const countries = Object.freeze(full.countries.map(({tag}) => ({tag})).reverse());
  const offline = browser.Daily1444.create({countries});
  const schedule = Daily1444.create(full);
  for (const offset of [0, 665, -1, 2000, -900, 0]) {
    browser.now = epoch + offset * day + 12345;
    assert.deepEqual({...offline.at()}, schedule.at(browser.now));
  }
  assert.equal(schedule.at(epoch).target, 'GEL');
  assert.equal(schedule.at(epoch + 665 * day).target, 'ALO');
});

test('each cycle uses every country once, with no repeats across cycles', () => {
  for (const countries of [sample.countries.slice(0, 2), sample.countries.slice(0, 3),
    sample.countries, full.countries]) {
    const schedule = Daily1444.create({countries});
    const tags = countries.map(c => c.tag).sort();
    let previous;
    for (let cycle = -4; cycle < 6; cycle++) {
      const order = tags.map((_, i) => schedule.at(epoch + (cycle * tags.length + i) * day).target);
      assert.deepEqual(order.slice().sort(), tags);
      if (previous) assert.notEqual(order[0], previous.at(-1));
      if (previous && tags.length >= 10) assert.notDeepEqual(order, previous);
      previous = order;
    }
  }
});

test('catalogues with too few countries or duplicate tags cannot avoid repeats', () => {
  const [a, b] = sample.countries;
  for (const countries of [[], [a], [a, b, a]]) {
    assert.throws(() => Daily1444.create({countries}), RangeError);
  }
});
