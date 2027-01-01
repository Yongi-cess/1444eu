// Persist only the choices. Replay them through the game rules to restore the result.
(() => {
  'use strict';
  function open(db, palette, getStorage = () => globalThis.localStorage) {
    const key = '1444.silhouettes.v1' + (db.matrix ? '' : '.prototype');
    const catalog = [db.game, db.date, db.countries.length].join('/');
    const tagsForColors = (target, guesses) => [...new Set([target, ...guesses])];

    function read() {
      let data;
      try {
        data = JSON.parse(getStorage().getItem(key));
      } catch {
        return null;
      }
      if (!data || data.catalog !== catalog || typeof data.target !== 'string'
          || !['ru', 'en'].includes(data.lang) || typeof data.light !== 'boolean'
          || !Array.isArray(data.guesses) || data.guesses.length > 6
          || !Array.isArray(data.colors) || data.colors.length > 7) return null;

      const tags = tagsForColors(data.target, data.guesses);
      if (data.colors.length !== tags.length || new Set(data.colors).size !== tags.length
          || !data.colors.every(color => palette.includes(color))
          || !db.countries.some(c => c.tag === data.target)) return null;

      const round = Round1444.create(db, {target:data.target});
      for (const tag of data.guesses) {
        if (typeof tag !== 'string' || round.submit(tag) !== 'ok') return null;
      }
      const paints = Object.create(null);
      tags.forEach((tag, i) => { paints[tag] = data.colors[i] });
      return {round, paints, lang:data.lang, light:data.light};
    }

    function write(round, paints, lang, light) {
      const target = round.target.tag;
      const guesses = round.guesses.map(g => g.country.tag);
      const colors = tagsForColors(target, guesses).map(tag => paints[tag]);
      try {
        getStorage().setItem(key, JSON.stringify({catalog, target, guesses, colors, lang, light}));
        return true;
      } catch {
        return false;
      }
    }

    return {read, write};
  }

  globalThis.Storage1444 = Object.freeze({open});
})();
