'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {record, summary} = require('./stats.js');
const empty = {played:0, wins:0, winRate:0, streak:0, best:0, distribution:[0,0,0,0,0,0]};
const win = attempts => ({status:'won', attempts});
const loss = {status:'lost', attempts:6};
const daily = (data, day, result) => record(data, 'daily', {day, ...result});
const free = (data, id, result) => record(data, 'free', {id, ...result});

test('only completed games with valid attempt counts and keys are counted', () => {
  for (const raw of [null, undefined, true, 'broken', [], {}]) {
    assert.deepEqual(summary(raw, 'daily', '2027-01-01'), empty);
    assert.deepEqual(summary(raw, 'free'), empty);
  }
  const data = daily(null, '2027-01-01', win(3));
  for (const result of [null, {}, {status:'playing', attempts:1}, {status:'lost', attempts:5},
    win('1'), win(0), win(3.2), win(7), win(NaN)]) {
    assert.deepEqual(free(data, 'id', result), data);
    assert.deepEqual(daily(data, '2027-01-02', result), data);
  }
  for (const day of [undefined, '2027-02-29', '2027-13-01', '2027-2-2', '2027-02-01Z']) {
    assert.deepEqual(daily(data, day, win(2)), data);
  }
  for (const id of ['', {}, undefined]) assert.deepEqual(free(data, id, loss), data);
  assert.deepEqual(record(data, 'other', {id:'x', ...loss}), data);
});

test('wins, losses, round streaks and all six histogram buckets stay separate by mode', () => {
  let data = daily(null, '2027-01-01', loss);
  for (let i = 1; i <= 6; i++) data = free(data, 'win' + i, win(i));
  data = free(data, 'loss', loss);
  assert.deepEqual(summary(data, 'free'), {
    played:7, wins:6, winRate:86, streak:0, best:6, distribution:[1,1,1,1,1,1]
  });
  data = free(data, 'last', win(6));
  assert.deepEqual(summary(data, 'free', '2030-01-01'), {
    played:8, wins:7, winRate:88, streak:1, best:6, distribution:[1,1,1,1,1,2]
  });
  assert.deepEqual(summary(data, 'daily', '2027-01-01'), {...empty, played:1});
});

test('daily streaks use UTC calendar days, including leap day and New Year', () => {
  let data = daily(null, '2027-12-31', win(2));
  assert.equal(summary(data, 'daily', '2028-01-01').streak, 1);
  data = daily(data, '2028-01-01', win(2));
  assert.equal(summary(data, 'daily', '2028-01-02').streak, 2);
  assert.equal(summary(data, 'daily', '2028-01-03').streak, 0);
  assert.equal(summary(data, 'daily', '2028-01-03').best, 2);
  data = daily(data, '2028-02-28', win(1));
  assert.equal(summary(data, 'daily', '2028-02-28').streak, 1);
  data = daily(data, '2028-02-29', win(3));
  data = daily(data, '2028-03-01', win(6));
  assert.deepEqual(summary(data, 'daily', '2028-03-01'), {
    played:5, wins:5, winRate:100, streak:3, best:3, distribution:[1,2,1,0,0,1]
  });
  data = daily(data, '2028-03-02', loss);
  assert.deepEqual(summary(data, 'daily', '2028-03-02'), {
    played:6, wins:5, winRate:83, streak:0, best:3, distribution:[1,2,1,0,0,1]
  });
});

test('replays, stale tabs and clock rollback cannot count a result twice', () => {
  const original = free(null, 'one', win(2));
  const second = free(original, 'two', loss);
  const data = JSON.parse(JSON.stringify(daily(second, '2027-01-02', loss)));
  assert.deepEqual(daily(data, '2027-01-02', win(3)), data);
  assert.deepEqual(daily(data, '2027-01-01', win(3)), data);
  assert.deepEqual(free(data, 'one', win(2)), data);
  assert.deepEqual(free(data, 'two', win(5)), data);
  summary(data, 'free').distribution[1]++;
  assert.equal(summary(data, 'free').wins, 1);
  assert.equal(summary(original, 'free').played, 1);
});

test('malformed totals do not affect the other mode or future recording', () => {
  const good = daily(free(null, 'one', win(1)), '2027-01-01', win(1));
  for (const broken of [{played:'1'}, {best:-1}, {best:0}, {streak:3}, {distribution:[]},
    {distribution:[1,0,0,0,0,1]}, {distribution:[null,0,0,0,0,1]}, {recent:[42]}]) {
    const data = {...good, free:{...good.free, ...broken}};
    assert.deepEqual(summary(data, 'free'), empty);
    const restored = free(data, 'two', loss);
    assert.deepEqual(summary(restored, 'free'), {...empty, played:1});
    assert.deepEqual(restored.daily, good.daily);
  }
});

test('storage stays bounded as the number of free games grows', () => {
  let data;
  for (let i = 0; i < 1000; i++) data = free(data, 'game-' + i, {...win(2), country:'Never store this'});
  assert.equal(summary(data, 'free').best, 1000);
  assert.ok(JSON.stringify(data).length < 512);
  assert.doesNotMatch(JSON.stringify(data), /Never store this/);
});
