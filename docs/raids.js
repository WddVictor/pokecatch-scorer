(function (root) {
  'use strict';

  const base = 'https://qglircqqrtgdvxawisoz.supabase.co/storage/v1/object/public/day/';
  const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });
  const parisDay = (ms) => calendar.format(ms);

  function nextMidnight(day) {
    // Paris midnight is 22:00 UTC in summer and 23:00 UTC in winter.
    const summer = Date.parse(day + 'T22:00:00Z');
    return parisDay(summer) === day ? summer + 3600000 : summer;
  }

  const hour = 3600000;

  // Weather encounters use the one-based chapter number within each region.
  const encounters = [
    { key: 'slowbronite', id: 70801, region: 'kanto', chapter: 5 },
    { key: 'gyaradosite', id: 71301, region: 'johto', chapter: 7 },
    { key: 'absolite', id: 73591, region: 'hoenn', chapter: 7 },
    { key: 'abomasite', id: 74601, region: 'sinnoh', chapter: 8 },
    { key: 'pidgeotite', id: 70181, region: 'kanto', chapter: 1 },
    { key: 'manectite', id: 73101, region: 'hoenn', chapter: 3 },
    { key: 'altarianite', id: 73341, region: 'hoenn', chapter: 5 },
    { key: 'glalitite', id: 73621, region: 'hoenn', chapter: 8 },
    { key: 'sharpedonite', id: 73191, region: 'hoenn', chapter: 9 },
  ];

  function weatherRoll(key, slot) {
    // WEATHER.chance uses FNV-1a followed by the MurmurHash3 finalizer.
    let hash = 2166136261;
    for (const char of 'mraid:' + key + '|' + slot) {
      hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    }
    hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
    hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  }

  function weatherSchedule(now) {
    const current = Math.floor(now / hour);
    const slots = [];
    for (let slot = current; slot <= current + 24; slot++) {
      const events = encounters.filter(({ key }) => {
        // Within a streak the client enables alternate hours, starting with the first.
        let streak = 0;
        while (streak < 16 && weatherRoll(key, slot - streak) < 0.075) streak++;
        return streak % 2 === 1;
      });
      if (!events.length) continue;
      slots.push({ start: slot * hour, active: slot === current, events });
      if (slot > current) break;
    }
    return slots;
  }

  // The event lasts one Paris calendar day. Once Tuesday ends, show the next one.
  function weeklyMega(day, ...candidates) {
    const date = new Date(day + 'T00:00:00Z');
    const daysUntilTuesday = (2 - date.getUTCDay() + 7) % 7;
    date.setUTCDate(date.getUTCDate() + daysUntilTuesday);
    const week = date.toISOString().slice(0, 10);
    const mega = candidates.find(entry => entry?.week === week
      && Number.isSafeInteger(entry.boss) && entry.boss > 0);
    return mega ? { week, boss: mega.boss } : null;
  }

  function createLoader(regions, request, storage) {
    let current;
    const key = 'pokecatch.dailyRaids';

    function validate(data) {
      const ids = {};
      for (const region of regions) {
        const id = data?.[region];
        if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Missing raid boss');
        ids[region] = id;
      }
      return ids;
    }

    async function read(day) {
      try {
        const cache = JSON.parse(storage?.read(key) || 'null');
        if (cache?.day === day) {
          const mega = weeklyMega(day, cache.mega);
          if (cache.mega === null || mega) return { ids: validate(cache.ids), mega };
        }
      } catch {
        // Ignore damaged or unavailable browser storage.
      }
      const response = await request(base + day + '.json', {
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Day file unavailable');
      const file = await response.json();
      if (file?.day !== day) throw new Error('Wrong game day');
      const ids = validate(file.raids?.days?.[day]);
      const result = { ids, mega: weeklyMega(day, file.mega, file.megaNext) };
      if (current?.day === day) storage?.write(key, JSON.stringify({ day, ...result }));
      return result;
    }

    return (day) => {
      if (current?.day !== day) {
        const promise = read(day).catch(error => {
          if (current?.promise === promise) current = null;
          throw error;
        });
        current = { day, promise };
      }
      return current.promise;
    };
  }

  function mount({ doc, regions, storage, t, regionName, renderBoss, openBoss, closeHelp }) {
    const host = doc.getElementById('raids');
    const dialog = doc.getElementById('dialog');
    const trigger = doc.getElementById('raid-trigger');
    const panel = doc.getElementById('raid-panel');
    const grid = doc.getElementById('raid-grid');
    const status = doc.getElementById('raid-status');
    const retry = doc.getElementById('raid-retry');
    const timer = doc.getElementById('raid-timer');
    const load = createLoader(regions, (url, opts) => root.fetch(url, opts), storage);
    let pinned = false;
    let hover;
    let ticker;
    let end;
    let generation = 0;

    const weather = doc.getElementById('weather-megas');
    const legendary = doc.getElementById('legendary-mega');
    const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    let weatherHour;

    function renderWeather(now) {
      const slots = weatherSchedule(now);
      weather.replaceChildren();
      for (const { start, active, events } of slots) {
        const group = doc.createElement('div');
        group.className = 'weather-group';
        const label = doc.createElement('div');
        label.className = 'weather-slot';
        const nextDay = new Date(start).toDateString() !== new Date(now).toDateString();
        const state = active ? t('raid.now') : nextDay ? t('raid.tomorrow') : t('raid.next');
        label.textContent = state + ' · ' + clock.format(start) + '–' + clock.format(start + hour);
        const list = doc.createElement('div');
        list.innerHTML = events.map(({ id, key, region, chapter }) => {
          const number = String(chapter).padStart(2, '0');
          return renderBoss(id, `${regionName(region)} · ${number} ${t(`raid.place.${key}`)}`);
        }).join('');
        group.append(label, list);
        weather.append(group);
      }
      if (!slots.length) weather.textContent = t('raid.none');
      weatherHour = Math.floor(now / hour);
    }

    async function refresh(day) {
      const token = ++generation;
      end = nextMidnight(day);
      doc.getElementById('raid-date').textContent = day.slice(5).replace('-', '/');
      status.textContent = t('raid.loading');
      retry.hidden = true;
      grid.replaceChildren();
      legendary.replaceChildren();
      legendary.hidden = true;
      const data = await load(day).catch(() => null);
      if (token !== generation || panel.hidden) return;
      if (Date.now() >= end) return tick();
      if (!data) {
        status.textContent = t('raid.error');
        retry.hidden = false;
        return;
      }
      status.textContent = '';
      grid.innerHTML = regions.map(region => renderBoss(data.ids[region], regionName(region), true)).join('');
      if (data.mega) {
        const { week, boss } = data.mega;
        const date = week.slice(5).replace('-', '/');
        const state = week === day ? t('raid.open') : t('raid.upcoming');
        legendary.innerHTML = renderBoss(boss, date + ' · ' + state);
      } else {
        legendary.textContent = t('raid.unavailable');
      }
      legendary.hidden = false;
    }

    function tick() {
      const now = Date.now();
      if (weatherHour !== Math.floor(now / hour)) renderWeather(now);
      if (now >= end) refresh(parisDay(now));
      const seconds = Math.max(0, Math.ceil((end - now) / 1000));
      timer.textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map(value => String(value).padStart(2, '0')).join(':');
    }

    function close() {
      clearTimeout(hover);
      clearInterval(ticker);
      pinned = false;
      panel.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
    }

    function open() {
      clearTimeout(hover);
      if (!panel.hidden) return;
      closeHelp();
      panel.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      refresh(parisDay(Date.now()));
      tick();
      ticker = setInterval(tick, 1000);
    }

    host.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(hover);
      if (panel.hidden) hover = setTimeout(open, 200);
    });
    host.addEventListener('pointerleave', () => {
      clearTimeout(hover);
      if (!pinned) hover = setTimeout(close, 180);
    });
    trigger.addEventListener('click', () => {
      if (pinned) return close();
      pinned = true;
      open();
    });
    retry.addEventListener('click', () => {
      trigger.focus({ preventScroll: true });
      refresh(parisDay(Date.now()));
      tick();
    });
    panel.addEventListener('click', event => {
      const item = event.target.closest('[data-raid-index]');
      if (!item) return;
      clearTimeout(hover);
      pinned = true;
      item.focus({ preventScroll: true });
      openBoss(Number(item.dataset.raidIndex), { fallbackFocus: trigger });
    });
    function closeOutside(event) {
      const path = event.composedPath();
      if (path.includes(host) || path.includes(dialog)) return;
      close();
    }
    doc.addEventListener('click', closeOutside);
    doc.addEventListener('focusin', closeOutside);
    doc.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || dialog?.open) return;
      if (panel.contains(doc.activeElement)) trigger.focus({ preventScroll: true });
      close();
    });

    function localize() {
      doc.getElementById('raid-label').textContent = t('raid.label');
      doc.getElementById('raid-title').textContent = t('raid.title');
      doc.getElementById('raid-reset').textContent = t('raid.reset');
      doc.getElementById('weather-title').textContent = t('raid.weather');
      doc.getElementById('weather-time').textContent = t('raid.local');
      doc.getElementById('legendary-title').textContent = t('raid.legendary');
      weatherHour = undefined;
      retry.textContent = t('raid.retry');
      if (!panel.hidden) {
        refresh(parisDay(Date.now()));
        tick();
      }
    }
    localize();
    host.hidden = false;
    return { localize };
  }

  const api = { mount, createLoader, weeklyMega, weatherSchedule, parisDay, nextMidnight };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PokeCatchRaids = api;
})(globalThis);
