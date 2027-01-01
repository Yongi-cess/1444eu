// The same catalogue and UTC date give the same puzzle in every offline copy.
(() => {
  'use strict';
  const EPOCH = Date.UTC(2027, 0, 1);
  const DAY = 86400000;

  function shuffle(tags, cycle) {
    // Mulberry32, seeded by the cycle number, drives a Fisher–Yates shuffle.
    let seed = cycle;
    function random() {
      seed = (seed + 0x6D2B79F5) | 0;
      let n = Math.imul(seed ^ (seed >>> 15), seed | 1);
      n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    }

    const order = tags.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  }

  function create(database) {
    // Default sort compares ASCII tags independently of the browser's locale.
    const tags = database.countries.map(c => c.tag).sort();
    if (tags.length < 2 || new Set(tags).size !== tags.length) {
      throw new RangeError('Daily puzzles require at least two countries and unique tags');
    }
    let cachedCycle, order;

    function at(nowMs = Date.now()) {
      const index = Math.floor((nowMs - EPOCH) / DAY);
      const cycle = Math.floor(index / tags.length);
      if (cycle !== cachedCycle) {
        // Two countries must alternate. For larger sets, swapping the first
        // two never changes the last, so just one prior shuffle is sufficient.
        order = shuffle(tags, tags.length === 2 ? 0 : cycle);
        if (tags.length > 2 && order[0] === shuffle(tags, cycle - 1).at(-1)) {
          [order[0], order[1]] = [order[1], order[0]];
        }
        cachedCycle = cycle;
      }

      const seconds = Math.ceil((EPOCH + (index + 1) * DAY - nowMs) / 1000);
      const remaining = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map(n => String(n).padStart(2, '0')).join(':');
      const day = new Date(nowMs).toISOString().slice(0, 10);
      return {day, target: order[index - cycle * tags.length], remaining};
    }

    return {at};
  }

  globalThis.Daily1444 = Object.freeze({create});
  if (typeof module !== 'undefined') module.exports = globalThis.Daily1444;
})();
