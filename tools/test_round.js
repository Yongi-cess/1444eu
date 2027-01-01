'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../countries.json');
require('./round.js');

const start = target => Round1444.create(db, { target });
const tags = db.countries.map(c => c.tag);

test('Russian, English, tags, aliases and search index agree', () => {
  const game = start('RYU');
  for (const [name, tag] of Object.entries(db.search_index)) {
    assert.equal(game.resolve(name), tag);
  }
  for (const c of db.countries) {
    for (const name of [c.tag, ...Object.values(c.names), ...c.aliases]) {
      assert.equal(game.resolve('  ' + name.toUpperCase() + '  '), c.tag);
    }
  }
  assert.equal(game.resolve('Рю-кю'), 'RYU');
  assert.equal(game.resolve('  Ryūkyū '), 'RYU');
  assert.equal(game.resolve('Османская  империя'), 'TUR');
  assert.equal(game.resolve('конструктор'), null);
  assert.equal(game.resolve('constructor'), null);
  assert.equal(game.resolve('Визан'), null);
  assert.equal(game.suggest('Визан', 'ru')[0].tag, 'BYZ');
  assert.equal(game.suggest('cast', 'ru')[0].tag, 'CAS');
  assert.equal(game.suggest('Ottoman', 'en').length, 1);
  assert.equal(game.suggest('???', 'ru').length, 0);
  assert.equal(game.unlocked, 0);
  assert.deepEqual(game.guesses, []);
});

test('autocomplete matches only visible names and requires a letter', () => {
  const game = start('GEN');
  const results = (q, lang) => game.suggest(q, lang).map(c => c.tag);
  for (const lang of ['ru', 'en']) {
    for (const q of ['', ' ', '1444', ' - ? ']) assert.deepEqual(results(q, lang), []);
    assert.deepEqual(results('G', lang), ['GEN', 'POR']);
    assert.deepEqual(results('g', lang), ['GEN', 'POR']);
    assert.deepEqual(results('kingdom', lang), []);
    assert.deepEqual(results('TUR', lang), []);
    for (const c of db.countries) {
      assert.equal(results(c.names[lang], lang)[0], c.tag);
    }
  }
  assert.deepEqual(results('Г', 'ru'), ['GEN', 'POR']);
  assert.deepEqual(results('Г', 'en'), []);
  assert.equal(game.resolve('Kingdom of Cyprus'), 'CYP');
  assert.equal(game.resolve('TUR'), 'TUR');
});

test('incorrect submissions unlock 1–4 hints; fifth and sixth keep four', () => {
  const game = start('POR');
  const wrong = ['CAS', 'MOS', 'TUR', 'BYZ', 'VEN', 'GEN'];
  assert.equal(game.submit('XXX'), 'invalid');
  assert.equal(game.submit(game.resolve('unknown')), 'invalid');
  assert.equal(game.unlocked, 0);
  for (const [i, tag] of wrong.entries()) {
    assert.equal(game.submit(tag), 'ok');
    assert.equal(game.unlocked, Math.min(i + 1, 4));
    if (i < 5) {
      assert.equal(game.status, 'playing');
      assert.equal(game.submit(tag), 'duplicate');
      assert.equal(game.submit(null), 'invalid');
      const name = game.guesses[i].country.names.ru;
      assert.ok(game.suggest(name, 'ru').some(c => c.tag === tag));
    }
    assert.equal(game.guesses.length, i + 1);
    assert.equal(game.unlocked, Math.min(i + 1, 4));
  }
  assert.equal(game.status, 'lost');
  assert.equal(game.submit('POR'), 'finished');
  assert.deepEqual(game.guesses.map(g => g.country.tag), wrong);
});

test('winning on any attempt reveals all hints and closes the round', () => {
  for (const target of tags) {
    const others = tags.filter(t => t !== target);
    for (let misses = 0; misses <= 5; misses++) {
      const game = start(target);
      for (const tag of others.slice(0, misses)) assert.equal(game.submit(tag), 'ok');
      assert.equal(game.submit(target), 'ok');
      assert.equal(game.status, 'won');
      assert.equal(game.unlocked, 4);
      assert.equal(game.submit(others[6]), 'finished');
      assert.equal(game.guesses.length, misses + 1);
      assert.deepEqual(game.guesses.at(-1), {
        country: game.target, km: 0, direction: null, proximity: 100
      });
    }
  }
});

test('all ordered pairs use directions from the guess to the target', () => {
  for (const target of tags) {
    for (const tag of tags) {
      const game = start(target);
      game.submit(tag);
      const { country, ...feedback } = game.guesses[0];
      assert.equal(country.tag, tag);
      assert.deepEqual(feedback, game.target.from_guesses[tag]);
      assert.equal(feedback.proximity === 100, tag === target);
    }
  }
  const east = start('CAS');
  east.submit('POR');
  assert.equal(east.guesses[0].direction, 'E');
  const west = start('POR');
  west.submit('CAS');
  assert.equal(west.guesses[0].direction, 'W');
});

test('a new round starts empty and never repeats the previous country', () => {
  for (const previous of tags) {
    const game = Round1444.create(db, { previous });
    assert.notEqual(game.target.tag, previous);
    assert.equal(game.status, 'playing');
    assert.equal(game.unlocked, 0);
    assert.equal(game.guesses.length, 0);
  }
  assert.throws(() => start('XXX'), RangeError);
});
