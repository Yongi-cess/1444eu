// Persist only the choices. Replay them through the game rules to restore the result.
(() => {
  'use strict';
  function open(db, palette, getStorage = () => globalThis.localStorage) {
    const key = '1444.silhouettes.v1' + (db.matrix ? '' : '.prototype');
    const catalog = [db.game, db.date, db.countries.length].join('/');
    const tagsForColors = (target, guesses) => [...new Set([target, ...guesses])];

    // Keep an in-memory copy if storage is blocked or the quota is exhausted.
    let memory = null;
    function load() {
      if (memory) return memory;
      try {
        const data = JSON.parse(getStorage().getItem(key));
        if (data?.catalog === catalog) return data;
      } catch {
        // A missing or malformed record can be replaced on the next save.
      }
      return {catalog,lang:'ru',light:false};
    }

    function replay(data) {
      if (!data || typeof data.target !== 'string'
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
      return {round, paints};
    }

    function read(today) {
      const data = load();
      const daily = today && data.daily?.day === today.day && data.daily.target === today.target
        ? replay(data.daily) : null;
      return {
        free: replay(data), daily,
        mode: today && data.mode === 'daily' ? 'daily' : 'free',
        lang: data.lang === 'en' ? 'en' : 'ru', light: data.light === true
      };
    }

    // Merge only the changed fields. A background tab must not roll back
    // the other mode, the active tab's preferences or its latest guesses.
    function write({round, paints, day, ...preferences}) {
      const data = load();
      if (round) {
        const target = round.target.tag;
        const guesses = round.guesses.map(g => g.country.tag);
        const colors = tagsForColors(target, guesses).map(tag => paints[tag]);
        // The v1 free round remains at the top level.
        if (day) data.daily = {day, target, guesses, colors};
        else Object.assign(data, {target, guesses, colors});
      }
      Object.assign(data, preferences);
      try {
        getStorage().setItem(key, JSON.stringify(data));
        memory = null;
        return true;
      } catch {
        memory = data;
        return false;
      }
    }

    return {key, read, write};
  }

  globalThis.Storage1444 = Object.freeze({open});
})();
