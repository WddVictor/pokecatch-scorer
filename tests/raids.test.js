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

const marketSchedule = now => raids.marketSchedule(now, {
  rushThreshold: 0.95, goldenHours: ['2026-12-19T15'],
});

test('forecast rows label today and tomorrow by local calendar day across New Year', () => {
  const now = new Date(2026, 11, 31, 18).getTime();
  const ui = require('../docs/locales/zh-Hans.ui.js');
  const slot = (day, hour) => raids.forecastTime(new Date(2026, 11, day, hour).getTime(), now, key => ui[key]);
  assert.deepEqual(slot(31, 19), { day: '今天', range: '19:00–20:00' });
  assert.deepEqual(slot(31, 23), { day: '今天', range: '23:00–01/01 00:00' });
  assert.deepEqual(slot(32, 1), { day: '明天', range: '01:00–02:00' });
});

test('legendary Mega starts at Paris midnight in both summer and winter', () => {
  assert.equal(raids.legendaryStart('2026-12-29'), Date.parse('2026-12-28T23:00:00Z'));
  assert.equal(raids.legendaryStart('2026-07-07'), Date.parse('2026-07-06T22:00:00Z'));
});

test('each Legendary Mega representative resolves to the full selection in client order', () => {
  for (const group of [[71501, 71502], [77191], [73801, 73811], [73821, 73831, 73841], [70000]]) {
    for (const boss of group) assert.deepEqual(raids.legendaryBosses(boss), group);
  }
});

test('an older page without market markup can still initialize the daily overview', () => {
  const doc = new EventTarget();
  const host = Object.assign(new EventTarget(), { hidden: true });
  doc.getElementById = id => {
    if (id === 'raids') return host;
    if (id.startsWith('market-')) return null;
    return Object.assign(new EventTarget(), { hidden: id === 'raid-panel' });
  };
  raids.mount({ doc, t: key => key, market: { rushThreshold: 0.95, goldenHours: [] } });
  assert.equal(host.hidden, false);
});

test('market rush shows every 2.5× hour through the rolling 24-hour boundary', () => {
  const now = Date.parse('2026-12-23T11:00:00+08:00');
  const first = Date.parse('2026-12-23T13:00:00+08:00');
  const tomorrow = Date.parse('2026-12-24T11:00:00+08:00');
  assert.deepEqual(marketSchedule(now - 1), [{ start: first, active: false }]);
  assert.deepEqual(marketSchedule(now), [
    { start: first, active: false }, { start: tomorrow, active: false },
  ]);
  assert.deepEqual(marketSchedule(first), [
    { start: first, active: true }, { start: tomorrow, active: false },
  ]);
  assert.deepEqual(marketSchedule(Date.parse('2026-12-23T14:00:00+08:00')), [
    { start: tomorrow, active: false },
  ]);
});

test('market rush keeps consecutive hours and later slots after midnight', () => {
  const now = Date.parse('2027-01-22T12:35:00+08:00');
  assert.deepEqual(marketSchedule(now), [
    { start: Date.parse('2027-01-22T12:00:00+08:00'), active: true },
    { start: Date.parse('2027-01-22T13:00:00+08:00'), active: false },
    { start: Date.parse('2027-01-23T00:00:00+08:00'), active: false },
  ]);
});

test('market rush includes the client golden hour even when the ordinary roll is lower', () => {
  const golden = Date.parse('2026-12-19T15:00:00Z');
  assert.deepEqual(marketSchedule(golden), [
    { start: golden, active: true },
    { start: Date.parse('2026-12-20T13:00:00Z'), active: false },
  ]);
});

test('market rush returns an empty window without falling back to a lower tier', () => {
  assert.deepEqual(marketSchedule(Date.parse('2026-12-25T04:00:00+08:00')), []);
});

function setTimezone(t, zone) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
}

function activeWeatherIds(time) {
  return raids.weatherSchedule(Date.parse(time)).find(slot => slot.active)?.events.map(event => event.id) ?? [];
}

test('weather preview shows all simultaneous encounters and the next nonempty hour', t => {
  setTimezone(t, 'Asia/Shanghai');
  const at = Date.parse('2026-12-18T14:00:00+08:00');
  const next = at + 7200000;
  const lineup = ms => raids.weatherSchedule(ms).map(slot => [
    slot.start, slot.active, slot.events.map(event => event.id),
  ]);
  assert.deepEqual(lineup(at - 1), [[at - 3600000, true, [70801]], [at, false, [73591, 73341, 73621, 73191]]]);
  assert.deepEqual(lineup(at), [[at, true, [73591, 73341, 73621, 73191]], [next, false, [71301, 73191]]]);
  assert.deepEqual(lineup(at + 3600000), [[next, false, [71301, 73191]]]);
});

test('weather forecast lists every nonempty batch in the next 24 hours', t => {
  setTimezone(t, 'Asia/Shanghai');
  const at = Date.parse('2026-12-18T14:00:00+08:00');
  const lineup = ms => raids.weatherForecast(ms).map(slot => [
    slot.start, slot.active, slot.events.map(event => event.id),
  ]);
  const expectedStarts = [
    '2026-12-18T06:00:00.000Z',
    '2026-12-18T08:00:00.000Z',
    '2026-12-18T09:00:00.000Z',
    '2026-12-18T11:00:00.000Z',
    '2026-12-18T12:00:00.000Z',
    '2026-12-18T15:00:00.000Z',
    '2026-12-18T16:00:00.000Z',
    '2026-12-18T18:00:00.000Z',
    '2026-12-18T19:00:00.000Z',
    '2026-12-18T20:00:00.000Z',
    '2026-12-18T21:00:00.000Z',
    '2026-12-18T22:00:00.000Z',
    '2026-12-18T23:00:00.000Z',
    '2026-12-19T00:00:00.000Z',
    '2026-12-19T02:00:00.000Z',
    '2026-12-19T03:00:00.000Z',
    '2026-12-19T04:00:00.000Z',
    '2026-12-19T05:00:00.000Z',
  ];
  const full = lineup(at);
  assert.deepEqual(full.map(([start]) => new Date(start).toISOString()), expectedStarts);
  assert.equal(full[0][1], true);
  assert.deepEqual(full[0][2], [73591, 73341, 73621, 73191]);
  assert.equal(full[1][1], false);
  assert.deepEqual(full[1][2], [71301, 73191]);
  // Slowbro qualifies through both the Mega event and natural rain in this hour.
  assert.deepEqual(full.find(([start]) => start === Date.parse('2026-12-18T11:00Z'))[2], [70801]);
  assert.ok(full.every(([start]) => start >= at && start <= at + 24 * 3600000));

  const before = lineup(at - 1);
  assert.deepEqual(before[0], [at - 3600000, true, [70801]]);
  assert.deepEqual(before[1], [at, false, full[0][2]]);
  assert.equal(before.at(-1)[0], full.at(-1)[0]);
});

test('the Mega event roll skips the second hour of a Gyarados streak', t => {
  setTimezone(t, 'Asia/Shanghai');
  const schedule = raids.weatherSchedule(Date.parse('2026-12-19T06:45:00+08:00'));
  assert.deepEqual(schedule[0].events.map(event => event.id), [71301]);
  assert.equal(schedule[1].start, Date.parse('2026-12-19T07:00:00+08:00'));
  assert.deepEqual(schedule[1].events.map(event => event.id), [70801]);
});

test('chapter rain adds Slowbro and Sharpedo and summit snow adds Glalie', t => {
  setTimezone(t, 'Asia/Shanghai');
  assert.deepEqual(activeWeatherIds('2026-12-28T02:00:00+08:00'), [70801, 71301, 73621, 73191]);
  // The next snow slot has no successful Mega event roll for Glalie.
  assert.deepEqual(activeWeatherIds('2026-12-28T04:00:00+08:00'), [70801, 73621]);
});

test('Slowbro can appear in neighboring natural rain and Mega event slots', t => {
  setTimezone(t, 'Asia/Shanghai');
  const now = Date.parse('2026-12-28T12:00:00+08:00');
  assert.deepEqual(raids.weatherSchedule(now).map(slot => [
    slot.start, slot.active, slot.events.map(event => event.id),
  ]), [
    [now, true, [70801, 73621]],
    [Date.parse('2026-12-28T13:00:00+08:00'), false, [70801]],
  ]);
  assert.deepEqual(activeWeatherIds('2026-12-28T14:00:00+08:00'), [73591, 70181]);
});

test('natural weather removes sun at night using the viewer’s local time', t => {
  setTimezone(t, 'Asia/Shanghai');
  assert.deepEqual(activeWeatherIds('2026-12-28T04:00Z'), [70801, 73621]);
  process.env.TZ = 'UTC';
  assert.deepEqual(activeWeatherIds('2026-12-28T04:00Z'), [70801, 73621, 73191]);
});

test('the forecast ends a natural encounter at sunrise inside a UTC hour', t => {
  setTimezone(t, 'Asia/Kolkata');
  const sunriseSlot = Date.parse('2027-01-06T02:00Z');
  const sunrise = Date.parse('2027-01-06T02:30Z');
  const upcoming = raids.weatherForecast(Date.parse('2027-01-06T01:59Z')).find(slot => slot.start === sunriseSlot);
  assert.deepEqual(upcoming?.events.map(event => event.id), [73191]);
  assert.equal(upcoming.end, sunrise);
  assert.equal(raids.forecastTime(upcoming.start, sunriseSlot, key => key, upcoming.end).range, '07:30–08:00');
  assert.deepEqual(activeWeatherIds('2027-01-06T02:29Z'), [73191]);
  assert.deepEqual(activeWeatherIds('2027-01-06T02:30Z'), []);
});

test('the forecast includes encounters starting at nightfall inside a UTC hour', t => {
  setTimezone(t, 'Asia/Kolkata');
  const now = Date.parse('2027-01-14T14:29Z');
  const nightfall = Date.parse('2027-01-14T14:30Z');
  for (const schedule of [raids.weatherSchedule, raids.weatherForecast]) {
    const first = schedule(now)[0];
    assert.deepEqual([first.start, first.end, first.active, first.events.map(event => event.id)], [
      nightfall, Date.parse('2027-01-14T15:00Z'), false, [73191],
    ]);
  }
  assert.deepEqual(activeWeatherIds('2027-01-14T14:29Z'), []);
  assert.deepEqual(activeWeatherIds('2027-01-14T14:30Z'), [73191]);
});

test('identical weather lineups stay together across a day-night boundary', t => {
  setTimezone(t, 'Asia/Kolkata');
  const at = Date.parse('2026-12-19T02:00Z');
  const [slot, next] = raids.weatherSchedule(at);
  assert.deepEqual(slot.events.map(event => event.id), [70181, 73341]);
  assert.equal(slot.end, Date.parse('2026-12-19T03:00Z'));
  assert.equal(next.start, slot.end);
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

test('weather locations name the specific game routes in each language', () => {
  const expected = {
    'zh-Hans': ['12-13号道路', '送神山山顶', '124号道路'],
    'zh-Hant': ['12-13號道路', '送神山山頂', '124號道路'],
    en: ['Route 12-13', 'Mt. Pyre Summit', 'Route 124'],
  };
  for (const [code, locations] of Object.entries(expected)) {
    const labels = require('../docs/locales/' + code + '.ui.js');
    for (const [i, key] of ['slowbronite', 'glalitite', 'sharpedonite'].entries()) {
      assert.ok(labels['raid.place.' + key].includes(locations[i]), code + ' ' + key);
    }
  }
});

test('Kanto rain uses the lake, prairie and forest weights in chapter five', () => {
  // Rain has weight 8 and storms have weight 2. This slot rolls 0.78846.
  assert.ok(activeWeatherIds('2027-01-04T07:00Z').includes(70801));
});
