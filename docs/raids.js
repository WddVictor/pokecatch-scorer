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

  // 0.6.35 MegaChapters adds natural rain and snow for these routes.
  // WEATHER.roll uses the global chapter index and sums the region-adjusted
  // weights of the chapter's routes. Keep the client's insertion order.
  const naturalWeather = {
    slowbronite: { seed: 'ch4', when: 'rain', weights: { rain: 8, storm: 2 } }, // Route 12-13
    glalitite: { seed: 'ch38', when: 'snow', weights: { rain: 8, sun: 5, storm: 2, fog: 3, snow: 1 } }, // Mt. Pyre summit
    sharpedonite: { seed: 'ch39', when: 'rain', weights: { rain: 6, sun: 5, storm: 1.5 } }, // Route 124
  };

  function fnv1a(seed) {
    let hash = 2166136261;
    for (const char of seed) {
      hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    }
    return hash >>> 0;
  }

  function weatherRoll(seed) {
    // WEATHER.chance uses FNV-1a followed by the MurmurHash3 finalizer.
    let hash = fnv1a(seed);
    hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
    hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  }

  function passesWeatherRoll(seed, slot, threshold, limit) {
    // Each client roll enables alternate hours within its own streak.
    let streak = 0;
    while (streak < limit && weatherRoll(seed + '|' + (slot - streak)) < threshold) streak++;
    return streak % 2 === 1;
  }

  function isNight(date) {
    const localHour = date.getHours();
    return localHour < 8 || localHour >= 20;
  }

  function hasNaturalWeather(config, slot, night) {
    if (!config || !passesWeatherRoll(config.seed, slot, 0.54, 64)) return false;
    const weights = Object.entries(config.weights).filter(([weather]) => weather !== 'sun' || !night);
    const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
    let roll = weatherRoll(slot + '|' + config.seed) * total;
    // The target routes support their required weather directly. The client's
    // fallbacks for other results cannot produce the required weather here.
    for (const [weather, weight] of weights) {
      roll -= weight;
      if (roll <= 0) return weather === config.when;
    }
    return false;
  }

  function weatherEvents(slot, night) {
    return encounters.filter(({ key }) => passesWeatherRoll('mraid:' + key, slot, 0.075, 16)
      || hasNaturalWeather(naturalWeather[key], slot, night));
  }

  function weatherIntervals(slot) {
    const start = slot * hour;
    const end = start + hour;
    const night = isNight(new Date(start));
    const events = weatherEvents(slot, night);
    if (night === isNight(new Date(end - 1))) return [{ start, end, events }];

    const later = weatherEvents(slot, !night);
    if (later.length === events.length && later.every((event, i) => event === events[i])) {
      return [{ start, end, events }];
    }

    // In some time zones 08:00 or 20:00 local time falls inside a UTC hour.
    let low = start;
    let high = end - 1;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (isNight(new Date(mid)) === night) low = mid;
      else high = mid;
    }
    return [{ start, end: high, events }, { start: high, end, events: later }];
  }

  function weatherSchedule(now, { all = false } = {}) {
    const current = Math.floor(now / hour);
    const slots = [];
    for (let slot = current; slot <= current + 24; slot++) {
      for (const interval of weatherIntervals(slot)) {
        const { start, end, events } = interval;
        if (!events.length || end <= now || start > now + 24 * hour) continue;
        const active = start <= now;
        slots.push({ ...interval, active });
        if (!all && !active) return slots;
      }
    }
    return slots;
  }

  function weatherForecast(now) {
    return weatherSchedule(now, { all: true });
  }

  function marketRoll(slot) {
    // WorldTrade uses the first Mulberry32 sample for this UTC hour.
    const seed = (fnv1a('mood:' + slot) + 0x6D2B79F5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  function marketSchedule(now, { rushThreshold, goldenHours }) {
    const current = Math.floor(now / hour);
    const slots = [];
    for (let slot = current; slot <= current + 24; slot++) {
      const start = slot * hour;
      if (marketRoll(slot) >= rushThreshold || goldenHours.includes(new Date(start).toISOString().slice(0, 13))) {
        slots.push({ start, active: slot === current });
      }
    }
    return slots;
  }

  const localDate = value => value.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit' });
  const timeOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

  function forecastTime(start, now, t, end = start + hour) {
    const from = new Date(start);
    const to = new Date(end);
    const today = new Date(now);
    const tomorrow = new Date(now);
    tomorrow.setDate(today.getDate() + 1);
    const day = from.toDateString() === today.toDateString() ? t('raid.today')
      : from.toDateString() === tomorrow.toDateString() ? t('raid.tomorrow') : localDate(from);
    const options = { ...timeOptions };
    // Disambiguate a repeated hour when daylight saving time ends.
    if (from.getTimezoneOffset() !== to.getTimezoneOffset()) options.timeZoneName = 'shortOffset';
    const clock = new Intl.DateTimeFormat('en-GB', options);
    const endDate = from.toDateString() === to.toDateString() ? '' : localDate(to) + ' ';
    return { day, range: clock.format(from) + '–' + endDate + clock.format(to) };
  }

  function legendaryStart(week) {
    const previousDay = new Date(Date.parse(week) - 24 * hour).toISOString().slice(0, 10);
    return nextMidnight(previousDay);
  }

  const legendaryGroups = [[71501, 71502], [77191], [73801, 73811], [73821, 73831, 73841]];

  function legendaryBosses(boss) {
    return legendaryGroups.find(group => group.includes(boss))?.slice() ?? [boss];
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

  function mount({ doc, regions, market, storage, t, regionName, renderBoss, openBoss, closeHelp }) {
    const host = doc.getElementById('raids');
    const dialog = doc.getElementById('dialog');
    const trigger = doc.getElementById('raid-trigger');
    const panel = doc.getElementById('raid-panel');
    const grid = doc.getElementById('raid-grid');
    const status = doc.getElementById('raid-status');
    const retry = doc.getElementById('raid-retry');
    const load = createLoader(regions, (url, opts) => root.fetch(url, opts), storage);
    let pinned = false;
    let hover;
    let moreHover;
    let morePinned = false;
    let ticker;
    let end;
    let generation = 0;

    const weather = doc.getElementById('weather-megas');
    const weatherHint = doc.getElementById('weather-hint');
    const weatherMore = doc.getElementById('weather-more');
    const weatherPopover = doc.getElementById('weather-popover');
    const weatherForecastList = doc.getElementById('weather-forecast');
    const weatherPopoverTitle = doc.getElementById('weather-popover-title');
    const weatherWindow = doc.getElementById('weather-window');
    const marketSection = market && doc.getElementById('market-section');
    const marketSlots = doc.getElementById('market-slots');
    const legendary = doc.getElementById('legendary-mega');
    const legendaryTime = doc.getElementById('legendary-time');
    let forecastHour;
    let forecastOffset;
    let forecastDate;
    let forecastNight;

    function slotLabel(range, active) {
      const row = doc.createElement('div');
      row.className = 'forecast-slot';
      const time = doc.createElement('strong');
      time.textContent = range;
      row.append(time);
      if (active) {
        const state = doc.createElement('span');
        state.textContent = t('raid.now');
        row.classList.add('is-active');
        row.append(state);
      }
      return row;
    }

    function renderMarket(now) {
      const slots = marketSchedule(now, market);
      marketSlots.replaceChildren();
      let currentDay;
      let times;
      for (const { start, active } of slots) {
        const { day, range } = forecastTime(start, now, t);
        if (day !== currentDay) {
          const group = doc.createElement('div');
          group.className = 'market-day';
          times = doc.createElement('div');
          group.append(day, times);
          marketSlots.append(group);
          currentDay = day;
        }
        times.append(slotLabel(range, active));
      }
      if (!slots.length) marketSlots.textContent = t('raid.marketNone');
    }

    function renderWeatherEntries(container, slots, now, grouped = false) {
      container.replaceChildren();
      for (const slot of slots) {
        const { day, range } = forecastTime(slot.start, now, t, slot.end);
        const label = slotLabel(range, slot.active);
        label.prepend(day);
        const list = doc.createElement('div');
        list.className = 'weather-list';
        list.innerHTML = slot.events.map(({ id, key, region, chapter }) => {
          const number = String(chapter).padStart(2, '0');
          return renderBoss(id, `${regionName(region)} · ${number} ${t(`raid.place.${key}`)}`);
        }).join('');
        if (grouped) {
          const group = doc.createElement('div');
          group.className = 'weather-popover-group';
          group.append(label, list);
          container.append(group);
        } else {
          container.append(label, list);
        }
      }
    }

    function setWeatherMoreExpanded(expanded) {
      if (!weatherMore) return;
      weatherMore.setAttribute?.('aria-expanded', String(expanded));
    }

    function positionWeatherMore() {
      if (!weatherMore || !weatherPopover) return;
      if (!(root.innerWidth <= 900)) {
        weatherPopover.style.removeProperty?.('top');
        weatherPopover.style.removeProperty?.('max-height');
        return;
      }
      const anchor = weatherMore.closest?.('.header-inner') || weatherPopover.offsetParent;
      if (!anchor) return;
      const anchorRect = anchor.getBoundingClientRect();
      const top = Math.round(weatherMore.getBoundingClientRect().bottom - anchorRect.top + 4);
      weatherPopover.style.top = top + 'px';
      const viewport = root.innerHeight || doc.documentElement?.clientHeight || 780;
      weatherPopover.style.maxHeight = Math.max(180, Math.round(viewport - anchorRect.top - top - 12)) + 'px';
    }

    function showWeatherMore() {
      if (!weatherMore || !weatherPopover || weatherMore.hidden) return;
      clearTimeout(moreHover);
      positionWeatherMore();
      weatherPopover.hidden = false;
      setWeatherMoreExpanded(true);
    }

    function hideWeatherMore() {
      clearTimeout(moreHover);
      morePinned = false;
      if (weatherPopover) weatherPopover.hidden = true;
      setWeatherMoreExpanded(false);
    }

    function closeWeatherMoreLater() {
      clearTimeout(moreHover);
      if (morePinned) return;
      moreHover = setTimeout(hideWeatherMore, 260);
    }

    function renderWeather(now) {
      const preview = weatherSchedule(now);
      renderWeatherEntries(weather, preview, now);
      if (!preview.length) weather.textContent = t('raid.none');

      const forecast = weatherForecast(now);
      if (weatherForecastList) {
        renderWeatherEntries(weatherForecastList, forecast, now, true);
        if (!forecast.length) weatherForecastList.textContent = t('raid.none');
      }
      const hasMore = forecast.length > preview.length;
      if (weatherMore) weatherMore.hidden = !hasMore;
      if (!hasMore) hideWeatherMore();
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
      const active = data.mega?.week === day;
      if (data.mega) {
        const { week, boss } = data.mega;
        const start = new Date(legendaryStart(week));
        const state = active ? ' · ' + t('raid.now') : ' ' + start.toLocaleTimeString('en-GB', timeOptions);
        const caption = localDate(start) + state;
        if (legendaryTime) {
          legendaryTime.classList.toggle('is-active', active);
          legendaryTime.title = week + ' · ' + (active ? t('raid.open') : t('raid.upcoming'));
          legendaryTime.textContent = caption;
        }
        legendary.innerHTML = legendaryBosses(boss)
          .map((id, index) => renderBoss(id, !legendaryTime && index === 0 ? caption : ''))
          .join('');
      } else {
        if (legendaryTime) {
          legendaryTime.title = '';
          legendaryTime.textContent = '';
        }
        legendary.textContent = t('raid.unavailable');
      }
      legendary.hidden = false;
    }

    function tick() {
      const now = Date.now();
      const slot = Math.floor(now / hour);
      const local = new Date(now);
      const offset = local.getTimezoneOffset();
      const offsetChanged = forecastOffset !== undefined && forecastOffset !== offset;
      const night = isNight(local);
      const forecastChanged = forecastHour !== slot || offsetChanged || forecastDate !== local.getDate();
      // Local midnight and weather's day/night transitions can fall between UTC hours.
      if (forecastChanged || forecastNight !== night) {
        renderWeather(now);
        if (marketSection && forecastChanged) renderMarket(now);
        forecastHour = slot;
        forecastOffset = offset;
        forecastDate = local.getDate();
        forecastNight = night;
      }
      if (now >= end || (offsetChanged && !legendary.hidden)) refresh(parisDay(now));
    }

    function close() {
      clearTimeout(hover);
      hideWeatherMore();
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
      if (!morePinned) closeWeatherMoreLater();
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
    function activateBoss(event) {
      const item = event.target.closest('[data-raid-index]');
      if (!item) return;
      clearTimeout(hover);
      pinned = true;
      const inPopover = Boolean(weatherPopover?.contains(item));
      if (inPopover) {
        morePinned = true;
        showWeatherMore();
      } else {
        hideWeatherMore();
      }
      item.focus({ preventScroll: true });
      openBoss(Number(item.dataset.raidIndex), {
        fallbackFocus: inPopover ? weatherMore || trigger : trigger,
      });
    }
    panel.addEventListener('click', activateBoss);
    weatherPopover?.addEventListener('click', activateBoss);

    if (weatherMore && weatherPopover) {
      weatherMore.addEventListener('pointerenter', event => {
        if (event.pointerType !== 'mouse') return;
        showWeatherMore();
      });
      weatherPopover.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse') clearTimeout(moreHover);
      });
      weatherPopover.addEventListener('pointerleave', event => {
        if (event.pointerType === 'mouse') closeWeatherMoreLater();
      });
      weatherMore.addEventListener('focus', showWeatherMore);
      weatherMore.addEventListener('blur', () => {
        setTimeout(() => {
          if (morePinned) return;
          if (weatherMore.contains?.(doc.activeElement) || weatherPopover.contains?.(doc.activeElement)) return;
          hideWeatherMore();
        }, 0);
      });
      weatherMore.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (morePinned) {
          hideWeatherMore();
        } else {
          morePinned = true;
          pinned = true;
          trigger.setAttribute('aria-expanded', 'true');
          showWeatherMore();
        }
      });
      host.addEventListener('focusin', event => {
        if (morePinned) return;
        if (!weatherMore.contains?.(event.target) && !weatherPopover.contains?.(event.target)) {
          hideWeatherMore();
        }
      });
      root.addEventListener?.('resize', () => {
        if (!weatherPopover.hidden) positionWeatherMore();
      });
    }
    function closeOutside(event) {
      const path = event.composedPath();
      if (path.includes(host) || path.includes(dialog)) return;
      close();
    }
    doc.addEventListener('click', closeOutside);
    doc.addEventListener('focusin', closeOutside);
    doc.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || dialog?.open) return;
      if (weatherPopover && !weatherPopover.hidden) {
        const inside = weatherPopover.contains?.(doc.activeElement);
        if (inside) weatherMore?.focus({ preventScroll: true });
        hideWeatherMore();
        return;
      }
      if (panel.contains(doc.activeElement)) trigger.focus({ preventScroll: true });
      close();
    });

    function localize() {
      doc.getElementById('raid-label').textContent = t('raid.label');
      doc.getElementById('raid-title').textContent = t('raid.title');
      doc.getElementById('weather-title').textContent = t('raid.weather');
      if (weatherHint) weatherHint.textContent = t('raid.weatherHint');
      if (weatherMore) {
        weatherMore.title = t('raid.more');
        weatherMore.setAttribute?.('aria-label', t('raid.more'));
      }
      if (weatherPopoverTitle) weatherPopoverTitle.textContent = t('raid.weather');
      if (weatherWindow) weatherWindow.textContent = t('raid.marketWindow');
      doc.getElementById('legendary-title').textContent = t('raid.legendary');
      if (marketSection) {
        doc.getElementById('market-title').textContent = t('raid.market');
        doc.getElementById('market-time').textContent = t('raid.marketWindow');
        marketSection.hidden = false;
      }
      forecastHour = undefined;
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

  const api = {
    mount, createLoader, weeklyMega, legendaryStart, legendaryBosses, weatherSchedule, weatherForecast, marketSchedule, forecastTime, parisDay, nextMidnight,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PokeCatchRaids = api;
})(globalThis);
