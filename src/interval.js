import DateTime, { friendlyDateTime, parseDataToDateTime, plusNoThrow } from "./datetime.js";
import Duration from "./duration.js";
import Settings from "./settings.js";
import { InvalidArgumentError, InvalidIntervalError } from "./errors.js";
import Invalid from "./impl/invalid.js";
import Formatter from "./impl/formatter.js";
import * as Formats from "./impl/formats.js";
import { parseISODate, parseISOIntervalEnd } from "./impl/regexParser.js";
import { floorMod, objToLocalTS } from "./impl/util.js";
import FixedOffsetZone from "./zones/fixedOffsetZone.js";
import {
  MINUTE_MS,
  HOUR_MS,
  SUBMINUTE_OFFSET_CUTOFF_TS,
  safeZoneOffset,
  findTransition,
  countSubDayUnitsInZone,
  isBuiltinTzdbZone,
  sameEffectiveZone,
  resetSubdayCache,
} from "./impl/subdayCount.js";

const INVALID = "Invalid Interval";
const DAY_MS = 86400000;
const MAX_DATE = 8640000000000000;
const MAX_OFFSET_JUMP_MS = 48 * HOUR_MS;
const MAX_OFFSET_SKIPS = 1440;
const MAX_CALENDAR_DIP_MS = 21 * DAY_MS;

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

const HISTORICAL_START = Date.UTC(1840, 0, 1);
const FUTURE_BASE = Date.UTC(2100, 0, 1);
const DAY_SKIP_OFFSET_THRESHOLD_MIN = 720;
const TZDB_FAST_SPAN_MS = 10 * 365 * DAY_MS;
const TZDB_DAY_SCAN_STEP_MS = 180 * DAY_MS;
const CUSTOM_DAY_SCAN_MAX_SPAN_MS = 5 * 365 * DAY_MS;

function dayNumAt(ts, offsetMin) {
  return Math.floor((ts + Math.round(offsetMin * MINUTE_MS)) / DAY_MS);
}

// Count distinct visited local calendar days in [firstTs, lastTs], excluding any
// calendar dates completely skipped by >= 24h forward dateline jumps (unless later revisited).
function countVisitedDays(zone, firstTs, lastTs, firstO, lastO, dMin, dMax) {
  const isTzdb = isBuiltinTzdbZone(zone);
  const netJump = lastO - firstO;

  if (isTzdb) {
    if (dMax - dMin < 2 || lastTs < HISTORICAL_START || firstTs >= FUTURE_BASE) {
      return dMax - dMin + 1;
    }
    if (
      netJump < DAY_SKIP_OFFSET_THRESHOLD_MIN &&
      Math.min(lastTs, FUTURE_BASE - 1) - Math.max(firstTs, HISTORICAL_START) <= TZDB_FAST_SPAN_MS
    ) {
      return dMax - dMin + 1;
    }
  } else if (
    netJump < DAY_SKIP_OFFSET_THRESHOLD_MIN &&
    lastTs - firstTs > CUSTOM_DAY_SCAN_MAX_SPAN_MS
  ) {
    return dMax - dMin + 1;
  }

  const scanStart = isTzdb ? Math.max(firstTs, HISTORICAL_START) : firstTs;
  const scanEnd = isTzdb ? Math.min(lastTs, FUTURE_BASE - 1) : lastTs;
  const scanSpan = scanEnd - scanStart;
  let stepMs;
  if (isTzdb) {
    stepMs = TZDB_DAY_SCAN_STEP_MS;
  } else if (scanSpan <= 7 * DAY_MS) {
    stepMs = HOUR_MS;
  } else if (scanSpan <= 60 * DAY_MS) {
    stepMs = DAY_MS;
  } else if (scanSpan <= CUSTOM_DAY_SCAN_MAX_SPAN_MS) {
    stepMs = 5 * DAY_MS;
  } else {
    stepMs = Math.max(5 * DAY_MS, Math.floor(scanSpan / 512));
  }

  const segments = [];
  let hasSkip = false;

  if (firstTs < scanStart) {
    segments.push([dayNumAt(firstTs, firstO), dayNumAt(scanStart - 1, firstO)]);
  }

  let curTs = scanStart;
  let curO = curTs === firstTs ? firstO : safeZoneOffset(zone, curTs);
  if (Number.isNaN(curO)) {
    return NaN;
  }

  while (curTs <= scanEnd) {
    const probe = Math.min(scanEnd, curTs + stepMs);
    const probeO = probe === lastTs ? lastO : safeZoneOffset(zone, probe);
    if (Number.isNaN(probeO)) {
      return NaN;
    }

    if (Math.abs(probeO - curO) >= DAY_SKIP_OFFSET_THRESHOLD_MIN || (!isTzdb && probeO !== curO)) {
      let subTs = curTs;
      let subO = curO;
      while (subTs < probe && subO !== probeO) {
        const T = findTransition(zone, subTs, probe, subO);
        if (Number.isNaN(T) || T <= subTs) {
          return NaN;
        }
        const oBefore = T - 1 === subTs ? subO : safeZoneOffset(zone, T - 1);
        const oAfter = safeZoneOffset(zone, T);
        if (Number.isNaN(oBefore) || Number.isNaN(oAfter)) {
          return NaN;
        }
        const dStart = dayNumAt(subTs, subO);
        const dBefore = dayNumAt(T - 1, oBefore);
        segments.push([Math.min(dStart, dBefore), Math.max(dStart, dBefore)]);
        const dAfter = dayNumAt(T, oAfter);
        if (
          dAfter - dBefore > 1 ||
          dAfter > dMax ||
          dAfter < dMin ||
          dBefore > dMax ||
          dBefore < dMin
        ) {
          hasSkip = true;
        }
        subTs = T;
        subO = oAfter;
      }
      const dSubStart = dayNumAt(subTs, subO);
      const dSubEnd = dayNumAt(probe, probeO);
      segments.push([Math.min(dSubStart, dSubEnd), Math.max(dSubStart, dSubEnd)]);
    } else {
      const dA = dayNumAt(curTs, curO);
      const dB = dayNumAt(probe, probeO);
      segments.push([Math.min(dA, dB), Math.max(dA, dB)]);
    }

    if (probe === scanEnd) {
      break;
    }
    curTs = probe;
    curO = probeO;
  }

  if (!hasSkip) {
    return dMax - dMin + 1;
  }

  if (lastTs > scanEnd) {
    const postStart = scanEnd + 1;
    const postO = safeZoneOffset(zone, postStart);
    if (Number.isNaN(postO)) {
      return NaN;
    }
    const dPostStart = dayNumAt(postStart, postO);
    const dPostEnd = dayNumAt(lastTs, lastO);
    segments.push([Math.min(dPostStart, dPostEnd), Math.max(dPostStart, dPostEnd)]);
  }

  segments.push([dMin, dMin], [dMax, dMax]);
  segments.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  let total = 0;
  let mergedStart = segments[0][0];
  let mergedEnd = segments[0][1];
  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    if (seg[0] <= mergedEnd + 1) {
      if (seg[1] > mergedEnd) {
        mergedEnd = seg[1];
      }
    } else {
      total += mergedEnd - mergedStart + 1;
      mergedStart = seg[0];
      mergedEnd = seg[1];
    }
  }
  total += mergedEnd - mergedStart + 1;
  return total;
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
    return Interval.fromDateTimes(dt, plusNoThrow(dt, dur));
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
    return Interval.fromDateTimes(plusNoThrow(dt, dur.negate()), dt);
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
      let start,
        startIsValid,
        startIsUTC = false;
      try {
        // we need to know the zone that was used in the string, so that we can
        // default to it when parsing end, therefor use setZone: true
        const [startVals, startParsedZone, startSpecificOffset, isStartUTC] = parseISODate(s);
        startIsUTC = Boolean(isStartUTC);
        start = parseDataToDateTime(
          startVals,
          startParsedZone,
          { ...restOpts, zone, setZone: true },
          "ISO 8601",
          s,
          startSpecificOffset,
          isStartUTC
        );
        startIsValid = start.isValid;
      } catch (e) {
        startIsValid = false;
      }

      let end, endIsValid;
      try {
        const [vals, parsedZone, specificOffset, isUTC] = parseISOIntervalEnd(e);
        const useStartUTC = Boolean(
          startIsValid &&
            startIsUTC &&
            start.offset !== 0 &&
            parsedZone &&
            (isUTC || !parsedZone.equals(start.zone))
        );
        const overrideNowObj = startIsValid ? (useStartUTC ? start.toUTC().c : start.c) : null;
        end = parseDataToDateTime(
          vals,
          parsedZone,
          {
            ...restOpts,
            overrideNow: startIsValid ? start.valueOf() : null,
            overrideNowObj,
            zone: startIsValid ? start.zone : zone,
            setZone: true,
          },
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
      let convertedStart = start,
        convertedStartIsValid = startIsValid;
      if (startIsValid && !setZone) {
        try {
          convertedStart = start.setZone(zone);
          convertedStartIsValid = convertedStart.isValid;
        } catch (err) {
          convertedStartIsValid = false;
        }
      }
      let convertedEnd = end,
        convertedEndIsValid = endIsValid;
      if (endIsValid && !setZone) {
        try {
          convertedEnd = end.setZone(zone);
          convertedEndIsValid = convertedEnd.isValid;
        } catch (err) {
          convertedEndIsValid = false;
        }
      }

      if (convertedStartIsValid && convertedEndIsValid) {
        return Interval.fromDateTimes(convertedStart, convertedEnd);
      }

      if (convertedStartIsValid) {
        let dur;
        try {
          dur = Duration.fromISO(e, opts);
        } catch (err) {
          dur = null;
        }
        if (dur && dur.isValid) {
          let computedEnd = plusNoThrow(start, dur);
          if (!setZone && computedEnd.isValid) {
            try {
              computedEnd = computedEnd.setZone(zone);
            } catch (err) {
              return Interval.invalid("missing or invalid end");
            }
          }
          return Interval.fromDateTimes(convertedStart, computedEnd);
        }
      } else if (convertedEndIsValid) {
        let dur;
        try {
          dur = Duration.fromISO(s, opts);
        } catch (err) {
          dur = null;
        }
        if (dur && dur.isValid) {
          let computedStart = plusNoThrow(end, dur.negate());
          if (!setZone && computedStart.isValid) {
            try {
              computedStart = computedStart.setZone(zone);
            } catch (err) {
              return Interval.invalid("missing or invalid start");
            }
          }
          return Interval.fromDateTimes(computedStart, convertedEnd);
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
    resetSubdayCache();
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

    const zone = this.s.zone;
    if (normalizedUnit === "seconds" && isBuiltinTzdbZone(zone)) {
      return Math.floor(lastTs / 1000) - Math.floor(firstTs / 1000) + 1;
    }

    let firstO =
      firstTs === this.s.ts && zone.type !== "system" ? this.s.o : safeZoneOffset(zone, firstTs);
    if (!Number.isFinite(firstO)) {
      if (zone.type === "system") {
        return NaN;
      }
      firstO = this.s.o;
    }

    if (normalizedUnit === "seconds") {
      if (zone.isUniversal) {
        const firstOMs = Math.round(firstO * MINUTE_MS);
        return Math.floor((lastTs + firstOMs) / 1000) - Math.floor((firstTs + firstOMs) / 1000) + 1;
      }
      return countSubDayUnitsInZone(zone, firstTs, lastTs, firstO, 1000);
    }

    if (normalizedUnit === "minutes") {
      const firstOMs = Math.round(firstO * MINUTE_MS);
      if (
        zone.isUniversal ||
        (isBuiltinTzdbZone(zone) &&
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
      if (!zone.isUniversal && firstTs < lastTs) {
        return countVisitedDays(zone, firstTs, lastTs, firstO, lastO, dMin, dMax);
      }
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
   * @param {Object} [opts] - options
   * @param {boolean} [opts.useLocaleWeeks=false] - If true, use weeks based on the locale, i.e. use the locale-dependent start of the week; this operation will always use the locale of the start DateTime
   * @return {boolean}
   */
  hasSame(unit, opts) {
    if (!this.isValid) return false;
    const normalizedUnit = Duration.normalizeUnit(unit);
    const isSameSystemZone =
      this.s.zone.type === "system" &&
      this.e.zone.type === "system" &&
      this.s.zone.equals(this.e.zone) &&
      this.e.zone.equals(this.s.zone);
    // For an empty interval, compare the endpoints directly so that endpoints
    // in different zones (with differing local unit values) are respected.
    // Same-SystemZone endpoints are evaluated uniformly in the live SystemZone,
    // matching Interval#count, diffRelative, and DateTime#equals.
    if (this.isEmpty()) {
      if (isSameSystemZone) {
        if (
          normalizedUnit === "milliseconds" ||
          (normalizedUnit === "seconds" && isBuiltinTzdbZone(this.s.zone))
        ) {
          return true;
        }
        return Number.isFinite(safeZoneOffset(this.s.zone, Math.floor(this.s.ts)));
      }
      return this.s.hasSame(this.e, normalizedUnit, opts);
    }
    if (isSameSystemZone || sameEffectiveZone(this.s, this.e)) {
      if (
        (normalizedUnit === "hours" && this.e.ts - this.s.ts > 2 * HOUR_MS) ||
        (normalizedUnit === "minutes" && this.e.ts - this.s.ts > 2 * MINUTE_MS) ||
        (normalizedUnit === "seconds" && this.e.ts - this.s.ts > 2000)
      ) {
        return false;
      }
      return this.count(normalizedUnit, opts) === 1;
    }
    const firstTs = Math.floor(this.s.ts);
    const lastTs = Math.max(firstTs, Math.ceil(this.e.ts) - 1);
    const startDT =
      firstTs === this.s.ts
        ? this.s
        : new DateTime({
            ts: firstTs,
            zone: this.s.zone,
            loc: this.s.loc,
            o:
              this.s.zone.type === "system" && safeZoneOffset(this.s.zone, this.s.ts) !== this.s.o
                ? this.s.o
                : undefined,
          });
    const endDT =
      lastTs === this.e.ts
        ? this.e
        : new DateTime({
            ts: lastTs,
            zone: this.e.zone,
            loc: this.e.loc,
            o:
              this.e.zone.type === "system" && safeZoneOffset(this.e.zone, this.e.ts) !== this.e.o
                ? this.e.o
                : undefined,
          });
    return startDT.hasSame(endDT, normalizedUnit, opts);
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
    const hasCalendarUnits =
      (dur.values.years || 0) !== 0 ||
      (dur.values.quarters || 0) !== 0 ||
      (dur.values.months || 0) !== 0 ||
      (dur.values.weeks || 0) !== 0 ||
      (dur.values.days || 0) !== 0;

    let stepBase = this.s,
      fixedBase = this.s,
      startO = this.s.o;
    if (this.s.zone.type === "system") {
      const liveO = this.s.zone.offset(this.s.ts);
      if (Number.isFinite(liveO)) {
        startO = liveO;
        if (liveO !== this.s.o) {
          const refreshed = new DateTime({
            ts: this.s.ts,
            zone: this.s.zone,
            loc: this.s.loc,
            o: liveO,
          });
          if (refreshed.isValid) {
            stepBase = refreshed;
            fixedBase = refreshed;
          } else {
            fixedBase = null;
          }
        }
      } else {
        fixedBase = null;
      }
    }

    let { s } = this,
      idx = 1,
      lastIdx = 0,
      consecutiveSkips = 0,
      calendarDipSkips = 0,
      offsetJumpSkips = 0,
      fixedStart,
      prevFixedMs = NaN,
      prevOffsetMs = NaN,
      lastFixedMs = NaN,
      next;

    const evalFixedMs = (stepIdx, preScaled) => {
      if (fixedStart === undefined) {
        const localTs = fixedBase ? objToLocalTS(fixedBase.c) : NaN;
        fixedStart =
          Number.isFinite(localTs) && Math.abs(localTs) <= MAX_DATE
            ? new DateTime({ ts: localTs, zone: FixedOffsetZone.utcInstance })
            : null;
      }
      if (!fixedStart || !fixedStart.isValid) {
        return NaN;
      }
      if (stepIdx === 0) {
        return +fixedStart;
      }
      let stepScaled = preScaled;
      if (!stepScaled) {
        if (!Object.values(dur.values).every((x) => Number.isFinite(x * stepIdx))) {
          return NaN;
        }
        stepScaled = dur.mapUnits((x) => x * stepIdx);
      }
      const fixedAdded = plusNoThrow(fixedStart, stepScaled);
      return fixedAdded && fixedAdded.isValid ? +fixedAdded : NaN;
    };

    const results = [];
    while (+s < +this.e) {
      const scaled = dur.mapUnits((x) => x * idx);
      const allScaledFinite = Object.values(scaled.values).every(Number.isFinite);
      const added = allScaledFinite ? plusNoThrow(stepBase, scaled) : null;
      if (!added || !added.isValid) {
        if (allNonNegative) {
          results.push(Interval.fromDateTimes(s, this.e));
          break;
        }
        if (!allScaledFinite) {
          return [];
        }
        const negOnly = scaled.mapUnits((x) => (x < 0 ? x : 0));
        const negPart = plusNoThrow(stepBase, negOnly);
        const upperLimit = MAX_DATE - Math.max(0, Math.round(startO * MINUTE_MS));
        if (negPart && negPart.isValid && +this.s + durMs * idx >= Math.min(upperLimit, +this.e)) {
          results.push(Interval.fromDateTimes(s, this.e));
          break;
        }
        return [];
      }
      if (+added <= +s) {
        if (allNonNegative && hasCalendarUnits && +s + durMs > +s) {
          const elapsedDipMs = (idx - lastIdx) * durMs;
          const maxDipSkips = Math.max(MAX_OFFSET_SKIPS, results.length);
          if (elapsedDipMs <= MAX_CALENDAR_DIP_MS && calendarDipSkips < maxDipSkips) {
            calendarDipSkips += 1;
            idx += 1;
            continue;
          }
          return [];
        }
        if (!allNonNegative && !this.s.zone.isUniversal) {
          if (offsetJumpSkips === 0) {
            prevFixedMs = evalFixedMs(lastIdx);
            prevOffsetMs = prevFixedMs - +s;
            lastFixedMs = idx - 1 === lastIdx ? prevFixedMs : evalFixedMs(idx - 1);
          }
          const curFixedMs = evalFixedMs(idx, scaled);
          const curOffsetMs = curFixedMs - +added;
          const offsetJumpMs = curOffsetMs - prevOffsetMs;
          if (
            Number.isFinite(curFixedMs) &&
            Number.isFinite(lastFixedMs) &&
            curFixedMs > lastFixedMs &&
            offsetJumpMs > 0 &&
            offsetJumpMs <= MAX_OFFSET_JUMP_MS &&
            curFixedMs - prevFixedMs <= MAX_OFFSET_JUMP_MS
          ) {
            offsetJumpSkips += 1;
            if (offsetJumpSkips > MAX_OFFSET_SKIPS) {
              return [];
            }
            lastFixedMs = curFixedMs;
            idx += 1;
            continue;
          }
          if (offsetJumpSkips > 0) {
            lastFixedMs = curFixedMs;
          }
        }
        if (+added === +s) {
          consecutiveSkips += 1;
          if (consecutiveSkips > 2) {
            return [];
          }
          idx += 1;
          continue;
        }
        return [];
      }
      consecutiveSkips = 0;
      calendarDipSkips = 0;
      offsetJumpSkips = 0;
      next = +added >= +this.e ? this.e : added;
      results.push(Interval.fromDateTimes(s, next));
      s = next;
      lastIdx = idx;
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
      results = [];
    let { s } = this;

    for (let i = 1; i < numberOfParts; i++) {
      const next = plusNoThrow(this.s, { milliseconds: partMs * i });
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
    if (!other.isValid) {
      return other.invalid instanceof Invalid
        ? Interval.invalid(other.invalid)
        : Interval.invalid(other.invalidReason || "invalid interval", other.invalidExplanation);
    }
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
    if (!other.isValid) {
      return other.invalid instanceof Invalid
        ? Interval.invalid(other.invalid)
        : Interval.invalid(other.invalidReason || "invalid interval", other.invalidExplanation);
    }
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
