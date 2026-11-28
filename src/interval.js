import DateTime, { friendlyDateTime, parseDataToDateTime } from "./datetime.js";
import Duration from "./duration.js";
import Settings from "./settings.js";
import { InvalidArgumentError, InvalidDateTimeError, InvalidIntervalError } from "./errors.js";
import Invalid from "./impl/invalid.js";
import Formatter from "./impl/formatter.js";
import * as Formats from "./impl/formats.js";
import { parseISOIntervalEnd } from "./impl/regexParser.js";
import { floorMod } from "./impl/util.js";

const INVALID = "Invalid Interval";
const MINUTE_MS = 60000;
const HOUR_MS = 3600000;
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
// Last sub-minute offset in IANA tzdb ended in 1972 (Africa/Monrovia).
const SUBMINUTE_OFFSET_CUTOFF_TS = 94694400000; // 1973-01-01T00:00:00.000Z

const periodicSubdayCache = new Map();

// Howard Hinnant's proleptic Gregorian civil_from_days:
// maps integer day number since 1970-01-01 to { year, month } without Date.UTC.
function civilYearMonthFromDayNumber(z) {
  const zz = z + 719468;
  const era = Math.floor(zz / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365
  );
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const month = mp + (mp < 10 ? 3 : -9);
  const year = y + (month <= 2 ? 1 : 0);
  return { year, month };
}

function safeZoneOffset(zone, ts) {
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

// Find the exact transition millisecond hi in (lo, hi] where offset(hi) !== loO.
function findTransition(zone, lo, hi, loO) {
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

function singleOffsetCount(firstTs, lastTs, o, unitMs) {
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

function getPeriodicInfo(zone, unitMs) {
  const key = `${zone.type}|${zone.name}|${unitMs}`;
  let info = periodicSubdayCache.get(key);
  if (info !== undefined) {
    return info;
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
  if (periodicSubdayCache.size >= MAX_PERIODIC_CACHE_SIZE) {
    periodicSubdayCache.clear();
  }
  periodicSubdayCache.set(key, info);
  return info;
}

function countPeriodicSegment(zone, firstTs, lastTs, firstO, unitMs) {
  const info = getPeriodicInfo(zone, unitMs);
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
function countSubDayUnitsInZone(zone, firstTs, lastTs, firstO, unitMs) {
  if (zone.isUniversal) {
    return singleOffsetCount(firstTs, lastTs, firstO, unitMs);
  }

  if (zone.type !== "iana" && zone.type !== "system") {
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
      const info = getPeriodicInfo(zone, unitMs);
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
    total += countPeriodicSegment(zone, s3Start, lastTs, s3O, unitMs);
  }

  return total;
}

function safePlus(dt, dur) {
  try {
    return dt.plus(dur);
  } catch (e) {
    if (e instanceof InvalidDateTimeError) {
      return null;
    }
    throw e;
  }
}

// checks if the start is equal to or before the end
function validateStartEnd(start, end) {
  if (!start || !start.isValid) {
    return Interval.invalid("missing or invalid start");
  } else if (!end || !end.isValid) {
    return Interval.invalid("missing or invalid end");
  } else if (end < start) {
    return Interval.invalid(
      "end before start",
      `The end of an interval must be after its start, but you had start=${start.toISO()} and end=${end.toISO()}`
    );
  } else {
    return null;
  }
}

function splitISOInterval(text) {
  if (typeof text !== "string") {
    return [null, null];
  }

  let depth = 0;
  let slashIndex = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "[") {
      depth++;
    } else if (ch === "]") {
      if (depth === 0) {
        return [null, null];
      }
      depth--;
    } else if (ch === "/" && depth === 0) {
      if (slashIndex !== -1) {
        return [null, null];
      }
      slashIndex = i;
    }
  }

  if (depth !== 0 || slashIndex <= 0 || slashIndex === text.length - 1) {
    return [null, null];
  }

  return [text.slice(0, slashIndex), text.slice(slashIndex + 1)];
}

/**
 * An Interval object represents a half-open interval of time, where each endpoint is a {@link DateTime}. Conceptually, it's a container for those two endpoints, accompanied by methods for creating, parsing, interrogating, comparing, transforming, and formatting them.
 *
 * Here is a brief overview of the most commonly used methods and getters in Interval:
 *
 * * **Creation** To create an Interval, use {@link Interval.fromDateTimes}, {@link Interval.after}, {@link Interval.before}, or {@link Interval.fromISO}.
 * * **Accessors** Use {@link Interval#start} and {@link Interval#end} to get the start and end.
 * * **Interrogation** To analyze the Interval, use {@link Interval#count}, {@link Interval#length}, {@link Interval#hasSame}, {@link Interval#contains}, {@link Interval#isAfter}, or {@link Interval#isBefore}.
 * * **Transformation** To create other Intervals out of this one, use {@link Interval#set}, {@link Interval#splitAt}, {@link Interval#splitBy}, {@link Interval#divideEqually}, {@link Interval.merge}, {@link Interval.xor}, {@link Interval#union}, {@link Interval#intersection}, or {@link Interval#difference}.
 * * **Comparison** To compare this Interval to another one, use {@link Interval#equals}, {@link Interval#overlaps}, {@link Interval#abutsStart}, {@link Interval#abutsEnd}, {@link Interval#engulfs}
 * * **Output** To convert the Interval into other representations, see {@link Interval#toString}, {@link Interval#toLocaleString}, {@link Interval#toISO}, {@link Interval#toISODate}, {@link Interval#toISOTime}, {@link Interval#toFormat}, and {@link Interval#toDuration}.
 */
export default class Interval {
  /**
   * @private
   */
  constructor(config) {
    /**
     * @access private
     */
    this.s = config.start;
    /**
     * @access private
     */
    this.e = config.end;
    /**
     * @access private
     */
    this.invalid = config.invalid || null;
    /**
     * @access private
     */
    this.isLuxonInterval = true;
  }

  /**
   * Create an invalid Interval.
   * @param {string} reason - simple string of why this Interval is invalid. Should not contain parameters or anything else data-dependent
   * @param {string} [explanation=null] - longer explanation, may include parameters and other useful debugging information
   * @return {Interval}
   */
  static invalid(reason, explanation = null) {
    if (!reason) {
      throw new InvalidArgumentError("need to specify a reason the Interval is invalid");
    }

    const invalid = reason instanceof Invalid ? reason : new Invalid(reason, explanation);

    if (Settings.throwOnInvalid) {
      throw new InvalidIntervalError(invalid);
    } else {
      return new Interval({ invalid });
    }
  }

  /**
   * Create an Interval from a start DateTime and an end DateTime. Inclusive of the start but not the end.
   * @param {DateTime|Date|Object} start
   * @param {DateTime|Date|Object} end
   * @return {Interval}
   */
  static fromDateTimes(start, end) {
    const builtStart = friendlyDateTime(start),
      builtEnd = friendlyDateTime(end);

    const validateError = validateStartEnd(builtStart, builtEnd);

    if (validateError == null) {
      return new Interval({
        start: builtStart,
        end: builtEnd,
      });
    } else {
      return validateError;
    }
  }

  /**
   * Create an Interval from a start DateTime and a Duration to extend to.
   * @param {DateTime|Date|Object} start
   * @param {Duration|Object|number} duration - the length of the Interval.
   * @return {Interval}
   */
  static after(start, duration) {
    const dur = Duration.fromDurationLike(duration),
      dt = friendlyDateTime(start);
    return Interval.fromDateTimes(dt, dt.plus(dur));
  }

  /**
   * Create an Interval from an end DateTime and a Duration to extend backwards to.
   * @param {DateTime|Date|Object} end
   * @param {Duration|Object|number} duration - the length of the Interval.
   * @return {Interval}
   */
  static before(end, duration) {
    const dur = Duration.fromDurationLike(duration),
      dt = friendlyDateTime(end);
    return Interval.fromDateTimes(dt.minus(dur), dt);
  }

  /**
   * Create an Interval from an ISO 8601 string.
   * Accepts `<start>/<end>`, `<start>/<duration>`, and `<duration>/<end>` formats.
   * @param {string} text - the ISO string to parse
   * @param {Object} [opts] - options to pass {@link DateTime#fromISO} and optionally {@link Duration#fromISO}
   * @see https://en.wikipedia.org/wiki/ISO_8601#Time_intervals
   * @return {Interval}
   */
  static fromISO(text, opts) {
    const { zone, setZone, ...restOpts } = opts || {};
    const [s, e] = splitISOInterval(text);
    if (s && e) {
      let start, startIsValid;
      try {
        // we need to know the zone that was used in the string, so that we can
        // default to it when parsing end, therefor use setZone: true
        start = DateTime.fromISO(s, { ...restOpts, zone, setZone: true });
        startIsValid = start.isValid;
      } catch (e) {
        startIsValid = false;
      }

      let end, endIsValid;
      try {
        const [vals, parsedZone, specificOffset, isUTC] = parseISOIntervalEnd(e);
        const endParseOpts = {
          ...restOpts,
          overrideNow: startIsValid ? start.valueOf() : null,
          zone: startIsValid ? start.zone : zone,
          setZone: true,
        };
        end = parseDataToDateTime(
          vals,
          parsedZone,
          endParseOpts,
          "ISO 8601 Interval end",
          e,
          specificOffset,
          isUTC
        );
        endIsValid = end.isValid;
      } catch (e) {
        endIsValid = false;
      }

      // if we overrode the user's choice for setZone earlier, make up for it now
      if (startIsValid && !setZone) {
        try {
          start = start.setZone(zone);
          startIsValid = start.isValid;
        } catch (err) {
          startIsValid = false;
        }
      }
      if (endIsValid && !setZone) {
        try {
          end = end.setZone(zone);
          endIsValid = end.isValid;
        } catch (err) {
          endIsValid = false;
        }
      }

      if (startIsValid && endIsValid) {
        return Interval.fromDateTimes(start, end);
      }

      if (startIsValid) {
        let dur;
        try {
          dur = Duration.fromISO(e, opts);
        } catch (err) {
          dur = null;
        }
        if (dur && dur.isValid) {
          return Interval.after(start, dur);
        }
      } else if (endIsValid) {
        let dur;
        try {
          dur = Duration.fromISO(s, opts);
        } catch (err) {
          dur = null;
        }
        if (dur && dur.isValid) {
          return Interval.before(end, dur);
        }
      }
    }
    return Interval.invalid("unparsable", `the input "${text}" can't be parsed as ISO 8601`);
  }

  /**
   * Check if an object is an Interval. Works across context boundaries
   * @param {object} o
   * @return {boolean}
   */
  static isInterval(o) {
    return (o && o.isLuxonInterval) || false;
  }

  /**
   * Reset local caches. Should only be necessary in testing scenarios.
   * @return {void}
   */
  static resetCache() {
    periodicSubdayCache.clear();
  }

  /**
   * Returns the start of the Interval
   * @type {DateTime}
   */
  get start() {
    return this.isValid ? this.s : null;
  }

  /**
   * Returns the end of the Interval. This is the first instant which is not part of the interval
   * (Interval is half-open).
   * @type {DateTime}
   */
  get end() {
    return this.isValid ? this.e : null;
  }

  /**
   * Returns the last DateTime included in the interval (since end is not part of the interval),
   * or null if the interval is invalid or empty.
   * @type {DateTime|null}
   */
  get lastDateTime() {
    return this.isValid ? (this.e && !this.isEmpty() ? this.e.minus(1) : null) : null;
  }

  /**
   * Returns whether this Interval's end is at least its start, meaning that the Interval isn't 'backwards'.
   * @type {boolean}
   */
  get isValid() {
    return this.invalidReason === null;
  }

  /**
   * Returns an error code if this Interval is invalid, or null if the Interval is valid
   * @type {string}
   */
  get invalidReason() {
    return this.invalid ? this.invalid.reason : null;
  }

  /**
   * Returns an explanation of why this Interval became invalid, or null if the Interval is valid
   * @type {string}
   */
  get invalidExplanation() {
    return this.invalid ? this.invalid.explanation : null;
  }

  /**
   * Returns the length of the Interval in the specified unit.
   * @param {string} unit - the unit (such as 'hours' or 'days') to return the length in.
   * @return {number}
   */
  length(unit = "milliseconds") {
    return this.isValid ? this.toDuration(...[unit]).get(unit) : NaN;
  }

  /**
   * Returns the count of milliseconds, seconds, minutes, hours, days, weeks, months, quarters, or years
   * included in the Interval, even in part, evaluated in the start DateTime's zone.
   * Returns `0` for an empty interval and `NaN` for an invalid interval.
   * Unlike {@link Interval#length} this counts sections of the calendar, not periods of time, e.g. specifying 'day'
   * asks 'what dates are included in this interval?', not 'how many days long is this interval?'
   * @param {string} [unit='milliseconds'] - the unit of time to count.
   * @param {Object} opts - options
   * @param {boolean} [opts.useLocaleWeeks=false] - If true, use weeks based on the locale, i.e. use the locale-dependent start of the week; this operation will always use the locale of the start DateTime
   * @return {number}
   */
  count(unit = "milliseconds", opts) {
    if (!this.isValid) return NaN;
    const normalizedUnit = Duration.normalizeUnit(unit);
    if (this.isEmpty()) return 0;

    const firstTs = Math.floor(this.s.ts);
    const lastTs = Math.max(firstTs, Math.ceil(this.e.ts) - 1);

    if (normalizedUnit === "milliseconds") {
      return lastTs - firstTs + 1;
    }
    if (normalizedUnit === "seconds") {
      return Math.floor(lastTs / 1000) - Math.floor(firstTs / 1000) + 1;
    }

    const zone = this.s.zone;
    let firstO = firstTs === this.s.ts ? this.s.o : safeZoneOffset(zone, firstTs);
    if (Number.isNaN(firstO)) {
      firstO = this.s.o;
    }

    if (normalizedUnit === "minutes") {
      const firstOMs = Math.round(firstO * MINUTE_MS);
      if (
        zone.isUniversal ||
        ((zone.type === "iana" || zone.type === "system") &&
          firstTs >= SUBMINUTE_OFFSET_CUTOFF_TS &&
          firstOMs % MINUTE_MS === 0)
      ) {
        return (
          Math.floor((lastTs + firstOMs) / MINUTE_MS) -
          Math.floor((firstTs + firstOMs) / MINUTE_MS) +
          1
        );
      }
      return countSubDayUnitsInZone(zone, firstTs, lastTs, firstO, MINUTE_MS);
    }

    if (normalizedUnit === "hours") {
      return countSubDayUnitsInZone(zone, firstTs, lastTs, firstO, HOUR_MS);
    }

    let lastO;
    if (lastTs === firstTs || zone.isUniversal) {
      lastO = firstO;
    } else {
      lastO = safeZoneOffset(zone, lastTs);
      if (Number.isNaN(lastO)) {
        return NaN;
      }
    }

    const d1 = Math.floor((firstTs + Math.round(firstO * MINUTE_MS)) / DAY_MS);
    const d2 = Math.floor((lastTs + Math.round(lastO * MINUTE_MS)) / DAY_MS);
    let dMin = Math.min(d1, d2);
    let dMax = Math.max(d1, d2);

    if (!zone.isUniversal && firstTs < lastTs) {
      const withinDay = lastTs - firstTs <= DAY_MS;
      const probeS = withinDay ? lastTs : firstTs + DAY_MS;
      const oProbeS = withinDay ? lastO : safeZoneOffset(zone, probeS);
      if (!Number.isNaN(oProbeS) && oProbeS < firstO) {
        const T = findTransition(zone, firstTs, probeS, firstO);
        if (!Number.isNaN(T)) {
          const oAfter = safeZoneOffset(zone, T);
          if (!Number.isNaN(oAfter)) {
            const dBefore = Math.floor((T - 1 + Math.round(firstO * MINUTE_MS)) / DAY_MS);
            const dAfter = Math.floor((T + Math.round(oAfter * MINUTE_MS)) / DAY_MS);
            dMin = Math.min(dMin, dBefore, dAfter);
            dMax = Math.max(dMax, dBefore, dAfter);
          }
        }
      }

      if (!withinDay) {
        const probeE = lastTs - DAY_MS;
        const oProbeE = safeZoneOffset(zone, probeE);
        if (!Number.isNaN(oProbeE) && oProbeE > lastO) {
          const T = findTransition(zone, probeE, lastTs, oProbeE);
          if (!Number.isNaN(T)) {
            const oBefore = safeZoneOffset(zone, T - 1);
            const oAfter = safeZoneOffset(zone, T);
            if (!Number.isNaN(oBefore) && !Number.isNaN(oAfter)) {
              const dBefore = Math.floor((T - 1 + Math.round(oBefore * MINUTE_MS)) / DAY_MS);
              const dAfter = Math.floor((T + Math.round(oAfter * MINUTE_MS)) / DAY_MS);
              dMin = Math.min(dMin, dBefore, dAfter);
              dMax = Math.max(dMax, dBefore, dAfter);
            }
          }
        }
      }
    }

    if (normalizedUnit === "days") {
      return dMax - dMin + 1;
    }
    if (normalizedUnit === "weeks") {
      const startOfWeek = opts && opts.useLocaleWeeks ? this.s.loc.getStartOfWeek() : 1;
      const w1 = dMin - floorMod(dMin + 4 - startOfWeek, 7);
      const w2 = dMax - floorMod(dMax + 4 - startOfWeek, 7);
      return (w2 - w1) / 7 + 1;
    }

    const c1 = civilYearMonthFromDayNumber(dMin);
    const c2 = civilYearMonthFromDayNumber(dMax);

    if (normalizedUnit === "months") {
      return c2.year * 12 + c2.month - (c1.year * 12 + c1.month) + 1;
    }
    if (normalizedUnit === "quarters") {
      return (
        c2.year * 4 +
        Math.floor((c2.month - 1) / 3) -
        (c1.year * 4 + Math.floor((c1.month - 1) / 3)) +
        1
      );
    }

    // years
    return c2.year - c1.year + 1;
  }

  /**
   * Returns whether this Interval's start and end are both in the same unit of time
   * @param {string} unit - the unit of time to check sameness on
   * @return {boolean}
   */
  hasSame(unit) {
    if (!this.isValid) return false;
    // For an empty interval, compare the endpoints directly so that endpoints
    // in different zones (with differing local unit values) are respected.
    return this.isEmpty() ? this.s.hasSame(this.e, unit) : this.e.minus(1).hasSame(this.s, unit);
  }

  /**
   * Return whether this Interval has the same start and end DateTimes.
   * @return {boolean}
   */
  isEmpty() {
    return this.isValid && this.s.valueOf() === this.e.valueOf();
  }

  /**
   * Return whether this Interval's start is after the specified DateTime.
   * @param {DateTime} dateTime
   * @return {boolean}
   */
  isAfter(dateTime) {
    if (!this.isValid) return false;
    return this.s > dateTime;
  }

  /**
   * Return whether this Interval's end is before the specified DateTime.
   * @param {DateTime} dateTime
   * @return {boolean}
   */
  isBefore(dateTime) {
    if (!this.isValid) return false;
    return this.e <= dateTime;
  }

  /**
   * Return whether this Interval contains the specified DateTime.
   * @param {DateTime} dateTime
   * @return {boolean}
   */
  contains(dateTime) {
    if (!this.isValid) return false;
    return this.s <= dateTime && this.e > dateTime;
  }

  /**
   * "Sets" the start and/or end dates. Returns a newly-constructed Interval.
   * @param {Object} values - the values to set
   * @param {DateTime} values.start - the starting DateTime
   * @param {DateTime} values.end - the ending DateTime
   * @return {Interval}
   */
  set({ start, end } = {}) {
    if (!this.isValid) return this;
    return Interval.fromDateTimes(start || this.s, end || this.e);
  }

  /**
   * Split this Interval at each of the specified DateTimes.
   * Split points that are invalid, duplicated, or outside `(start, end)` are ignored.
   * Returns `[]` if this Interval is invalid or empty.
   * @param {...DateTime} dateTimes - the DateTimes at which to split this Interval.
   * @return {Array}
   */
  splitAt(...dateTimes) {
    if (!this.isValid) return [];
    const sorted = dateTimes
        .map(friendlyDateTime)
        .filter((d) => d.isValid && +d > +this.s && +d < +this.e)
        .sort((a, b) => +a - +b),
      results = [];
    let { s } = this;

    if (+s < +this.e) {
      for (let i = 0; i < sorted.length; i++) {
        const next = sorted[i];
        if (+next === +s) continue;
        results.push(Interval.fromDateTimes(s, next));
        s = next;
      }
      results.push(Interval.fromDateTimes(s, this.e));
    }

    return results;
  }

  /**
   * Split this Interval into smaller Intervals, each of the specified length.
   * Left over time is grouped into a smaller interval.
   * Returns `[]` if this Interval is invalid or empty, or if the duration is invalid, non-positive, or non-finite.
   * @param {Duration|Object|number} duration - The length of each resulting interval.
   * @return {Array}
   */
  splitBy(duration) {
    const dur = Duration.fromDurationLike(duration);
    const durMs = dur.as("milliseconds");

    if (
      !this.isValid ||
      this.isEmpty() ||
      !dur.isValid ||
      !(durMs > 0) ||
      !Number.isFinite(durMs)
    ) {
      return [];
    }

    const allNonNegative = Object.values(dur.values).every((v) => Number.isFinite(v) && v >= 0);

    let { s } = this,
      idx = 1,
      consecutiveSkips = 0,
      next;

    const results = [];
    while (+s < +this.e) {
      const scaled = dur.mapUnits((x) => x * idx);
      const allScaledFinite = Object.values(scaled.values).every(Number.isFinite);
      const added = allScaledFinite ? safePlus(this.s, scaled) : null;
      if (!added || !added.isValid) {
        if (allNonNegative) {
          results.push(Interval.fromDateTimes(s, this.e));
          break;
        }
        if (!allScaledFinite) {
          return [];
        }
        const negOnly = scaled.mapUnits((x) => (x < 0 ? x : 0));
        const negPart = safePlus(this.s, negOnly);
        const upperLimit = MAX_DATE - Math.max(0, Math.round(this.s.o * MINUTE_MS));
        if (negPart && negPart.isValid && +this.s + durMs * idx >= Math.min(upperLimit, +this.e)) {
          results.push(Interval.fromDateTimes(s, this.e));
          break;
        }
        return [];
      }
      if (+added < +s) {
        return [];
      }
      if (+added === +s) {
        consecutiveSkips += 1;
        if (consecutiveSkips > 2) {
          return [];
        }
        idx += 1;
        continue;
      }
      consecutiveSkips = 0;
      next = +added > +this.e ? this.e : added;
      results.push(Interval.fromDateTimes(s, next));
      s = next;
      idx += 1;
    }

    return results;
  }

  /**
   * Split this Interval into the specified number of smaller intervals.
   * Returns `[]` if this Interval is invalid or empty, or if `numberOfParts` is not a positive safe integer.
   * @param {number} numberOfParts - The number of Intervals to divide the Interval into.
   * @return {Array}
   */
  divideEqually(numberOfParts) {
    if (
      !this.isValid ||
      this.isEmpty() ||
      !Number.isSafeInteger(numberOfParts) ||
      numberOfParts <= 0
    ) {
      return [];
    }

    const partMs = (+this.e - +this.s) / numberOfParts,
      fracMs = Number.isInteger(+this.s) ? 0 : +this.s - +this.s.plus(0),
      results = [];
    let { s } = this;

    for (let i = 1; i < numberOfParts; i++) {
      const next = this.s.plus({ milliseconds: fracMs + partMs * i });
      if (!next.isValid || +next <= +s || +next >= +this.e) {
        return [];
      }
      results.push(Interval.fromDateTimes(s, next));
      s = next;
    }

    results.push(Interval.fromDateTimes(s, this.e));
    return results;
  }

  /**
   * Return whether this Interval overlaps with the specified Interval.
   * Intervals are half-open `[start, end)`, so empty intervals never overlap and abutting intervals do not overlap.
   * @param {Interval} other
   * @return {boolean}
   */
  overlaps(other) {
    if (!this.isValid || !Interval.isInterval(other) || !other.isValid) return false;
    return !this.isEmpty() && !other.isEmpty() && this.e > other.s && this.s < other.e;
  }

  /**
   * Return whether this Interval's end is adjacent to the specified Interval's start.
   * @param {Interval} other
   * @return {boolean}
   */
  abutsStart(other) {
    if (!this.isValid || !Interval.isInterval(other) || !other.isValid) return false;
    return +this.e === +other.s;
  }

  /**
   * Return whether this Interval's start is adjacent to the specified Interval's end.
   * @param {Interval} other
   * @return {boolean}
   */
  abutsEnd(other) {
    if (!this.isValid || !Interval.isInterval(other) || !other.isValid) return false;
    return +other.e === +this.s;
  }

  /**
   * Returns true if this Interval fully contains the specified Interval, specifically if the intersect (of this Interval and the other Interval) is equal to the other Interval; false otherwise.
   * @param {Interval} other
   * @return {boolean}
   */
  engulfs(other) {
    if (!this.isValid || !Interval.isInterval(other) || !other.isValid) return false;
    return this.s <= other.s && this.e >= other.e;
  }

  /**
   * Return whether this Interval has the same start and end as the specified Interval.
   * @param {Interval} other
   * @return {boolean}
   */
  equals(other) {
    if (!this.isValid || !Interval.isInterval(other) || !other.isValid) {
      return false;
    }

    return this.s.equals(other.s) && this.e.equals(other.e);
  }

  /**
   * Return an Interval representing the intersection of this Interval and the specified Interval.
   * Specifically, the resulting Interval has the maximum start time and the minimum end time of the two Intervals.
   * Returns null if the intersection is empty, meaning, the intervals don't intersect.
   * @param {Interval} other
   * @return {Interval}
   */
  intersection(other) {
    if (!this.isValid) return this;
    if (!Interval.isInterval(other)) return Interval.invalid("missing or invalid interval");
    if (!other.isValid) return other;
    const s = this.s > other.s ? this.s : other.s,
      e = this.e < other.e ? this.e : other.e;

    if (s >= e) {
      return null;
    } else {
      return Interval.fromDateTimes(s, e);
    }
  }

  /**
   * Return an Interval representing the union of this Interval and the specified Interval.
   * Specifically, the resulting Interval has the minimum start time and the maximum end time of the two Intervals.
   * @param {Interval} other
   * @return {Interval}
   */
  union(other) {
    if (!this.isValid) return this;
    if (!Interval.isInterval(other)) return Interval.invalid("missing or invalid interval");
    if (!other.isValid) return other;
    const s = this.s < other.s ? this.s : other.s,
      e = this.e > other.e ? this.e : other.e;
    return Interval.fromDateTimes(s, e);
  }

  /**
   * Merge an array of Intervals into an equivalent minimal set of Intervals.
   * Combines overlapping and adjacent Intervals.
   * The resulting array will contain the Intervals in ascending order, that is, starting with the earliest Interval
   * and ending with the latest.
   *
   * @param {Array} intervals
   * @return {Array}
   */
  static merge(intervals) {
    const [found, final] = intervals
      .filter((i) => Interval.isInterval(i) && i.isValid)
      .sort((a, b) => a.s - b.s || a.e - b.e)
      .reduce(
        ([sofar, current], item) => {
          if (!current) {
            return [sofar, item];
          } else if (current.overlaps(item) || current.abutsStart(item) || current.engulfs(item)) {
            return [sofar, current.union(item)];
          } else {
            return [sofar.concat([current]), item];
          }
        },
        [[], null]
      );
    if (final) {
      found.push(final);
    }
    return found;
  }

  /**
   * Return an array of Intervals representing the spans of time that only appear in one of the specified Intervals.
   * @param {Array} intervals
   * @return {Array}
   */
  static xor(intervals) {
    let start = null,
      currentCount = 0;
    const results = [],
      flattened = [];

    for (let idx = 0; idx < intervals.length; idx++) {
      const i = intervals[idx];
      if (Interval.isInterval(i) && i.isValid) {
        flattened.push({ time: i.s, type: "s" }, { time: i.e, type: "e" });
      }
    }

    const arr = flattened.sort((a, b) => a.time - b.time);

    for (const i of arr) {
      currentCount += i.type === "s" ? 1 : -1;

      if (currentCount === 1) {
        start = i.time;
      } else {
        if (start && +start !== +i.time) {
          results.push(Interval.fromDateTimes(start, i.time));
        }

        start = null;
      }
    }

    return Interval.merge(results);
  }

  /**
   * Return an Interval representing the span of time in this Interval that doesn't overlap with any of the specified Intervals.
   * @param {...Interval} intervals
   * @return {Array}
   */
  difference(...intervals) {
    if (!this.isValid) return [];
    return Interval.xor([this].concat(intervals))
      .map((i) => this.intersection(i))
      .filter((i) => i && !i.isEmpty());
  }

  /**
   * Returns a string representation of this Interval appropriate for debugging.
   * @return {string}
   */
  toString() {
    if (!this.isValid) return INVALID;
    return `[${this.s.toISO()} – ${this.e.toISO()})`;
  }

  /**
   * Returns a string representation of this Interval appropriate for the REPL.
   * @return {string}
   */
  [Symbol.for("nodejs.util.inspect.custom")]() {
    if (this.isValid) {
      return `Interval { start: ${this.s.toISO()}, end: ${this.e.toISO()} }`;
    } else {
      return `Interval { Invalid, reason: ${this.invalidReason} }`;
    }
  }

  /**
   * Returns a localized string representing this Interval. Accepts the same options as the
   * Intl.DateTimeFormat constructor and any presets defined by Luxon, such as
   * {@link DateTime.DATE_FULL} or {@link DateTime.TIME_SIMPLE}. The exact behavior of this method
   * is browser-specific, but in general it will return an appropriate representation of the
   * Interval in the assigned locale. Defaults to the system's locale if no locale has been
   * specified.
   *
   * Requires support for Intl.DateTimeFormat.prototype.formatRange().
   *
   * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DateTimeFormat
   * @param {Object} [formatOpts=DateTime.DATE_SHORT] - Either a DateTime preset or
   * Intl.DateTimeFormat constructor options.
   * @param {Object} opts - Options to override the configuration of the start DateTime.
   * @example Interval.fromISO('2022-11-07T09:00Z/2022-11-08T09:00Z').toLocaleString(); //=> 11/7/2022 – 11/8/2022
   * @example Interval.fromISO('2022-11-07T09:00Z/2022-11-08T09:00Z').toLocaleString(DateTime.DATE_FULL); //=> November 7 – 8, 2022
   * @example Interval.fromISO('2022-11-07T09:00Z/2022-11-08T09:00Z').toLocaleString(DateTime.DATE_FULL, { locale: 'fr-FR' }); //=> 7–8 novembre 2022
   * @example Interval.fromISO('2022-11-07T17:00Z/2022-11-07T19:00Z').toLocaleString(DateTime.TIME_SIMPLE); //=> 6:00 – 8:00 PM
   * @example Interval.fromISO('2022-11-07T17:00Z/2022-11-07T19:00Z').toLocaleString({ weekday: 'short', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }); //=> Mon, Nov 07, 6:00 – 8:00 p
   * @return {string}
   */
  toLocaleString(formatOpts = Formats.DATE_SHORT, opts = {}) {
    return this.isValid
      ? Formatter.create(this.s.loc.clone(opts), formatOpts).formatInterval(this)
      : INVALID;
  }

  /**
   * Returns an ISO 8601-compliant string representation of this Interval.
   * @see https://en.wikipedia.org/wiki/ISO_8601#Time_intervals
   * @param {Object} opts - The same options as {@link DateTime#toISO}
   * @return {string}
   */
  toISO(opts) {
    if (!this.isValid) return INVALID;
    return `${this.s.toISO(opts)}/${this.e.toISO(opts)}`;
  }

  /**
   * Returns an ISO 8601-compliant string representation of date of this Interval.
   * The time components are ignored.
   * @see https://en.wikipedia.org/wiki/ISO_8601#Time_intervals
   * @return {string}
   */
  toISODate() {
    if (!this.isValid) return INVALID;
    return `${this.s.toISODate()}/${this.e.toISODate()}`;
  }

  /**
   * Returns an ISO 8601-compliant string representation of time of this Interval.
   * The date components are ignored.
   * @see https://en.wikipedia.org/wiki/ISO_8601#Time_intervals
   * @param {Object} opts - The same options as {@link DateTime#toISO}
   * @return {string}
   */
  toISOTime(opts) {
    if (!this.isValid) return INVALID;
    return `${this.s.toISOTime(opts)}/${this.e.toISOTime(opts)}`;
  }

  /**
   * Returns a string representation of this Interval formatted according to the specified format
   * string. **You may not want this.** See {@link Interval#toLocaleString} for a more flexible
   * formatting tool.
   * @param {string} dateFormat - The format string. This string formats the start and end time.
   * See {@link DateTime#toFormat} for details.
   * @param {Object} opts - Options.
   * @param {string} [opts.separator =  ' – '] - A separator to place between the start and end
   * representations.
   * @return {string}
   */
  toFormat(dateFormat, { separator = " – " } = {}) {
    if (!this.isValid) return INVALID;
    return `${this.s.toFormat(dateFormat)}${separator}${this.e.toFormat(dateFormat)}`;
  }

  /**
   * Return a Duration representing the time spanned by this interval.
   * @param {string|string[]} [unit=['milliseconds']] - the unit or units (such as 'hours' or 'days') to include in the duration.
   * @param {Object} opts - options that affect the creation of the Duration
   * @param {string} [opts.conversionAccuracy='casual'] - the conversion system to use
   * @example Interval.fromDateTimes(dt1, dt2).toDuration().toObject() //=> { milliseconds: 88489257 }
   * @example Interval.fromDateTimes(dt1, dt2).toDuration('days').toObject() //=> { days: 1.0241812152777778 }
   * @example Interval.fromDateTimes(dt1, dt2).toDuration(['hours', 'minutes']).toObject() //=> { hours: 24, minutes: 34.82095 }
   * @example Interval.fromDateTimes(dt1, dt2).toDuration(['hours', 'minutes', 'seconds']).toObject() //=> { hours: 24, minutes: 34, seconds: 49.257 }
   * @example Interval.fromDateTimes(dt1, dt2).toDuration('seconds').toObject() //=> { seconds: 88489.257 }
   * @return {Duration}
   */
  toDuration(unit, opts) {
    if (!this.isValid) {
      return Duration.invalid(this.invalidReason);
    }
    return this.e.diff(this.s, unit, opts);
  }

  /**
   * Run mapFn on the interval start and end, returning a new Interval from the resulting DateTimes
   * @param {function} mapFn
   * @return {Interval}
   * @example Interval.fromDateTimes(dt1, dt2).mapEndpoints(endpoint => endpoint.toUTC())
   * @example Interval.fromDateTimes(dt1, dt2).mapEndpoints(endpoint => endpoint.plus({ hours: 2 }))
   */
  mapEndpoints(mapFn) {
    if (!this.isValid) return this;
    return Interval.fromDateTimes(mapFn(this.s), mapFn(this.e));
  }
}
