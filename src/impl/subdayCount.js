export const MINUTE_MS = 60000;
export const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const MAX_DATE = 8640000000000000;
const OFFSET_PROBE_STEP_MS = 5 * DAY_MS;
const PERIODIC_STEP_MS = 28 * DAY_MS;
const MAX_SUBDAY_SCAN_SPAN_MS = 200 * 365 * DAY_MS;
// Earliest transition in IANA tzdb is 1844-12-31; all non-periodic rules end before 2100.
const HISTORICAL_START = Date.UTC(1840, 0, 1);
const FUTURE_BASE = Date.UTC(2100, 0, 1);
const GREGORIAN_400Y_MS = 146097 * DAY_MS;
const MAX_PERIODIC_CACHE_SIZE = 1024;
const MAX_CANONICAL_ZONE_CACHE_SIZE = 512;
// Last sub-minute offset in IANA tzdb ended in 1972 (Africa/Monrovia).
export const SUBMINUTE_OFFSET_CUTOFF_TS = 94694400000; // 1973-01-01T00:00:00.000Z

const periodicSubdayCache = new Map();
const canonicalZoneCache = new Map();
const builtinIanaInstances = new WeakSet();
const builtinSystemInstances = new WeakSet();
let defaultSystemFormatOffset = null;
let defaultSystemOffsetName = null;
let defaultSystemOffsetFn = null;
let defaultSystemNameGetter = null;
let defaultZoneIanaNameGetter = null;

export function registerBuiltinIanaZone(zone, proto) {
  if (Object.getPrototypeOf(zone) === proto) {
    builtinIanaInstances.add(zone);
  }
}

export function registerSystemZoneDefaults(
  offsetFn,
  formatOffsetFn,
  offsetNameFn,
  nameGetter,
  ianaNameGetter
) {
  if (defaultSystemOffsetFn === null && typeof offsetFn === "function") {
    defaultSystemOffsetFn = offsetFn;
  }
  if (defaultSystemFormatOffset === null && typeof formatOffsetFn === "function") {
    defaultSystemFormatOffset = formatOffsetFn;
  }
  if (defaultSystemOffsetName === null && typeof offsetNameFn === "function") {
    defaultSystemOffsetName = offsetNameFn;
  }
  if (defaultSystemNameGetter === null && typeof nameGetter === "function") {
    defaultSystemNameGetter = nameGetter;
  }
  if (defaultZoneIanaNameGetter === null && typeof ianaNameGetter === "function") {
    defaultZoneIanaNameGetter = ianaNameGetter;
  }
}

export function registerBuiltinSystemZone(zone, proto, formatOffsetFn, offsetNameFn) {
  if (Object.getPrototypeOf(zone) === proto) {
    builtinSystemInstances.add(zone);
    if (defaultSystemFormatOffset === null && typeof formatOffsetFn === "function") {
      defaultSystemFormatOffset = formatOffsetFn;
    }
    if (defaultSystemOffsetName === null && typeof offsetNameFn === "function") {
      defaultSystemOffsetName = offsetNameFn;
    }
  }
}

function getBuiltinTzdbZoneKind(zone) {
  if (builtinIanaInstances.has(zone) && zone.valid) {
    return "iana";
  }
  if (builtinSystemInstances.has(zone)) {
    return "system";
  }
  return null;
}

export function isBuiltinTzdbZone(zone) {
  return getBuiltinTzdbZoneKind(zone) !== null;
}

export function isBuiltinIanaZone(zone) {
  return getBuiltinTzdbZoneKind(zone) === "iana";
}

export function isDefaultSystemFormatOffset(zone) {
  return (
    builtinSystemInstances.has(zone) &&
    defaultSystemFormatOffset !== null &&
    zone.formatOffset === defaultSystemFormatOffset
  );
}

export function isDefaultSystemOffsetName(zone) {
  return (
    builtinSystemInstances.has(zone) &&
    defaultSystemOffsetName !== null &&
    zone.offsetName === defaultSystemOffsetName
  );
}

export function isDefaultSystemZoneName(zone) {
  if (
    !builtinSystemInstances.has(zone) ||
    defaultSystemNameGetter === null ||
    Object.prototype.hasOwnProperty.call(zone, "name")
  ) {
    return false;
  }
  const proto = Object.getPrototypeOf(zone);
  const desc = proto ? Object.getOwnPropertyDescriptor(proto, "name") : null;
  return Boolean(desc && desc.get === defaultSystemNameGetter);
}

export function isDefaultSystemIanaName(zone) {
  if (
    !isDefaultSystemZoneName(zone) ||
    defaultZoneIanaNameGetter === null ||
    Object.prototype.hasOwnProperty.call(zone, "ianaName")
  ) {
    return false;
  }
  const proto = Object.getPrototypeOf(zone);
  if (!proto || Object.prototype.hasOwnProperty.call(proto, "ianaName")) {
    return false;
  }
  const baseProto = Object.getPrototypeOf(proto);
  const desc = baseProto ? Object.getOwnPropertyDescriptor(baseProto, "ianaName") : null;
  return Boolean(desc && desc.get === defaultZoneIanaNameGetter);
}

export function defaultSystemOffset(ts) {
  return defaultSystemOffsetFn !== null ? defaultSystemOffsetFn(ts) : NaN;
}

function getPeriodicCacheKey(zone, zoneKind, unitMs) {
  const name = zoneKind === "iana" ? zone.zoneName : zone.name;
  if (typeof name !== "string" || name.length === 0) {
    return null;
  }
  if (zoneKind === "system" && name === "Etc/Unknown") {
    return null;
  }
  return `${zoneKind}|${name}|${unitMs}`;
}

function canonicalizeZoneName(name) {
  if (typeof name !== "string" || name.length === 0 || name === "Etc/Unknown") {
    return null;
  }
  const cached = canonicalZoneCache.get(name);
  if (cached !== undefined) {
    return cached;
  }
  let canonical = null;
  try {
    const opts = Object.create(null);
    opts.timeZone = name;
    const resolved = new Intl.DateTimeFormat("en-US", opts).resolvedOptions().timeZone;
    if (typeof resolved === "string" && resolved.length > 0 && resolved !== "Etc/Unknown") {
      canonical = resolved;
    }
  } catch (err) {
    canonical = null;
  }
  if (canonical !== null) {
    if (canonicalZoneCache.size >= MAX_CANONICAL_ZONE_CACHE_SIZE) {
      canonicalZoneCache.clear();
    }
    canonicalZoneCache.set(name, canonical);
  }
  return canonical;
}

export function resetSubdayCache() {
  periodicSubdayCache.clear();
  canonicalZoneCache.clear();
}

export function safeZoneOffset(zone, ts) {
  let o = zone.offset(ts);
  if (Number.isNaN(o)) {
    if (ts > MAX_DATE - DAY_MS) {
      o = zone.offset(ts - DAY_MS);
    } else if (ts < -MAX_DATE + DAY_MS) {
      o = zone.offset(ts + DAY_MS);
    }
  }
  return o;
}

function offsetsMatchForEffectiveZone(zoneKind, zoneO, otherKind, otherO, ts) {
  if (zoneO === otherO) {
    return true;
  }
  // Pre-1973 historical LMT offsets can have sub-minute IANA values while
  // SystemZone (Date.prototype.getTimezoneOffset) truncates to integer minutes.
  if (
    zoneKind !== otherKind &&
    ts < SUBMINUTE_OFFSET_CUTOFF_TS &&
    Number.isFinite(zoneO) &&
    Number.isFinite(otherO)
  ) {
    const sysO = zoneKind === "system" ? zoneO : otherO;
    const ianaO = zoneKind === "iana" ? zoneO : otherO;
    return Number.isInteger(sysO) && Math.abs(sysO - ianaO) < 1;
  }
  return false;
}

export function sameEffectiveZone(start, end) {
  if (start.zone.equals(end.zone)) {
    if (start.zone.type === "system" || end.zone.type === "system") {
      if (start.zone !== end.zone && !end.zone.equals(start.zone)) {
        return false;
      }
      const startLiveO = safeZoneOffset(start.zone, start.ts);
      const endLiveO =
        start.zone === end.zone && start.ts === end.ts
          ? startLiveO
          : safeZoneOffset(end.zone, end.ts);
      return startLiveO === start.o && endLiveO === end.o;
    }
    return true;
  }
  const startKind = getBuiltinTzdbZoneKind(start.zone);
  if (startKind === null) {
    return false;
  }
  const endKind = getBuiltinTzdbZoneKind(end.zone);
  if (endKind === null) {
    return false;
  }
  const startCanonical = canonicalizeZoneName(
    startKind === "iana" ? start.zone.zoneName : start.zone.name
  );
  if (startCanonical === null) {
    return false;
  }
  const endCanonical = canonicalizeZoneName(endKind === "iana" ? end.zone.zoneName : end.zone.name);
  if (endCanonical === null || startCanonical !== endCanonical) {
    return false;
  }
  if (
    safeZoneOffset(start.zone, start.ts) !== start.o ||
    safeZoneOffset(end.zone, end.ts) !== end.o
  ) {
    return false;
  }
  return (
    offsetsMatchForEffectiveZone(
      startKind,
      safeZoneOffset(start.zone, end.ts),
      endKind,
      end.o,
      end.ts
    ) &&
    offsetsMatchForEffectiveZone(
      endKind,
      safeZoneOffset(end.zone, start.ts),
      startKind,
      start.o,
      start.ts
    )
  );
}

// Find the exact transition millisecond hi in (lo, hi] where offset(hi) !== loO.
export function findTransition(zone, lo, hi, loO) {
  if (hi - lo > HOUR_MS) {
    let hLo = Math.floor(lo / HOUR_MS);
    let hHi = Math.floor(hi / HOUR_MS);
    while (hHi - hLo > 1) {
      const hMid = hLo + Math.floor((hHi - hLo) / 2);
      const midO = safeZoneOffset(zone, hMid * HOUR_MS);
      if (Number.isNaN(midO)) {
        return NaN;
      }
      if (midO === loO) {
        hLo = hMid;
      } else {
        hHi = hMid;
      }
    }
    const tLeft = Math.max(lo, hLo * HOUR_MS);
    const tRight = Math.min(hi, hHi * HOUR_MS);
    if (tRight > tLeft) {
      const rightO = safeZoneOffset(zone, tRight);
      if (Number.isNaN(rightO)) {
        return NaN;
      }
      if (rightO !== loO) {
        const beforeRightO = safeZoneOffset(zone, tRight - 1);
        if (Number.isNaN(beforeRightO)) {
          return NaN;
        }
        if (beforeRightO === loO) {
          return tRight;
        }
        lo = tLeft;
        hi = tRight - 1;
      } else {
        lo = tRight;
      }
    }
  }

  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const midO = safeZoneOffset(zone, mid);
    if (Number.isNaN(midO)) {
      return NaN;
    }
    if (midO === loO) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi;
}

export function singleOffsetCount(firstTs, lastTs, o, unitMs) {
  const oMs = Math.round(o * MINUTE_MS);
  return Math.floor((lastTs + oMs) / unitMs) - Math.floor((firstTs + oMs) / unitMs) + 1;
}

function sameSubdayBucket(zone, t1, t2, unitMs) {
  const o1 = safeZoneOffset(zone, t1);
  const o2 = safeZoneOffset(zone, t2);
  if (Number.isNaN(o1) || Number.isNaN(o2) || o1 !== o2) {
    return 0;
  }
  const oMs = Math.round(o1 * MINUTE_MS);
  return Math.floor((t1 + oMs) / unitMs) === Math.floor((t2 + oMs) / unitMs) ? 1 : 0;
}

function scanSubdayRange(zone, firstTs, lastTs, firstO, unitMs, stepMs) {
  let total = 0;
  let segStart = firstTs;
  let cursor = firstTs;
  let curO = firstO;

  while (segStart <= lastTs) {
    const probe = Math.min(lastTs, cursor + stepMs);
    const probeO = safeZoneOffset(zone, probe);
    if (Number.isNaN(probeO)) {
      return NaN;
    }

    if (probeO === curO) {
      if (probe === lastTs) {
        total += singleOffsetCount(segStart, lastTs, curO, unitMs);
        break;
      }
      cursor = probe;
    } else {
      const hi = findTransition(zone, cursor, probe, curO);
      if (Number.isNaN(hi)) {
        return NaN;
      }
      total += singleOffsetCount(segStart, hi - 1, curO, unitMs);
      segStart = hi;
      cursor = hi;
      curO = safeZoneOffset(zone, hi);
      if (Number.isNaN(curO)) {
        return NaN;
      }
    }
  }

  return total;
}

function getPeriodicInfo(zone, zoneKind, unitMs) {
  const key = getPeriodicCacheKey(zone, zoneKind, unitMs);
  let info;
  if (key !== null) {
    info = periodicSubdayCache.get(key);
    if (info !== undefined) {
      return info;
    }
  }

  const yearEnd = Date.UTC(2101, 0, 1);
  const jan1O = safeZoneOffset(zone, FUTURE_BASE);
  let cursor = FUTURE_BASE;
  let curO = jan1O;
  let aligned = !Number.isNaN(jan1O);
  let yearlyExtra = 0;
  let nearYearBoundary = Number.isNaN(jan1O);
  const margin = 15 * DAY_MS;

  while (cursor < yearEnd && !Number.isNaN(curO)) {
    const probe = Math.min(yearEnd, cursor + PERIODIC_STEP_MS);
    const probeO = safeZoneOffset(zone, probe);
    if (Number.isNaN(probeO)) {
      aligned = false;
      nearYearBoundary = true;
      break;
    }
    if (probeO !== curO) {
      const T = findTransition(zone, cursor, probe, curO);
      if (Number.isNaN(T)) {
        aligned = false;
        nearYearBoundary = true;
        break;
      }
      const postO = safeZoneOffset(zone, T);
      if (Number.isNaN(postO)) {
        aligned = false;
        nearYearBoundary = true;
        break;
      }
      const preMs = Math.round(curO * MINUTE_MS);
      const postMs = Math.round(postO * MINUTE_MS);
      if ((postMs - preMs) % unitMs !== 0 || (T + preMs) % unitMs !== 0) {
        aligned = false;
      }
      yearlyExtra += Math.floor((T - 1 + preMs) / unitMs) - Math.floor((T + postMs) / unitMs) + 1;
      if (T - FUTURE_BASE < margin || yearEnd - T < margin) {
        nearYearBoundary = true;
      }
      cursor = T;
      curO = postO;
    } else {
      cursor = probe;
    }
  }

  const endO = safeZoneOffset(zone, yearEnd);
  const canUseYearly = !aligned && !nearYearBoundary && endO === jan1O;

  info = {
    aligned,
    canUseYearly,
    jan1O,
    yearlyExtra,
    cycleInc: null,
    histFullCount: null,
  };
  if (key !== null) {
    if (periodicSubdayCache.size >= MAX_PERIODIC_CACHE_SIZE) {
      periodicSubdayCache.clear();
    }
    periodicSubdayCache.set(key, info);
  }
  return info;
}

function countPeriodicSegment(zone, zoneKind, firstTs, lastTs, firstO, unitMs) {
  const info = getPeriodicInfo(zone, zoneKind, unitMs);
  if (info.aligned) {
    return singleOffsetCount(firstTs, lastTs, firstO, unitMs);
  }

  if (info.canUseYearly) {
    const y1 = new Date(firstTs).getUTCFullYear();
    const y2 = new Date(lastTs).getUTCFullYear();
    if (y2 - y1 <= 1) {
      return scanSubdayRange(zone, firstTs, lastTs, firstO, unitMs, PERIODIC_STEP_MS);
    }
    const midStart = Date.UTC(y1 + 1, 0, 1);
    const midEnd = Date.UTC(y2, 0, 1) - 1;
    const fullYears = y2 - y1 - 1;
    const lastYearStart = midEnd + 1;
    const lastYearO = safeZoneOffset(zone, lastYearStart);
    if (Number.isNaN(lastYearO)) {
      return NaN;
    }

    let total = scanSubdayRange(zone, firstTs, midStart - 1, firstO, unitMs, PERIODIC_STEP_MS);
    total -= sameSubdayBucket(zone, midStart - 1, midStart, unitMs);
    total += singleOffsetCount(midStart, midEnd, info.jan1O, unitMs) + fullYears * info.yearlyExtra;
    total -= sameSubdayBucket(zone, midEnd, lastYearStart, unitMs);
    total += scanSubdayRange(zone, lastYearStart, lastTs, lastYearO, unitMs, PERIODIC_STEP_MS);
    return total;
  }

  // Fallback for any zone whose post-2100 rule transitions near Jan 1: exact 400-year period.
  const span = lastTs - firstTs;
  const fullCycles = Math.floor(span / GREGORIAN_400Y_MS);
  const rem = span - fullCycles * GREGORIAN_400Y_MS;

  let cycleInc = 0;
  if (fullCycles > 0) {
    if (info.cycleInc === null) {
      const oBase = safeZoneOffset(zone, FUTURE_BASE);
      if (Number.isNaN(oBase)) {
        return NaN;
      }
      const cycleCount = scanSubdayRange(
        zone,
        FUTURE_BASE,
        FUTURE_BASE + GREGORIAN_400Y_MS,
        oBase,
        unitMs,
        PERIODIC_STEP_MS
      );
      if (Number.isNaN(cycleCount)) {
        return NaN;
      }
      info.cycleInc = cycleCount - 1;
    }
    cycleInc = info.cycleInc;
  }

  const shift = firstTs - FUTURE_BASE;
  const aCycles = Math.floor(shift / GREGORIAN_400Y_MS);
  const a0 = FUTURE_BASE + (shift - aCycles * GREGORIAN_400Y_MS);
  const o0 = safeZoneOffset(zone, a0);
  if (Number.isNaN(o0)) {
    return NaN;
  }
  return fullCycles * cycleInc + scanSubdayRange(zone, a0, a0 + rem, o0, unitMs, PERIODIC_STEP_MS);
}

// Count distinct local (unitSlot, offset) buckets touched by [firstTs, lastTs] in zone.
export function countSubDayUnitsInZone(zone, firstTs, lastTs, firstO, unitMs) {
  if (zone.isUniversal) {
    return singleOffsetCount(firstTs, lastTs, firstO, unitMs);
  }

  const zoneKind = getBuiltinTzdbZoneKind(zone);
  if (zoneKind === null) {
    if (lastTs - firstTs > MAX_SUBDAY_SCAN_SPAN_MS) {
      return singleOffsetCount(firstTs, lastTs, firstO, unitMs);
    }
    return scanSubdayRange(zone, firstTs, lastTs, firstO, unitMs, OFFSET_PROBE_STEP_MS);
  }

  // Additive 3-segment decomposition anchored at 1840-01-01Z and 2100-01-01Z.
  let total = 0;
  let hasPrev = false;
  let prevEnd = 0;

  if (firstTs < HISTORICAL_START) {
    const s1End = Math.min(lastTs, HISTORICAL_START - 1);
    total += singleOffsetCount(firstTs, s1End, firstO, unitMs);
    hasPrev = true;
    prevEnd = s1End;
  }

  if (firstTs < FUTURE_BASE && lastTs >= HISTORICAL_START) {
    const s2Start = Math.max(firstTs, HISTORICAL_START);
    const s2End = Math.min(lastTs, FUTURE_BASE - 1);
    if (hasPrev) {
      total -= sameSubdayBucket(zone, prevEnd, s2Start, unitMs);
    }
    if (s2Start === HISTORICAL_START && s2End === FUTURE_BASE - 1) {
      const info = getPeriodicInfo(zone, zoneKind, unitMs);
      if (info.histFullCount === null) {
        const s2O = s2Start === firstTs ? firstO : safeZoneOffset(zone, s2Start);
        if (Number.isNaN(s2O)) {
          return NaN;
        }
        const fullCount = scanSubdayRange(zone, s2Start, s2End, s2O, unitMs, OFFSET_PROBE_STEP_MS);
        if (Number.isNaN(fullCount)) {
          return NaN;
        }
        info.histFullCount = fullCount;
      }
      total += info.histFullCount;
    } else {
      const s2O = s2Start === firstTs ? firstO : safeZoneOffset(zone, s2Start);
      if (Number.isNaN(s2O)) {
        return NaN;
      }
      total += scanSubdayRange(zone, s2Start, s2End, s2O, unitMs, OFFSET_PROBE_STEP_MS);
    }
    hasPrev = true;
    prevEnd = s2End;
  }

  if (lastTs >= FUTURE_BASE) {
    const s3Start = Math.max(firstTs, FUTURE_BASE);
    const s3O = s3Start === firstTs ? firstO : safeZoneOffset(zone, s3Start);
    if (Number.isNaN(s3O)) {
      return NaN;
    }
    if (hasPrev) {
      total -= sameSubdayBucket(zone, prevEnd, s3Start, unitMs);
    }
    total += countPeriodicSegment(zone, zoneKind, s3Start, lastTs, s3O, unitMs);
  }

  return total;
}
