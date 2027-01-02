// Compact per-mode totals. No country names, guesses or game history are stored.
(() => {
  'use strict';
  const DAY = 86400000;
  const RECENT_IDS = 8;
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 128;
  const wins = row => row.distribution.reduce((a, b) => a + b, 0);

  function validDay(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const time = Date.parse(day);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day;
  }

  function empty() {
    return {played:0, streak:0, best:0, distribution:[0, 0, 0, 0, 0, 0]};
  }

  // Recover the two modes independently and never mutate the supplied record.
  function read(raw, mode) {
    const row = raw?.[mode];
    if (!row || !Array.isArray(row.distribution) || row.distribution.length !== 6) return null;
    const {played, streak, best} = row;
    const distribution = [...row.distribution];
    if (![played, streak, best, ...distribution].every(count) || !played) return null;
    const won = wins(row);
    if (streak > best || best > won || won > played || (best === 0) !== (won === 0)) return null;
    const data = {played, streak, best, distribution};
    if (mode === 'daily' && validDay(row.lastDay)) return {...data, lastDay:row.lastDay};
    if (mode === 'free' && Array.isArray(row.recent) && row.recent.length > 0
        && row.recent.length <= RECENT_IDS && [...row.recent].every(validId)) {
      return {...data, recent:[...row.recent]};
    }
    return null;
  }

  function record(raw, mode, result) {
    const data = {};
    for (const key of ['daily', 'free']) {
      const saved = read(raw, key);
      if (saved) data[key] = saved;
    }
    const {status, attempts, day, id} = result ?? {};
    if (mode !== 'daily' && mode !== 'free') return data;
    const win = status === 'won' && Number.isInteger(attempts) && attempts >= 1 && attempts <= 6;
    const loss = status === 'lost' && attempts === 6;
    if (!win && !loss) return data;

    const row = data[mode] ?? empty();
    if (row.played === Number.MAX_SAFE_INTEGER) return data;
    if (mode === 'daily') {
      // ISO dates sort chronologically, including across UTC year boundaries.
      if (!validDay(day) || (row.lastDay && day <= row.lastDay)) return data;
      if (row.lastDay && Date.parse(day) - Date.parse(row.lastDay) > DAY) row.streak = 0;
      row.lastDay = day;
    } else {
      // An older tab may finish saving after the next free round has ended.
      if (!validId(id) || row.recent?.includes(id)) return data;
      row.recent = [id, ...(row.recent ?? [])].slice(0, RECENT_IDS);
    }
    row.played++;
    if (win) {
      row.distribution[attempts - 1]++;
      row.streak++;
      row.best = Math.max(row.best, row.streak);
    } else {
      row.streak = 0;
    }
    data[mode] = row;
    return data;
  }

  function summary(raw, mode, today) {
    const row = read(raw, mode) ?? empty();
    const {played, streak, best, distribution} = row;
    const won = wins(row);
    // Keep yesterday's streak until the player loses or misses a full UTC day.
    const missed = mode === 'daily' && row.lastDay && validDay(today)
      && Date.parse(today) - Date.parse(row.lastDay) > DAY;
    return {played, wins:won, winRate:played ? Math.round(100 * won / played) : 0,
      streak:missed ? 0 : streak, best, distribution};
  }

  globalThis.Stats1444 = Object.freeze({record, summary});
  if (typeof module !== 'undefined') module.exports = globalThis.Stats1444;
})();
