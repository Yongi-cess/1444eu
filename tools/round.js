// This module is embedded in the offline page without a bundler.
(() => {
  'use strict';
  const LIMIT = 6;
  const HINTS = 4;
  const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', null];
  const cache = new WeakMap();

  function spelling(value) {
    return String(value ?? '').normalize('NFC').toLowerCase()
      .replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]/gu, '');
  }

  // Match search_key in hints.py while keeping Cyrillic й distinct from и.
  function fold(text) {
    return text.replace(/\p{Script=Latin}/gu, c => c.normalize('NFD')).replace(/\p{M}/gu, '');
  }

  function prepare(db) {
    if (cache.has(db)) return cache.get(db);
    const countries = db.countries;
    const positions = new Map(countries.map((c, i) => [c.tag, i]));
    const index = new Map(Object.entries(db.search_index));
    const ambiguous = new Map();
    for (const forms of Object.values(db.ambiguous_keys ?? {})) {
      for (const [label, tag] of Object.entries(forms)) {
        if (label !== tag) ambiguous.set(spelling(label), tag);
      }
    }

    function resolve(query) {
      // LAU is a tag, Lau is a country. Keep the umlaut in Münster vs Munster.
      const text = String(query ?? '').trim();
      if (positions.has(text)) return text;
      const name = spelling(text);
      return index.get(fold(name)) ?? ambiguous.get(name) ?? null;
    }

    function label(value) {
      const exact = spelling(value);
      return {exact, key: fold(exact)};
    }
    const rows = countries.map(country => ({
      country, ru: label(country.names.ru), en: label(country.names.en)
    }));
    const ordered = {};
    for (const lang of ['ru', 'en']) {
      const {compare} = new Intl.Collator(lang);
      ordered[lang] = rows.slice().sort((a, b) => compare(a.country.names[lang], b.country.names[lang]));
    }

    function suggest(query, lang = 'ru') {
      const exact = spelling(query);
      const needle = fold(exact);
      if (!/\p{L}/u.test(needle)) return [];
      function rank(name) {
        if (name.exact === exact) return 0;
        if (name.key === needle) return 1;
        if (name.key.startsWith(needle)) return 2;
        return name.key.includes(needle) ? 3 : 4;
      }
      // Keep each bucket alphabetical. Tags and hidden aliases never create suggestions.
      const matches = [[], [], [], []];
      for (const {country, ru, en} of ordered[lang]) {
        const best = lang === 'ru' ? Math.min(rank(ru), rank(en)) : rank(en);
        if (best < matches.length) matches[best].push(country);
      }
      return matches.flat();
    }

    const bytes = db.matrix == null ? null : atob(db.matrix);
    if (bytes !== null && bytes.length !== 4 * countries.length ** 2) {
      throw new RangeError('Invalid feedback matrix length');
    }
    function feedback(target, country) {
      if (bytes === null) return target.from_guesses[country.tag];
      // Each target row stores little-endian km, a compass index and a percentage.
      const k = 4 * (positions.get(target.tag) * countries.length + positions.get(country.tag));
      return {
        km: bytes.charCodeAt(k) + 256 * bytes.charCodeAt(k + 1),
        direction: compass[bytes.charCodeAt(k + 2)],
        proximity: bytes.charCodeAt(k + 3)
      };
    }
    const prepared = {positions, resolve, suggest, feedback};
    cache.set(db, prepared);
    return prepared;
  }

  function create(db, options = {}) {
    const {positions, resolve, suggest, feedback} = prepare(db);
    const countries = db.countries;
    let target;
    if (options.target == null) {
      const pool = options.previous ? countries.filter(c => c.tag !== options.previous) : countries;
      target = pool[Math.floor(Math.random() * pool.length)];
    } else {
      target = countries[positions.get(options.target)];
    }
    if (!target) throw new RangeError('No matching target country');

    const guesses = [];
    let status = 'playing';

    function submit(tag) {
      if (status !== 'playing') return 'finished';
      const country = countries[positions.get(tag)];
      if (!country) return 'invalid';
      if (guesses.some(g => g.country === country)) return 'duplicate';
      guesses.push({ country, ...feedback(target, country) });
      if (country === target) status = 'won';
      else if (guesses.length === LIMIT) status = 'lost';
      return 'ok';
    }

    return {
      target, guesses, resolve, suggest, submit,
      get status() { return status; },
      get unlocked() { return status === 'playing' ? Math.min(guesses.length, HINTS) : HINTS; }
    };
  }

  globalThis.Round1444 = Object.freeze({ create });
})();
