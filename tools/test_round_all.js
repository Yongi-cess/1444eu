'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const full = require('../gallery-all/countries.json');
require('./round.js');

// Read the standalone game as shipped, independently of the catalogue used as a reference.
const html = fs.readFileSync(path.join(__dirname, '../game.html'), 'utf8');
const compact = JSON.parse(html.match(/^const database=(.+);$/m)[1]);
const shapes = JSON.parse(html.match(/^const shapes=(.+);$/m)[1]);
const tags = full.countries.map(c => c.tag);
const start = (target, db = compact) => Round1444.create(db, {target});

test('the game embeds the full search index, country names, capitals and four hints', () => {
  assert.deepEqual(compact.search_index, full.search_index);
  assert.deepEqual(compact.ambiguous_keys, full.ambiguous_keys);
  assert.deepEqual(compact.rules.size_labels, full.rules.size_labels);
  assert.equal(typeof compact.matrix, 'string');
  assert.deepEqual(compact.countries.map(c => c.tag), tags);
  for (const [i, expected] of full.countries.entries()) {
    const c = compact.countries[i];
    const {tag, names, size, letters, neighbors, capital} = expected;
    assert.deepEqual(c.names, names, tag);
    assert.deepEqual(c.capital, {names: capital.names, kind: capital.kind}, tag);
    assert.equal(c.size, size, tag);
    assert.deepEqual(c.letters, letters, tag);
    assert.deepEqual(c.neighbors.map(n => n.names), neighbors.map(n => n.names), tag);
    for (const [j, neighbor] of c.neighbors.entries()) {
      if ('tag' in neighbor) assert.equal(neighbor.tag, neighbors[j].tag, tag);
      if ('km' in neighbor) assert.equal(neighbor.km, neighbors[j].km, tag);
    }
  }
});

test('all world positions match their original country bounds and capital markers', () => {
  const {width, height, land, anchors} = require('../gallery-all/world.json');
  const catalogue = require('../gallery-all/silhouettes.json');
  assert.equal(compact.world.width, width);
  assert.equal(compact.world.height, height);
  assert.equal(compact.world.land, land);
  assert.equal(Object.keys(compact.world.positions).length, tags.length);
  for (const {tag,bounds:[x,y,w,h]} of catalogue) {
    assert.deepEqual(compact.world.positions[tag], [x,y,...anchors[tag]], tag);
    assert.deepEqual([shapes[tag].w, shapes[tag].h], [w,h], tag);
  }
});

test('every embedded silhouette matches the standalone SVG and its dimensions', () => {
  assert.deepEqual(Object.keys(shapes).sort(), tags.slice().sort());
  for (const tag of tags) {
    const svg = fs.readFileSync(path.join(__dirname, '../gallery-all/silhouettes', tag + '.svg'), 'utf8');
    const box = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
    const outline = svg.match(/<path\b[^>]*\sd="([^"]+)"/);
    assert.ok(box && outline, tag);
    assert.deepEqual(shapes[tag], {w: Number(box[1]), h: Number(box[2]), path: outline[1]}, tag);
  }
});

test('all 665 countries are available by name or tag in both formats', () => {
  assert.equal(tags.length, 665);
  assert.equal(new Set(tags).size, tags.length);
  for (const db of [compact, full]) {
    const game = start('LAI', db);
    for (const [needle, tag] of Object.entries(db.search_index)) {
      assert.equal(game.resolve(needle), tag, needle);
    }
    for (const {tag, names, aliases} of full.countries) {
      for (const answer of [tag, names.ru, names.en, ...aliases]) {
        assert.equal(game.resolve('  ' + answer + ' '), tag, answer);
      }
      const round = start(tag, db);
      assert.equal(round.submit(tag), 'ok');
      assert.equal(round.status, 'won');
      assert.deepEqual(round.guesses[0], {country: round.target, km: 0, direction: null, proximity: 100});
    }
  }
});

test('uppercase tags and exact accents disambiguate names', () => {
  const game = start('MUN');
  for (const [query, tag] of [
    ['Lau', 'LAI'], ['lau', 'LAI'], [' LAU ', 'LAU'],
    ['Sus', 'SOS'], ['sus', 'SOS'], [' SUS ', 'SUS'],
    ['Münster', 'MUN'], ['MU\u0308NSTER', 'MUN'], ['Munster', 'MCM'], ['MUNSTER', 'MCM'],
    ['Мюнстер', 'MUN'], ['Манстер', 'MCM'], ['Lubeck', 'HSA'], ['Ryūkyū', 'RYU']
  ]) assert.equal(game.resolve(query), tag, query);
  for (const lang of ['ru', 'en']) {
    const first = q => game.suggest(q, lang)[0].tag;
    assert.equal(first('Münster'), 'MUN');
    assert.equal(first('munster'), 'MCM');
    assert.equal(first('Lau'), 'LAI');
    assert.equal(first('Sus'), 'SOS');
  }
});

test('only visible names appear after a letter, with exact matches first', () => {
  const game = start('POR');
  for (const lang of ['ru', 'en']) {
    for (const q of ['', ' ', '1444', ' - ? ', 'Kingdom of Cyprus']) {
      assert.deepEqual(game.suggest(q, lang), []);
    }
    for (const c of full.countries) {
      assert.equal(game.suggest(c.names[lang], lang)[0].tag, c.tag, c.names[lang]);
    }
    const results = game.suggest('G', lang);
    assert.ok(results.length > 2);
    assert.equal(new Set(results.map(c => c.tag)).size, results.length);
    for (const c of results) assert.match(c.names.en, /g/i);
  }
  assert.deepEqual(game.suggest('Кипр', 'en'), []);
  assert.equal(game.suggest('Cyprus', 'ru')[0].tag, 'CYP');
  assert.equal(game.resolve('Kingdom of Cyprus'), 'CYP');
  assert.equal(game.resolve('constructor'), null);
  assert.equal(game.guesses.length, 0);
});

test('all 442225 target/guess pairs agree with the explicit JSON', () => {
  let pairs = 0;
  for (const target of full.countries) {
    for (const tag of tags) {
      const game = start(target.tag);
      assert.equal(game.submit(tag), 'ok');
      const {country, km, direction, proximity} = game.guesses[0];
      assert.equal(country.tag, tag);
      const expected = target.from_guesses[tag];
      assert.equal(km, expected.km);
      assert.equal(direction, expected.direction);
      assert.equal(proximity, expected.proximity);
      assert.equal(game.status, tag === target.tag ? 'won' : 'playing');
      pairs++;
    }
  }
  assert.equal(pairs, 442225);
});

test('six attempts, no charge for bad input, win or loss on the last answer', () => {
  for (const win of [true, false]) {
    const game = start('MCM');
    for (const [i, tag] of ['LAU', 'LAI', 'SUS', 'SOS', 'MUN'].entries()) {
      assert.equal(game.submit(tag), 'ok');
      assert.equal(game.submit(tag), 'duplicate');
      assert.equal(game.submit(null), 'invalid');
      assert.equal(game.guesses.length, i + 1);
      assert.equal(game.unlocked, Math.min(i + 1, 4));
      assert.equal(game.status, 'playing');
    }
    assert.equal(game.submit(win ? 'MCM' : 'POR'), 'ok');
    assert.equal(game.status, win ? 'won' : 'lost');
    assert.equal(game.submit('MCM'), 'finished');
    assert.equal(game.guesses.length, 6);
    assert.equal(game.unlocked, 4);
  }
});

test('one random draw chooses the target, previous target is excluded and state resets', () => {
  const original = Math.random;
  let draws = 0;
  try {
    Math.random = () => { draws++; return 0; };
    const first = Round1444.create(compact);
    assert.equal(first.target.tag, tags[0]);
    first.submit(tags[1]);
    const next = Round1444.create(compact, {previous: tags[0]});
    assert.equal(next.target.tag, tags[1]);
    assert.equal(draws, 2);
    assert.deepEqual(next.guesses, []);
    assert.equal(next.unlocked, 0);
  } finally {
    Math.random = original;
  }
  assert.throws(() => start('not-a-tag'), RangeError);
  assert.throws(() => start('MUN', {...compact, matrix: 'AAAA'}), RangeError);
});
