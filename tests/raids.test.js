const test = require('node:test');
const assert = require('node:assert/strict');
const raids = require('../docs/raids.js');

const day = '2026-12-18';
const ids = { kanto: 18, johto: 189, hoenn: 284, sinnoh: 469, unova: 528, kalos: 663 };
const overview = { ids, mega: null };
const regions = Object.keys(ids);
function response(date, bosses = ids) {
  return { ok: true, json: async () => ({ day: date, raids: { days: { [date]: bosses } } }) };
}

test('Paris day rolls over at midnight including 23 and 25 hour days', () => {
  for (const [date, utc] of [
    ['2026-12-18', '2026-12-18T23:00Z'],
    ['2026-03-29', '2026-03-29T22:00Z'],
    ['2026-10-25', '2026-10-25T23:00Z'],
  ]) {
    const end = Date.parse(utc);
    assert.equal(raids.nextMidnight(date), end);
    assert.equal(raids.parisDay(end - 1), date);
    assert.notEqual(raids.parisDay(end), date);
  }
});

test('one anonymous request per day, with only validated boss IDs retained', async () => {
  const calls = [];
  const load = raids.createLoader(regions, async (url, options) => {
    calls.push({ url, options });
    return response(day, { ...ids, extra: 123 });
  });
  assert.equal(calls.length, 0);
  const result = await Promise.all([load(day), load(day)]);
  assert.deepEqual(result, [overview, overview]);
  assert.deepEqual(await load(day), overview);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith('/day/2026-12-18.json'));
  assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].options.cache, 'no-store');
});

test('failed, stale, missing or malformed day files are retryable', async () => {
  const files = [{ ok: false }, response('2026-12-17'), response(day, {}),
    response(day, { ...ids, johto: '<script>' }), response(day)];
  const load = raids.createLoader(regions, async () => files.shift());
  for (let n = 0; n < 4; n++) await assert.rejects(load(day));
  assert.deepEqual(await load(day), overview);
});

test('a late response from yesterday cannot replace today’s cache', async () => {
  let resolve;
  const older = new Promise(done => { resolve = done; });
  let count = 0;
  const load = raids.createLoader(regions, () => ++count === 1 ? older : response(day));
  const first = load('2026-12-17');
  assert.deepEqual(await load(day), overview);
  resolve(response('2026-12-17', { ...ids, johto: 161 }));
  await first;
  assert.deepEqual(await load(day), overview);
  assert.equal(count, 2);
});

test('cache survives reload, discards malformed entries and expires on the next Paris day', async () => {
  let stored = '{';
  const storage = { read: () => stored, write: (_, value) => { stored = value; } };
  const load = raids.createLoader(regions, async () => response(day), storage);
  assert.deepEqual(await load(day), overview);
  assert.deepEqual(JSON.parse(stored), { day, ...overview });
  const nextDay = '2026-12-19';
  const nextIds = { ...ids, kanto: 19 };
  const reload = raids.createLoader(regions, async () => response(nextDay, nextIds), storage);
  assert.deepEqual(await reload(day), overview);
  assert.deepEqual(await reload(nextDay), { ids: nextIds, mega: null });
});

test('a cached past event is replaced with the next announced Tuesday and reused on reload', async () => {
  const mega = { week: '2026-12-15', boss: 73821 };
  const megaNext = { week: '2026-12-22', boss: 73801 };
  let stored = JSON.stringify({ day, ids, mega });
  const storage = { read: () => stored, write: (_, value) => { stored = value; } };
  const payload = await response(day).json();
  const load = raids.createLoader(regions, async () => ({
    ok: true, json: async () => ({ ...payload, mega, megaNext }),
  }), storage);
  assert.deepEqual(await load(day), { ids, mega: megaNext });
  const reload = raids.createLoader(regions, () => assert.fail('expected cache hit'), storage);
  assert.deepEqual(await reload(day), { ids, mega: megaNext });
});

test('legendary switches after Tuesday in Paris and never substitutes an expired event', () => {
  const mega = { week: '2026-12-15', boss: 73821 };
  const next = { week: '2026-12-22', boss: 73801 };
  assert.deepEqual(raids.weeklyMega('2026-12-15', mega, next), mega);
  assert.deepEqual(raids.weeklyMega('2026-12-16', mega, next), next);
  assert.deepEqual(raids.weeklyMega('2026-12-21', mega, next), next);
  assert.deepEqual(raids.weeklyMega('2026-12-22', next), next);
  assert.equal(raids.weeklyMega(day, mega), null);
  assert.equal(raids.weeklyMega(day, mega, { ...next, boss: -1 }), null);
  assert.equal(raids.weeklyMega(day, mega, { ...next, week: '2026-12-23' }), null);
  const newYear = { week: '2027-01-05', boss: 73801 };
  assert.deepEqual(raids.weeklyMega('2026-12-31', null, newYear), newYear);
});

test('weather preview shows all simultaneous encounters and the next nonempty hour', () => {
  const at = Date.parse('2026-12-18T14:00:00+08:00');
  const next = at + 7200000;
  const lineup = ms => raids.weatherSchedule(ms).map(slot => [
    slot.start, slot.active, slot.events.map(event => event.id),
  ]);
  assert.deepEqual(lineup(at - 1), [[at, false, [73591, 73341, 73621]]]);
  assert.deepEqual(lineup(at), [[at, true, [73591, 73341, 73621]], [next, false, [71301, 73191]]]);
  assert.deepEqual(lineup(at + 3600000), [[next, false, [71301, 73191]]]);
});

test('weather events do not repeat across consecutive successful hourly rolls', () => {
  const schedule = raids.weatherSchedule(Date.parse('2026-12-19T06:45:00+08:00'));
  assert.deepEqual(schedule[0].events.map(event => event.id), [71301]);
  assert.equal(schedule[1].start, Date.parse('2026-12-19T08:00:00+08:00'));
});

test('weather encounters use the in-game map numbers and localized chapter names', () => {
  const entries = new Map();
  const start = Date.parse('2026-12-18T00:00Z');
  for (let i = 0; i < 24 * 7; i++) {
    for (const slot of raids.weatherSchedule(start + i * 3600000)) {
      for (const event of slot.events) entries.set(event.key, event);
    }
  }
  assert.deepEqual(Object.fromEntries([...entries].map(([key, row]) => [key, row.chapter])), {
    slowbronite: 5, gyaradosite: 7, absolite: 7, abomasite: 8, pidgeotite: 1,
    manectite: 3, altarianite: 5, glalitite: 8, sharpedonite: 9,
  });
  for (const locale of require('../docs/i18n.js').LOCALE_CODES) {
    const labels = require(`../docs/locales/${locale}.ui.js`);
    for (const key of entries.keys()) {
      assert.ok(labels[`raid.place.${key}`], locale + ' ' + key);
    }
  }
});
