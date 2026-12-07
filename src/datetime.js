import Duration from "./duration.js";
import Interval from "./interval.js";
import Settings from "./settings.js";
import Info from "./info.js";
import Formatter, { resolveIntlDateTime } from "./impl/formatter.js";
import FixedOffsetZone from "./zones/fixedOffsetZone.js";
import Locale from "./impl/locale.js";
import {
  isUndefined,
  maybeArray,
  isDate,
  isNumber,
  bestBy,
  daysInMonth,
  daysInYear,
  isLeapYear,
  weeksInWeekYear,
  normalizeObject,
  roundTo,
  objToLocalTS,
  padStart,
  floorMod,
  hasOwnProperty,
} from "./impl/util.js";
import { normalizeZone } from "./impl/zoneUtil.js";
import diff from "./impl/diff.js";
import { parseRFC2822Date, parseISODate, parseHTTPDate, parseSQL } from "./impl/regexParser.js";
import {
  parseFromTokens,
  explainFromTokens,
  formatOptsToTokens,
  expandMacroTokens,
  TokenParser,
} from "./impl/tokenParser.js";
import {
  dayOfWeek,
  gregorianToWeek,
  weekToGregorian,
  gregorianToOrdinal,
  ordinalToGregorian,
  hasInvalidGregorianData,
  hasInvalidWeekData,
  hasInvalidOrdinalData,
  hasInvalidTimeData,
  usesLocalWeekValues,
  isoWeekdayToLocal,
} from "./impl/conversions.js";
import * as Formats from "./impl/formats.js";
import {
  InvalidArgumentError,
  ConflictingSpecificationError,
  InvalidUnitError,
  InvalidDateTimeError,
} from "./errors.js";
import Invalid from "./impl/invalid.js";
import {
  MINUTE_MS,
  HOUR_MS,
  SUBMINUTE_OFFSET_CUTOFF_TS,
  singleOffsetCount,
  countSubDayUnitsInZone,
  safeZoneOffset,
  isBuiltinTzdbZone,
  isBuiltinIanaZone,
  isDefaultSystemIanaName,
  isDefaultSystemOffsetName,
  sameEffectiveZone,
} from "./impl/subdayCount.js";

const INVALID = "Invalid DateTime";
const MAX_DATE = 8.64e15;

function unsupportedZone(zone) {
  return new Invalid("unsupported zone", `the zone "${zone.name}" is not supported`);
}

// we cache week data on the DT object and this intermediates the cache
/**
 * @ignore
 * @param {DateTime} dt
 */
function possiblyCachedWeekData(dt) {
  if (dt.weekData === null) {
    dt.weekData = gregorianToWeek(dt.c);
  }
  return dt.weekData;
}

/**
 * @ignore
 * @param {DateTime} dt
 */
function possiblyCachedLocalWeekData(dt) {
  if (dt.localWeekData === null) {
    dt.localWeekData = gregorianToWeek(
      dt.c,
      dt.loc.getMinDaysInFirstWeek(),
      dt.loc.getStartOfWeek()
    );
  }
  return dt.localWeekData;
}

// clone really means, "make a new object with these modifications". all "setters" really use this
// to create a new object while only changing some of the properties
function clone(inst, alts) {
  const current = {
    ts: inst.ts,
    zone: inst.zone,
    c: inst.c,
    o: inst.o,
    loc: inst.loc,
    invalid: inst.invalid,
    wasHole: inst.wasHole,
  };
  return new DateTime({ ...current, ...alts, old: current });
}

function returnOrInvalid(dt) {
  return dt.isValid ? dt : DateTime.invalid(dt.invalid);
}

function cloneOrInvalid(inst, alts) {
  return returnOrInvalid(clone(inst, alts));
}

function matchesIntegerMinuteOffset(realO, intO) {
  return Math.trunc(realO) === intO || Math.abs(realO - intO) <= 0.5;
}

// When an integer-minute guess (e.g. a truncated/rounded ISO or format offset for a pre-1973
// sub-minute LMT offset) misses the true offset by < 1 minute, localTS - o * 60000 can land
// across a fold boundary and converge to the opposite fold occurrence. Probe 1 minute across
// the boundary toward o to see if the intended sub-minute fold occurrence exists at localTS.
function resolveSubMinuteFold(localTS, o, utcInitial, resolvedTs, resolvedO, tz) {
  if (
    !Number.isInteger(o) ||
    tz.isUniversal ||
    (isBuiltinTzdbZone(tz) && utcInitial >= SUBMINUTE_OFFSET_CUTOFF_TS)
  ) {
    return [resolvedTs, resolvedO, false];
  }

  const probeTs = resolvedO > o ? utcInitial + MINUTE_MS : utcInitial - MINUTE_MS;
  const altO = tz.offset(probeTs);
  if (Number.isNaN(altO) || altO === resolvedO || !matchesIntegerMinuteOffset(altO, o)) {
    return [resolvedTs, resolvedO, false];
  }

  if (matchesIntegerMinuteOffset(resolvedO, o) && Math.abs(altO - o) >= Math.abs(resolvedO - o)) {
    return [resolvedTs, resolvedO, false];
  }

  const altTs = localTS - altO * MINUTE_MS;
  if (tz.offset(altTs) === altO) {
    return [altTs, altO, false];
  }

  return [resolvedTs, resolvedO, false];
}

// find the right offset a given local time. The o input is our guess, which determines which
// offset we'll pick in ambiguous cases (e.g. there are two 3 AMs b/c Fallback DST)
function fixOffset(localTS, o, tz) {
  // Our UTC time is just a guess because our offset is just a guess
  const utcInitial = localTS - o * 60 * 1000;
  let utcGuess = utcInitial;

  // Test whether the zone matches the offset for this ts
  let o2 = tz.offset(utcGuess);

  // If the initial offset guess pushed the probe past +-MAX_DATE (e.g. a modern
  // offset guessed for a pre-dateline historical date or vice versa), retry at the
  // clamped boundary so we can discover the era's true offset before giving up.
  if (Number.isNaN(o2) && Math.abs(localTS) <= MAX_DATE && Math.abs(utcInitial) > MAX_DATE) {
    o2 = tz.offset(utcInitial > MAX_DATE ? MAX_DATE : -MAX_DATE);
    if (o === o2) {
      return [NaN, NaN, false];
    }
  }

  // If so, offset didn't change and we're done
  if (o === o2) {
    return [utcGuess, o2, false];
  }
  if (Number.isNaN(o2)) {
    return [NaN, NaN, false];
  }

  // If not, re-evaluate using the discovered offset
  utcGuess = localTS - o2 * 60 * 1000;

  // If that gives us the local time we want, we're done
  const o3 = tz.offset(utcGuess);
  if (o2 === o3) {
    return resolveSubMinuteFold(localTS, o, utcInitial, utcGuess, o2, tz);
  }
  if (Number.isNaN(o3)) {
    return [NaN, NaN, false];
  }

  // If we oscillated straight back to the initial guess, we're in a hole time
  if (o3 === o) {
    return [localTS - Math.min(o2, o3) * 60 * 1000, Math.max(o2, o3), true];
  }

  // Otherwise the initial guess was far from the target era's offset (e.g. across a
  // historical/dateline shift or mismatched specificOffset). Keep iterating with a
  // small bound until we either reach a fixed point or confirm a 2-cycle hole.
  let prevO = o2;
  let curO = o3;
  for (let i = 0; i < 8; i++) {
    utcGuess = localTS - curO * 60 * 1000;
    const nextO = tz.offset(utcGuess);
    if (Number.isNaN(nextO)) {
      return [NaN, NaN, false];
    }
    if (nextO === curO) {
      return resolveSubMinuteFold(localTS, o, utcInitial, utcGuess, curO, tz);
    }
    if (nextO === prevO) {
      return [localTS - Math.min(prevO, curO) * 60 * 1000, Math.max(prevO, curO), true];
    }
    prevO = curO;
    curO = nextO;
  }

  // Fallback for pathological custom zones: guarantee returned offset matches tz.offset(ts)
  const holeTS = localTS - Math.min(prevO, curO) * 60 * 1000;
  const actualO = tz.offset(holeTS);
  if (Number.isNaN(actualO)) {
    return [NaN, NaN, false];
  }
  return [holeTS, actualO, true];
}

// convert an epoch timestamp into a calendar object with the given offset
function tsToObj(ts, offset) {
  ts += offset * 60 * 1000;

  const d = new Date(ts);

  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    millisecond: d.getUTCMilliseconds(),
  };
}

// convert a calendar object to a epoch timestamp
function objToTS(obj, offset, zone) {
  return fixOffset(objToLocalTS(obj), offset, zone);
}

// create a new DT instance by adding a duration, adjusting for DSTs
function adjustTime(inst, dur) {
  const intYears = Math.trunc(dur.years),
    intMonths = Math.trunc(dur.months) + Math.trunc(dur.quarters) * 3,
    intDays = Math.trunc(dur.days) + Math.trunc(dur.weeks) * 7,
    hasCalendarShift = intYears !== 0 || intMonths !== 0 || intDays !== 0,
    fractional = {},
    fracYears = dur.years - intYears,
    fracQuarters = dur.quarters - Math.trunc(dur.quarters),
    fracMonths = dur.months - Math.trunc(dur.months),
    fracWeeks = dur.weeks - Math.trunc(dur.weeks),
    fracDays = dur.days - Math.trunc(dur.days);

  if (fracYears !== 0) fractional.years = fracYears;
  if (fracQuarters !== 0) fractional.quarters = fracQuarters;
  if (fracMonths !== 0) fractional.months = fracMonths;
  if (fracWeeks !== 0) fractional.weeks = fracWeeks;
  if (fracDays !== 0) fractional.days = fracDays;
  if (dur.hours !== 0) fractional.hours = dur.hours;
  if (dur.minutes !== 0) fractional.minutes = dur.minutes;
  if (dur.seconds !== 0) fractional.seconds = dur.seconds;
  if (dur.milliseconds !== 0) fractional.milliseconds = dur.milliseconds;

  const millisToAdd =
    Object.keys(fractional).length === 0
      ? 0
      : Duration.fromObject(fractional, {
          conversionAccuracy: dur.conversionAccuracy,
          matrix: dur.matrix,
        }).as("milliseconds");

  if (!hasCalendarShift) {
    if (millisToAdd === 0) {
      if (inst.zone.type === "system") {
        const liveO = inst.zone.offset(inst.ts);
        if (Number.isNaN(liveO)) {
          return { ts: NaN, o: NaN, wasHole: false };
        }
        return { ts: inst.ts, o: liveO, wasHole: false };
      }
      return { ts: inst.ts, o: inst.o, wasHole: false };
    }
    const ts = inst.ts + millisToAdd;
    // that could have changed the offset by going over a DST, but we want to keep the ts the same
    const o = inst.zone.offset(ts);
    return { ts, o, wasHole: false };
  }

  let oPre = inst.o;
  let baseC = inst.c;

  if (inst.zone.type === "system") {
    const liveO = inst.zone.offset(inst.ts);
    if (liveO !== inst.o) {
      if (Number.isNaN(liveO)) {
        return { ts: NaN, o: NaN, wasHole: false };
      }
      const shiftedMs = inst.ts + liveO * 60 * 1000;
      if (Number.isNaN(shiftedMs) || Math.abs(shiftedMs) > MAX_DATE) {
        return { ts: NaN, o: NaN, wasHole: false };
      }
      oPre = liveO;
      baseC = tsToObj(inst.ts, liveO);
    }
  }

  let subMs = 0;
  if (!Number.isInteger(inst.ts)) {
    const localBase = inst.ts + oPre * 60000;
    if (Number.isFinite(localBase)) {
      const floorLocal = Math.floor(localBase);
      subMs = localBase - floorLocal;
      if (subMs >= 1) {
        subMs = 0;
      } else if (subMs !== 0 && localBase < 0) {
        baseC = tsToObj(floorLocal, 0);
      }
    }
  }

  const year = baseC.year + intYears,
    month = baseC.month + intMonths,
    c = {
      ...baseC,
      year,
      month,
      day: Math.min(baseC.day, daysInMonth(year, month)) + intDays,
    },
    localTS = objToLocalTS(c);

  let [ts, o, wasHole] = fixOffset(localTS, oPre, inst.zone);

  if (Number.isFinite(ts) && subMs !== 0) {
    ts += subMs;
    if (millisToAdd === 0) {
      const nextO = inst.zone.offset(ts);
      if (wasHole && nextO !== o) {
        wasHole = false;
      }
      o = nextO;
    }
  }

  if (millisToAdd !== 0) {
    ts += millisToAdd;
    // that could have changed the offset by going over a DST, but we want to keep the ts the same
    o = inst.zone.offset(ts);
    wasHole = false;
  }

  return { ts, o, wasHole };
}

const DAY_MS = 86400000;

// Howard Hinnant's proleptic Gregorian days_from_civil:
// maps (year, month, day) to exact integer day number since 1970-01-01 without Date.UTC.
function daysFromCivil(year, month, day) {
  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function localWeekStartDayNum(c, startOfWeek) {
  // 1970-01-01 (day 0) was Thursday (ISO weekday 4).
  const dayNum = daysFromCivil(c.year, c.month, c.day);
  return dayNum - floorMod(dayNum + 4 - startOfWeek, 7);
}

function calendarUnitStartLocalTS(dt, normalizedUnit, useLocaleWeeks, next) {
  const c = dt.c;
  let year = c.year;
  let month = c.month;
  let day = c.day;

  switch (normalizedUnit) {
    case "years":
      if (next) year += 1;
      month = 1;
      day = 1;
      break;
    case "quarters":
      month = Math.floor((month - 1) / 3) * 3 + (next ? 4 : 1);
      day = 1;
      break;
    case "months":
      if (next) month += 1;
      day = 1;
      break;
    case "weeks": {
      const startOfWeek = useLocaleWeeks ? dt.loc.getStartOfWeek() : 1;
      return (localWeekStartDayNum(c, startOfWeek) + (next ? 7 : 0)) * DAY_MS;
    }
    case "days":
      if (next) day += 1;
      break;
  }

  return objToLocalTS({
    year,
    month,
    day,
    hour: 0,
    minute: 0,
    second: 0,
    millisecond: 0,
  });
}

function resolveCalendarBoundary(localTS, oBefore, tz) {
  const [ts, o, wasHole] = fixOffset(localTS, oBefore, tz);
  if (!wasHole || Number.isNaN(ts)) {
    return [ts, o, wasHole];
  }
  let lo = localTS - o * 60000;
  let hi = ts;
  if (lo >= hi) {
    return [ts, o, wasHole];
  }
  const loOffset = tz.offset(lo);
  if (Number.isNaN(loOffset) || loOffset === o) {
    return [ts, o, wasHole];
  }
  while (lo + 1 < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const midO = tz.offset(mid);
    if (Number.isNaN(midO)) {
      return [ts, o, wasHole];
    }
    if (midO === o) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return [hi, o, true];
}

function inSameCalendarUnit(candC, origC, normalizedUnit, nextLocalTS) {
  switch (normalizedUnit) {
    case "years":
      return candC.year === origC.year;
    case "quarters":
      return (
        candC.year === origC.year &&
        Math.floor((candC.month - 1) / 3) === Math.floor((origC.month - 1) / 3)
      );
    case "months":
      return candC.year === origC.year && candC.month === origC.month;
    case "weeks": {
      const candLocalDayTS = objToLocalTS({
        year: candC.year,
        month: candC.month,
        day: candC.day,
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 0,
      });
      return candLocalDayTS >= nextLocalTS - 7 * DAY_MS && candLocalDayTS < nextLocalTS;
    }
    case "days":
      return candC.year === origC.year && candC.month === origC.month && candC.day === origC.day;
  }
}

function normalizeSubdayTs(ts, o) {
  if (Number.isInteger(ts)) {
    return ts + 0;
  }
  const oMs = Math.round(o * MINUTE_MS);
  return Math.trunc(ts + oMs) - oMs + 0;
}

function findSubdayStart(ts, o, c, tz, normalizedUnit) {
  const baseTs = normalizeSubdayTs(ts, o);
  const msIntoUnit =
    normalizedUnit === "hours"
      ? (c.minute * 60 + c.second) * 1000 + c.millisecond
      : normalizedUnit === "minutes"
      ? c.second * 1000 + c.millisecond
      : c.millisecond;

  if (msIntoUnit === 0) {
    return [baseTs, o];
  }

  const naiveStart = baseTs - msIntoUnit;
  if (naiveStart < -MAX_DATE || naiveStart > MAX_DATE) {
    return [NaN, NaN];
  }
  if (tz.isUniversal) {
    return [naiveStart, o];
  }

  const oAtNaive = tz.offset(naiveStart);
  if (oAtNaive === o) {
    return [naiveStart, o];
  }
  if (Number.isNaN(oAtNaive)) {
    return [NaN, NaN];
  }

  let lo = naiveStart;
  let hi = baseTs;
  while (hi - lo >= 2) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (tz.offset(mid) === o) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return [hi, o];
}

function findSubdayEnd(ts, o, c, tz, normalizedUnit) {
  const baseTs = normalizeSubdayTs(ts, o);
  const msRemaining =
    normalizedUnit === "hours"
      ? ((59 - c.minute) * 60 + (59 - c.second)) * 1000 + (999 - c.millisecond)
      : normalizedUnit === "minutes"
      ? (59 - c.second) * 1000 + (999 - c.millisecond)
      : 999 - c.millisecond;

  if (msRemaining === 0) {
    return [baseTs, o];
  }

  const naiveEnd = baseTs + msRemaining;
  if (naiveEnd < -MAX_DATE || naiveEnd > MAX_DATE) {
    return [NaN, NaN];
  }
  if (tz.isUniversal) {
    return [naiveEnd, o];
  }

  const oAtNaive = tz.offset(naiveEnd);
  if (oAtNaive === o) {
    return [naiveEnd, o];
  }
  if (Number.isNaN(oAtNaive)) {
    return [NaN, NaN];
  }

  let lo = baseTs;
  let hi = naiveEnd;
  while (hi - lo >= 2) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (tz.offset(mid) === o) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return [lo, o];
}

// helper useful in turning the results of parsing into real dates
// by handling the zone options
export function parseDataToDateTime(
  parsed,
  parsedZone,
  opts,
  format,
  text,
  specificOffset,
  isUTC = false
) {
  const { setZone, zone } = opts;
  if ((parsed && Object.keys(parsed).length !== 0) || parsedZone) {
    if (isUTC && parsedZone) {
      if (!parsedZone.isValid) {
        return DateTime.invalid(unsupportedZone(parsedZone));
      }
      const inst = DateTime.fromObject(parsed, {
        ...opts,
        zone: FixedOffsetZone.utcInstance,
        specificOffset: undefined,
      });
      return setZone ? inst.setZone(parsedZone) : inst.setZone(zone);
    }
    const interpretationZone = parsedZone || zone,
      inst = DateTime.fromObject(parsed, {
        ...opts,
        zone: interpretationZone,
        specificOffset,
      });
    return setZone ? inst : inst.setZone(zone);
  } else {
    return DateTime.invalid(
      new Invalid("unparsable", `the input "${text}" can't be parsed as ${format}`)
    );
  }
}

// if you want to output a technical format (e.g. RFC 2822), this helper
// helps handle the details
function toTechFormat(dt, format, allowZ = true) {
  return dt.isValid
    ? Formatter.create(Locale.create("en-US", "latn", "gregory"), {
        allowZ,
        forceSimple: true,
      }).formatDateTimeFromString(dt, format)
    : null;
}

function toISODate(o, extended, precision) {
  const longFormat = o.c.year > 9999 || o.c.year < 0;
  let c = "";
  if (longFormat && o.c.year >= 0) c += "+";
  c += padStart(o.c.year, longFormat ? 6 : 4);
  if (precision === "year") return c;
  if (extended) {
    c += "-";
    c += padStart(o.c.month);
    if (precision === "month") return c;
    c += "-";
  } else {
    c += padStart(o.c.month);
    if (precision === "month") return c;
  }
  c += padStart(o.c.day);
  return c;
}

function toISOTime(
  o,
  extended,
  suppressSeconds,
  suppressMilliseconds,
  includeOffset,
  extendedZone,
  precision
) {
  let showSeconds =
      !suppressSeconds || o.c.second !== 0 || (precision !== "second" && o.c.millisecond !== 0),
    c = "";
  switch (precision) {
    case "day":
    case "month":
    case "year":
      break;
    default:
      c += padStart(o.c.hour);
      if (precision === "hour") break;
      if (extended) {
        c += ":";
        c += padStart(o.c.minute);
        if (precision === "minute") break;
        if (showSeconds) {
          c += ":";
          c += padStart(o.c.second);
        }
      } else {
        c += padStart(o.c.minute);
        if (precision === "minute") break;
        if (showSeconds) {
          c += padStart(o.c.second);
        }
      }
      if (precision === "second") break;
      if (showSeconds && (!suppressMilliseconds || o.c.millisecond !== 0)) {
        c += ".";
        c += padStart(o.c.millisecond, 3);
      }
  }

  if (includeOffset) {
    if (o.isOffsetFixed && o.offset === 0 && !extendedZone) {
      c += "Z";
    } else if (o.o < 0) {
      c += "-";
      c += padStart(Math.trunc(-o.o / 60));
      if (extended) {
        c += ":";
      }
      c += padStart(Math.trunc(-o.o % 60));
    } else {
      c += "+";
      c += padStart(Math.trunc(o.o / 60));
      if (extended) {
        c += ":";
      }
      c += padStart(Math.trunc(o.o % 60));
    }
  }

  if (extendedZone) {
    const z = isDefaultSystemIanaName(o.zone) ? resolveIntlDateTime(o).zone : o.zone;
    const zoneName =
      (z.type === "fixed" && (o.o % 60 !== 0 || o.o < -720 || o.o > 840)) ||
      (z !== o.zone && z.type === "snapshot")
        ? z.formatOffset(o.ts, "short")
        : z.ianaName;
    c += "[" + zoneName + "]";
  }
  return c;
}

// defaults for unspecified units in the supported calendars
const defaultUnitValues = {
    month: 1,
    day: 1,
    hour: 0,
    minute: 0,
    second: 0,
    millisecond: 0,
  },
  defaultWeekUnitValues = {
    weekNumber: 1,
    weekday: 1,
    hour: 0,
    minute: 0,
    second: 0,
    millisecond: 0,
  },
  defaultOrdinalUnitValues = {
    ordinal: 1,
    hour: 0,
    minute: 0,
    second: 0,
    millisecond: 0,
  };

// Units in the supported calendars, sorted by bigness
const orderedUnits = ["year", "month", "day", "hour", "minute", "second", "millisecond"],
  orderedWeekUnits = [
    "weekYear",
    "weekNumber",
    "weekday",
    "hour",
    "minute",
    "second",
    "millisecond",
  ],
  orderedOrdinalUnits = ["year", "ordinal", "hour", "minute", "second", "millisecond"];

// standardize case and plurality in units
function normalizeUnit(unit) {
  const normalized = {
    year: "year",
    years: "year",
    month: "month",
    months: "month",
    day: "day",
    days: "day",
    hour: "hour",
    hours: "hour",
    minute: "minute",
    minutes: "minute",
    quarter: "quarter",
    quarters: "quarter",
    second: "second",
    seconds: "second",
    millisecond: "millisecond",
    milliseconds: "millisecond",
    weekday: "weekday",
    weekdays: "weekday",
    weeknumber: "weekNumber",
    weeksnumber: "weekNumber",
    weeknumbers: "weekNumber",
    weekyear: "weekYear",
    weekyears: "weekYear",
    ordinal: "ordinal",
  }[unit.toLowerCase()];

  if (!normalized) throw new InvalidUnitError(unit);

  return normalized;
}

function normalizeISOPrecision(unit) {
  const normalized = normalizeUnit(unit);
  if (orderedUnits.indexOf(normalized) === -1) {
    throw new InvalidUnitError(unit);
  }
  return normalized;
}

function normalizeUnitWithLocalWeeks(unit) {
  switch (unit.toLowerCase()) {
    case "localweekday":
    case "localweekdays":
      return "localWeekday";
    case "localweeknumber":
    case "localweeknumbers":
      return "localWeekNumber";
    case "localweekyear":
    case "localweekyears":
      return "localWeekYear";
    default:
      return normalizeUnit(unit);
  }
}

// cache offsets for zones based on the current timestamp when this function is
// first called. When we are handling a datetime from components like (year,
// month, day, hour) in a time zone, we need a guess about what the timezone
// offset is so that we can convert into a UTC timestamp. One way is to find the
// offset of now in the zone. The actual date may have a different offset (for
// example, if we handle a date in June while we're in December in a zone that
// observes DST), but we can check and adjust that.
//
// When handling many dates, calculating the offset for now every time is
// expensive. It's just a guess, so we can cache the offset to use even if we
// are right on a time change boundary (we'll just correct in the other
// direction). Using a timestamp from first read is a slight optimization for
// handling dates close to the current date, since those dates will usually be
// in the same offset (we could set the timestamp statically, instead). We use a
// single timestamp for all zones to make things a bit more predictable.
//
// This is safe for quickDT (used by local() and utc()) because we don't fill in
// higher-order units from tsNow (as we do in fromObject, this requires that
// offset is calculated from tsNow).
/**
 * @param {Zone} zone
 * @return {number}
 * @ignore
 */
function guessOffsetForZone(zone) {
  let ts = zoneOffsetTs;
  if (ts === undefined) {
    ts = Settings.now();
    if (Number.isFinite(ts) && ts >= -MAX_DATE + DAY_MS && ts <= MAX_DATE - DAY_MS) {
      zoneOffsetTs = ts;
    } else {
      ts =
        Number.isFinite(ts) && ts >= -MAX_DATE && ts <= MAX_DATE
          ? Math.min(MAX_DATE - DAY_MS, Math.max(-MAX_DATE + DAY_MS, ts))
          : 0;
    }
  }

  // Do not cache anything but authentic built-in IANA zones, because it is not safe to do so.
  // Guessing an offset which is not present in the zone can cause wrong results from fixOffset
  if (!isBuiltinIanaZone(zone)) {
    return zone.offset(ts);
  }
  const zoneName = zone.zoneName;
  let offsetGuess = zoneOffsetGuessCache.get(zoneName);
  if (offsetGuess === undefined) {
    offsetGuess = zone.offset(ts);
    if (zoneOffsetTs !== undefined && Number.isFinite(offsetGuess)) {
      zoneOffsetGuessCache.set(zoneName, offsetGuess);
    }
  }
  return offsetGuess;
}

// this is a dumbed down version of fromObject() that runs about 60% faster
// but doesn't do any validation, makes a bunch of assumptions about what units
// are present, and so on.
function quickDT(obj, opts) {
  const zone = normalizeZone(opts.zone, Settings.defaultZone);
  if (!zone.isValid) {
    return DateTime.invalid(unsupportedZone(zone));
  }

  const loc = Locale.fromObject(opts);

  let ts, o, wasHole;

  // assume we have the higher-order units
  if (!isUndefined(obj.year)) {
    for (const u of orderedUnits) {
      if (isUndefined(obj[u])) {
        obj[u] = defaultUnitValues[u];
      }
    }

    const invalid = hasInvalidGregorianData(obj) || hasInvalidTimeData(obj);
    if (invalid) {
      return DateTime.invalid(invalid);
    }

    const offsetProvis = guessOffsetForZone(zone);
    [ts, o, wasHole] = objToTS(obj, offsetProvis, zone);
  } else {
    ts = Settings.now();
  }

  return returnOrInvalid(new DateTime({ ts, zone, loc, o, wasHole }));
}

function setZoneNoThrow(
  inst,
  zone = "default",
  { keepLocalTime = false, keepCalendarTime = false } = {}
) {
  if (!inst.isValid) return inst;
  zone = normalizeZone(zone, Settings.defaultZone);
  const sameZone = zone.equals(inst.zone);
  const checkSystemOffset = sameZone && zone.type === "system";
  const liveOffset = checkSystemOffset ? zone.offset(inst.ts) : undefined;
  if (sameZone && (!checkSystemOffset || liveOffset === inst.o)) {
    return inst;
  } else if (!zone.isValid) {
    return new DateTime({ invalid: unsupportedZone(zone) });
  } else {
    let newTS = inst.ts;
    let o = liveOffset;
    let wasHole = false;
    if (keepLocalTime || keepCalendarTime) {
      const offsetGuess = checkSystemOffset ? liveOffset : safeZoneOffset(zone, inst.ts);
      const asObj = inst.toObject();
      [newTS, o, wasHole] = objToTS(asObj, offsetGuess, zone);
    }
    if (sameZone) {
      return new DateTime({ ts: newTS, zone, loc: inst.loc, o, wasHole });
    }
    return clone(inst, { ts: newTS, zone, wasHole });
  }
}

export function plusNoThrow(inst, duration) {
  if (!inst.isValid) return inst;
  const dur = Duration.fromDurationLike(duration);
  if (!dur.isValid) {
    const invalid =
      dur.invalid instanceof Invalid
        ? dur.invalid
        : new Invalid(dur.invalidReason || "invalid duration", dur.invalidExplanation || null);
    return new DateTime({ invalid });
  }
  const adjusted = adjustTime(inst, dur);
  if (inst.zone.type === "system" && adjusted.ts === inst.ts && adjusted.o !== inst.o) {
    return new DateTime({
      ts: adjusted.ts,
      zone: inst.zone,
      loc: inst.loc,
      o: adjusted.o,
      wasHole: adjusted.wasHole,
    });
  }
  return clone(inst, adjusted);
}

function setNoThrow(inst, values) {
  if (!inst.isValid) return inst;

  const normalized = normalizeObject(values, normalizeUnitWithLocalWeeks);
  const { minDaysInFirstWeek, startOfWeek } = usesLocalWeekValues(normalized, inst.loc);

  const settingWeekStuff =
      !isUndefined(normalized.weekYear) ||
      !isUndefined(normalized.weekNumber) ||
      !isUndefined(normalized.weekday),
    containsOrdinal = !isUndefined(normalized.ordinal),
    containsGregorYear = !isUndefined(normalized.year),
    containsGregorMD = !isUndefined(normalized.month) || !isUndefined(normalized.day),
    containsGregor = containsGregorYear || containsGregorMD;

  if ((containsGregor || containsOrdinal) && settingWeekStuff) {
    throw new ConflictingSpecificationError(
      "Can't mix weekYear/weekNumber/weekday units with year/month/day or ordinals"
    );
  }

  if (containsGregorMD && containsOrdinal) {
    throw new ConflictingSpecificationError("Can't mix ordinal dates with month/day");
  }

  if (inst.zone.type === "system") {
    inst = setZoneNoThrow(inst, inst.zone);
    if (!inst.isValid) return inst;
  }

  let mixed;
  if (settingWeekStuff) {
    mixed = weekToGregorian(
      { ...gregorianToWeek(inst.c, minDaysInFirstWeek, startOfWeek), ...normalized },
      minDaysInFirstWeek,
      startOfWeek
    );
  } else if (!isUndefined(normalized.ordinal)) {
    mixed = ordinalToGregorian({ ...gregorianToOrdinal(inst.c), ...normalized });
  } else {
    mixed = { ...inst.toObject(), ...normalized };

    // if we didn't set the day but we ended up on an overflow date,
    // use the last day of the right month
    if (isUndefined(normalized.day)) {
      mixed.day = Math.min(daysInMonth(mixed.year, mixed.month), mixed.day);
    }
  }

  const [ts, o, wasHole] = objToTS(mixed, inst.o, inst.zone);
  return clone(inst, { ts, o, wasHole });
}

function startOfNoThrow(inst, unit, { useLocaleWeeks = false } = {}) {
  if (!inst.isValid) return inst;

  const normalizedUnit = Duration.normalizeUnit(unit);
  if (inst.zone.type === "system") {
    inst = setZoneNoThrow(inst, inst.zone);
    if (!inst.isValid) return inst;
  }
  if (normalizedUnit === "milliseconds") {
    return Number.isInteger(inst.ts)
      ? inst
      : clone(inst, { ts: normalizeSubdayTs(inst.ts, inst.o), o: inst.o, wasHole: false });
  }

  if (normalizedUnit === "hours" || normalizedUnit === "minutes" || normalizedUnit === "seconds") {
    const [ts, o] = findSubdayStart(inst.ts, inst.o, inst.c, inst.zone, normalizedUnit);
    return clone(inst, { ts, o, wasHole: false });
  }

  const localTS = calendarUnitStartLocalTS(inst, normalizedUnit, useLocaleWeeks, false);
  if (inst.zone.isUniversal) {
    return clone(inst, { ts: localTS - inst.o * 60000, o: inst.o, wasHole: false });
  }

  let oBefore = inst.zone.offset(localTS - DAY_MS);
  if (Number.isNaN(oBefore)) {
    oBefore = inst.o;
  }
  const [ts, o, wasHole] = resolveCalendarBoundary(localTS, oBefore, inst.zone);
  return clone(inst, { ts, o, wasHole });
}

const diffHelpers = { plus: plusNoThrow, setZone: setZoneNoThrow };

function invalidDurationNoThrow(reason) {
  return new Duration({
    invalid: reason instanceof Invalid ? reason : new Invalid(reason),
  });
}

const diffNoThrowHelpers = {
  plus: plusNoThrow,
  setZone: setZoneNoThrow,
  invalidDuration: invalidDurationNoThrow,
};

function diffNoThrow(inst, otherDateTime, unit = "milliseconds", opts = {}) {
  if (!inst.isValid || !DateTime.isDateTime(otherDateTime) || !otherDateTime.isValid) {
    return invalidDurationNoThrow("created by diffing an invalid DateTime");
  }

  const durOpts = { locale: inst.locale, numberingSystem: inst.numberingSystem, ...opts };

  const units = maybeArray(unit).map(Duration.normalizeUnit),
    otherIsLater = otherDateTime.valueOf() > inst.valueOf(),
    earlier = otherIsLater ? inst : otherDateTime,
    later = otherIsLater ? otherDateTime : inst,
    diffed = diff(earlier, later, units, durOpts, diffNoThrowHelpers);

  return otherIsLater ? diffed.negate() : diffed;
}

function calendarUnitDiff(sc, ec, normalizedUnit, startOfWeek = 1) {
  switch (normalizedUnit) {
    case "years":
      return ec.year - sc.year;
    case "quarters":
      return (
        (ec.year - sc.year) * 4 + (Math.floor((ec.month - 1) / 3) - Math.floor((sc.month - 1) / 3))
      );
    case "months":
      return (ec.year - sc.year) * 12 + (ec.month - sc.month);
    case "weeks": {
      const sWeekStart = localWeekStartDayNum(sc, startOfWeek);
      const eWeekStart = localWeekStartDayNum(ec, startOfWeek);
      return (eWeekStart - sWeekStart) / 7;
    }
    case "days":
      return daysFromCivil(ec.year, ec.month, ec.day) - daysFromCivil(sc.year, sc.month, sc.day);
  }
}

function alignedUnitTs(dt, aligned, normalizedUnit, startOfWeek = 1) {
  if (aligned.isValid) {
    return aligned.ts;
  }
  const c = dt.c;
  let localTS;
  switch (normalizedUnit) {
    case "years":
      localTS = daysFromCivil(c.year, 1, 1) * DAY_MS;
      break;
    case "quarters":
      localTS = daysFromCivil(c.year, Math.floor((c.month - 1) / 3) * 3 + 1, 1) * DAY_MS;
      break;
    case "months":
      localTS = daysFromCivil(c.year, c.month, 1) * DAY_MS;
      break;
    case "weeks":
      localTS = localWeekStartDayNum(c, startOfWeek) * DAY_MS;
      break;
    case "days":
      localTS = daysFromCivil(c.year, c.month, c.day) * DAY_MS;
      break;
    case "hours":
      return normalizeSubdayTs(dt.ts, dt.o) - ((c.minute * 60 + c.second) * 1000 + c.millisecond);
    case "minutes":
      return normalizeSubdayTs(dt.ts, dt.o) - (c.second * 1000 + c.millisecond);
    case "seconds":
      return normalizeSubdayTs(dt.ts, dt.o) - c.millisecond;
    default:
      return normalizeSubdayTs(dt.ts, dt.o);
  }
  return localTS - Math.round(dt.o * MINUTE_MS);
}

const relativeUnits = {
  year: "years",
  years: "years",
  quarter: "quarters",
  quarters: "quarters",
  month: "months",
  months: "months",
  week: "weeks",
  weeks: "weeks",
  day: "days",
  days: "days",
  hour: "hours",
  hours: "hours",
  minute: "minutes",
  minutes: "minutes",
  second: "seconds",
  seconds: "seconds",
};

function normalizeRelativeUnit(unit) {
  const lower = typeof unit === "string" ? unit.toLowerCase() : unit;
  if (hasOwnProperty(relativeUnits, lower)) {
    return relativeUnits[lower];
  }
  throw new InvalidUnitError(unit);
}

function fallbackAlignedDiff(
  start,
  end,
  startAligned,
  endAligned,
  normalizedUnit,
  startOfWeek = 1
) {
  const startTs = alignedUnitTs(start, startAligned, normalizedUnit, startOfWeek);
  const endTs = alignedUnitTs(end, endAligned, normalizedUnit, startOfWeek);
  switch (normalizedUnit) {
    case "milliseconds":
      return endTs - startTs;
    case "seconds":
      return (endTs - startTs) / 1000;
    case "minutes":
      return (endTs - startTs) / MINUTE_MS;
    case "hours":
      return (endTs - startTs) / HOUR_MS;
    case "days":
      return (endTs - startTs) / DAY_MS;
    case "weeks":
      return (endTs - startTs) / (7 * DAY_MS);
    case "months":
    case "quarters":
    case "years": {
      const whole = calendarUnitDiff(start.c, end.c, normalizedUnit);
      const startO = startAligned.isValid ? startAligned.o : start.o;
      const endO = endAligned.isValid ? endAligned.o : end.o;
      const offsetDeltaMs = Math.round(startO * MINUTE_MS) - Math.round(endO * MINUTE_MS);
      const refC = endTs >= startTs ? end.c : start.c;
      let unitDays;
      if (normalizedUnit === "years") {
        unitDays = daysInYear(refC.year);
      } else if (normalizedUnit === "months") {
        unitDays = daysInMonth(refC.year, refC.month);
      } else {
        const qStartMonth = Math.floor((refC.month - 1) / 3) * 3 + 1;
        const nextQMonth = qStartMonth === 10 ? 1 : qStartMonth + 3;
        const nextQYear = qStartMonth === 10 ? refC.year + 1 : refC.year;
        unitDays =
          daysFromCivil(nextQYear, nextQMonth, 1) - daysFromCivil(refC.year, qStartMonth, 1);
      }
      return whole + offsetDeltaMs / (unitDays * DAY_MS);
    }
  }
}

function fallbackRelativeDiff(start, end, normalizedUnit) {
  const otherIsLater = start.valueOf() > end.valueOf();
  const earlier = otherIsLater ? end : start;
  const later = otherIsLater ? start : end;
  const fixedEarlier = setZoneNoThrow(earlier, FixedOffsetZone.instance(earlier.o));
  if (fixedEarlier.isValid) {
    const fixedDiff = diffNoThrow(later, fixedEarlier, normalizedUnit);
    if (fixedDiff.isValid) {
      const val = fixedDiff.get(normalizedUnit);
      return otherIsLater ? (val === 0 ? 0 : -val) : val;
    }
  }
  return Duration.fromMillis(end.ts - start.ts, { conversionAccuracy: "longterm" }).as(
    normalizedUnit
  );
}

const RELATIVE_UNIT_RANK = {
  years: 8,
  quarters: 7,
  months: 6,
  weeks: 5,
  days: 4,
  hours: 3,
  minutes: 2,
  seconds: 1,
};

function fullRelativeUnitSpan(earlier, largerUnit, smallerUnit) {
  try {
    let ref = earlier;
    let target = plusNoThrow(ref, { [largerUnit]: 1 });
    if (!target.isValid && ref.ts > 0) {
      ref = plusNoThrow(ref, { years: -400 });
      target = ref.isValid ? plusNoThrow(ref, { [largerUnit]: 1 }) : target;
    }
    if (!ref.isValid || !target.isValid) {
      return NaN;
    }
    return diffNoThrow(target, ref, smallerUnit).get(smallerUnit);
  } catch (e) {
    return NaN;
  }
}

function carryRelativeRounding(start, end, units, index, count, round, rounding) {
  const digits = round ? 0 : 2;
  let curRounded = roundTo(count, digits, rounding);
  if (!Number.isFinite(curRounded) || Math.abs(curRounded) <= Math.abs(count)) {
    return null;
  }

  let curNorm = normalizeRelativeUnit(units[index]);
  const earlier = start.valueOf() > end.valueOf() ? end : start;
  const sign = curRounded < 0 ? -1 : 1;
  let promoted = false;

  for (let j = index - 1; j >= 0; j--) {
    const prevNorm = normalizeRelativeUnit(units[j]);
    if (RELATIVE_UNIT_RANK[prevNorm] > RELATIVE_UNIT_RANK[curNorm]) {
      const span = fullRelativeUnitSpan(earlier, prevNorm, curNorm);
      if (Number.isFinite(span) && span > 0 && Math.abs(curRounded) >= span) {
        curNorm = prevNorm;
        curRounded = sign;
        promoted = true;
      }
    }
  }

  return promoted ? [curRounded, curNorm] : null;
}

function diffRelative(start, end, opts) {
  const round = isUndefined(opts.round) ? true : opts.round,
    rounding = isUndefined(opts.rounding) ? "trunc" : opts.rounding,
    effectiveLoc =
      opts.locale != null ||
      opts.numberingSystem != null ||
      opts.outputCalendar != null ||
      opts.weekSettings != null
        ? end.loc.clone(opts)
        : end.loc,
    useLocaleWeeks = Boolean(opts.useLocaleWeeks),
    startOfWeek = opts.calendary && useLocaleWeeks ? effectiveLoc.getStartOfWeek() : 1,
    format = (c, unit) => {
      const normalizedUnit = normalizeRelativeUnit(unit);
      c = roundTo(c, round || opts.calendary ? 0 : 2, opts.calendary ? "round" : rounding);
      const formatter = effectiveLoc.relFormatter(opts);
      return formatter.format(c, normalizedUnit);
    },
    differ = (unit) => {
      const normalizedUnit = normalizeRelativeUnit(unit);
      if (opts.calendary) {
        const endForWeek =
          useLocaleWeeks && normalizedUnit === "weeks" && effectiveLoc !== end.loc
            ? clone(end, { loc: effectiveLoc })
            : end;
        const isSubDayUnit =
          normalizedUnit === "hours" ||
          normalizedUnit === "minutes" ||
          normalizedUnit === "seconds";
        const isSystemSubDay =
          isSubDayUnit &&
          start.isValid &&
          end.isValid &&
          start.zone.type === "system" &&
          end.zone.type === "system" &&
          start.zone.equals(end.zone) &&
          (start.zone === end.zone || end.zone.equals(start.zone));
        if (isSystemSubDay || !endForWeek.hasSame(start, normalizedUnit, { useLocaleWeeks })) {
          if (start.isValid && end.isValid && (isSystemSubDay || sameEffectiveZone(start, end))) {
            if (!isSubDayUnit) {
              return calendarUnitDiff(start.c, end.c, normalizedUnit, startOfWeek);
            }
            const earlier = start.ts < end.ts ? start : end;
            const later = start.ts < end.ts ? end : start;
            const zone = earlier.zone;
            const isSystemZone = zone.type === "system";
            const earlierO = isSystemZone ? safeZoneOffset(zone, earlier.ts) : earlier.o;
            const laterO = isSystemZone
              ? later.ts === earlier.ts
                ? earlierO
                : safeZoneOffset(zone, later.ts)
              : later.o;
            if (!isSystemZone || (Number.isFinite(earlierO) && Number.isFinite(laterO))) {
              const earlierOMs = Math.round(earlierO * MINUTE_MS);
              const laterOMs = Math.round(laterO * MINUTE_MS);
              const firstTs = Math.trunc(earlier.ts + earlierOMs) - earlierOMs;
              const lastTs = Math.max(firstTs, Math.trunc(later.ts + laterOMs) - laterOMs);
              let count;
              if (normalizedUnit === "seconds") {
                if (isBuiltinTzdbZone(zone)) {
                  count = Math.floor(lastTs / 1000) - Math.floor(firstTs / 1000) + 1;
                } else if (zone.isUniversal) {
                  count = singleOffsetCount(firstTs, lastTs, earlierO, 1000);
                } else {
                  count = countSubDayUnitsInZone(zone, firstTs, lastTs, earlierO, 1000);
                }
              } else if (normalizedUnit === "minutes") {
                if (
                  zone.isUniversal ||
                  (isBuiltinTzdbZone(zone) &&
                    firstTs >= SUBMINUTE_OFFSET_CUTOFF_TS &&
                    Number.isInteger(earlierO))
                ) {
                  count = singleOffsetCount(firstTs, lastTs, earlierO, MINUTE_MS);
                } else {
                  count = countSubDayUnitsInZone(zone, firstTs, lastTs, earlierO, MINUTE_MS);
                }
              } else {
                count = countSubDayUnitsInZone(zone, firstTs, lastTs, earlierO, HOUR_MS);
              }
              if (Number.isFinite(count)) {
                return count === 1 ? 0 : (end.ts >= start.ts ? 1 : -1) * (count - 1);
              }
            }
            if (isSystemSubDay && endForWeek.hasSame(start, normalizedUnit, { useLocaleWeeks })) {
              return 0;
            }
          }
          const startForWeek =
            useLocaleWeeks && normalizedUnit === "weeks"
              ? clone(start, { loc: effectiveLoc })
              : start;
          const startAligned = startOfNoThrow(startForWeek, normalizedUnit, { useLocaleWeeks });
          const endAligned = startOfNoThrow(endForWeek, normalizedUnit, { useLocaleWeeks });
          if (start.isValid && end.isValid && (!startAligned.isValid || !endAligned.isValid)) {
            return fallbackAlignedDiff(
              start,
              end,
              startAligned,
              endAligned,
              normalizedUnit,
              startOfWeek
            );
          }
          const diffed = diffNoThrow(endAligned, startAligned, normalizedUnit);
          if (start.isValid && end.isValid && !diffed.isValid) {
            return fallbackAlignedDiff(
              start,
              end,
              startAligned,
              endAligned,
              normalizedUnit,
              startOfWeek
            );
          }
          return diffed.get(normalizedUnit);
        } else return 0;
      } else {
        const diffed = diffNoThrow(end, start, normalizedUnit);
        if (start.isValid && end.isValid && !diffed.isValid) {
          return fallbackRelativeDiff(start, end, normalizedUnit);
        }
        return diffed.get(normalizedUnit);
      }
    };

  if (start.isValid && end.isValid && !sameEffectiveZone(start, end)) {
    try {
      const projected = setZoneNoThrow(start, end.zone);
      const refreshedEnd = end.zone.type === "system" ? setZoneNoThrow(end, end.zone) : end;
      if (projected.isValid && refreshedEnd.isValid) {
        start = projected;
        end = refreshedEnd;
      }
    } catch (e) {
      // Keep original start if projecting into end.zone throws
    }
  }

  if (opts.unit) {
    return format(differ(opts.unit), opts.unit);
  }

  let lastCount = 0;
  let lastUnit = opts.units[opts.units.length - 1];
  for (let i = 0; i < opts.units.length; i++) {
    const unit = opts.units[i];
    const count = differ(unit);
    if (Math.abs(count) >= 1) {
      if (!opts.calendary && i > 0) {
        const carried = carryRelativeRounding(start, end, opts.units, i, count, round, rounding);
        if (carried) {
          return format(carried[0], carried[1]);
        }
      }
      return format(count, unit);
    }
    lastCount = count;
    lastUnit = unit;
  }
  if (!opts.calendary && opts.units.length > 1 && lastCount !== 0) {
    const carried = carryRelativeRounding(
      start,
      end,
      opts.units,
      opts.units.length - 1,
      lastCount,
      round,
      rounding
    );
    if (carried) {
      return format(carried[0], carried[1]);
    }
  }
  return format(lastCount === 0 ? (start > end ? -0 : 0) : lastCount, lastUnit);
}

function lastOpts(argList) {
  let opts = {},
    args;
  if (argList.length > 0 && typeof argList[argList.length - 1] === "object") {
    opts = argList[argList.length - 1];
    args = Array.from(argList).slice(0, argList.length - 1);
  } else {
    args = Array.from(argList);
  }
  return [opts, args];
}

/**
 * Timestamp to use for cached zone offset guesses (exposed for test)
 * @ignore
 */
let zoneOffsetTs;
/**
 * Cache for zone offset guesses (exposed for test).
 *
 * This optimizes quickDT via guessOffsetForZone to avoid repeated calls of
 * zone.offset().
 *
 * @ignore
 */
const zoneOffsetGuessCache = new Map();

const DST_MAX_SPAN_MS = 350 * DAY_MS;
const DST_STAIR_SPAN_MS = 400 * DAY_MS;
const DST_MULTIYEAR_SPAN_MS = 1200 * DAY_MS;
const DST_MULTIYEAR_SAMPLE_MS = 90 * DAY_MS;
const DST_ABOLISH_SPAN_MS = 270 * DAY_MS;
const DST_HALF_SPAN_MS = 175 * DAY_MS;
const DST_PROBE_STEP_MS = 5 * DAY_MS;
const DST_STAIR_SHORT_MS = 240 * DAY_MS;
const GREGORIAN_400Y_MS = 146097 * DAY_MS;
const DST_CACHE_MAX_ZONES = 512;
const DST_CACHE_MAX_SEGMENTS_PER_ZONE = 8;
const dstSegmentCache = new Map();
const DST_NAME_OPTS = { format: "long", locale: "en-US" };
const DST_STANDARD_NAME_RE = /standard/i;
const DST_DAYLIGHT_NAME_RE = /daylight|summer/i;
const DST_GMT_NAME_RE = /^GMT(?:[+-]\d|$)|^UTC$/i;

function findOffsetTransition(zone, ts, curO, dir, maxSpanMs) {
  if (!Number.isInteger(ts)) {
    const truncated = Math.trunc(ts);
    if (zone.offset(truncated) === curO) {
      ts = truncated;
    }
  }
  const limit = dir > 0 ? Math.min(MAX_DATE, ts + maxSpanMs) : Math.max(-MAX_DATE, ts - maxSpanMs);
  let same = ts;
  let probe = ts;

  while (dir > 0 ? probe < limit : probe > limit) {
    probe =
      dir > 0
        ? Math.min(limit, probe + DST_PROBE_STEP_MS)
        : Math.max(limit, probe - DST_PROBE_STEP_MS);
    const o = zone.offset(probe);
    if (!Number.isFinite(o)) {
      return null;
    }
    if (o !== curO) {
      let lo = dir > 0 ? same : probe;
      let hi = dir > 0 ? probe : same;

      if (hi - lo > HOUR_MS) {
        let hLo = Math.floor(lo / HOUR_MS);
        let hHi = Math.floor(hi / HOUR_MS);
        while (hHi - hLo > 1) {
          const hMid = hLo + Math.floor((hHi - hLo) / 2);
          const midO = zone.offset(hMid * HOUR_MS);
          if (!Number.isFinite(midO)) {
            return null;
          }
          if (dir > 0 ? midO === curO : midO !== curO) {
            hLo = hMid;
          } else {
            hHi = hMid;
          }
        }
        const tLeft = Math.max(lo, hLo * HOUR_MS);
        const tRight = Math.min(hi, hHi * HOUR_MS);
        if (tRight > tLeft) {
          const rightO = zone.offset(tRight);
          if (!Number.isFinite(rightO)) {
            return null;
          }
          const rightIsPost = dir > 0 ? rightO !== curO : rightO === curO;
          if (rightIsPost) {
            const beforeO = zone.offset(tRight - 1);
            if (!Number.isFinite(beforeO)) {
              return null;
            }
            if (dir > 0 ? beforeO === curO : beforeO !== curO) {
              return { ts: tRight, offset: dir > 0 ? rightO : beforeO };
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
        if (mid <= lo || mid >= hi) {
          break;
        }
        const midO = zone.offset(mid);
        if (!Number.isFinite(midO)) {
          return null;
        }
        if (dir > 0 ? midO === curO : midO !== curO) {
          lo = mid;
        } else {
          hi = mid;
        }
      }

      const adjO = zone.offset(dir > 0 ? hi : lo);
      if (!Number.isFinite(adjO)) {
        return null;
      }
      return { ts: hi, offset: adjO };
    }
    same = probe;
  }

  return null;
}

function findOffsetNameTransition(zone, lo, hi, startName) {
  if (hi - lo > HOUR_MS) {
    let hLo = Math.floor(lo / HOUR_MS);
    let hHi = Math.floor(hi / HOUR_MS);
    while (hHi - hLo > 1) {
      const hMid = hLo + Math.floor((hHi - hLo) / 2);
      if (zone.offsetName(hMid * HOUR_MS, DST_NAME_OPTS) === startName) {
        hLo = hMid;
      } else {
        hHi = hMid;
      }
    }
    const tLeft = Math.max(lo, hLo * HOUR_MS);
    const tRight = Math.min(hi, hHi * HOUR_MS);
    if (tRight > tLeft) {
      if (zone.offsetName(tRight, DST_NAME_OPTS) !== startName) {
        if (tRight - 1 < tLeft || zone.offsetName(tRight - 1, DST_NAME_OPTS) === startName) {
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
    if (mid <= lo || mid >= hi) {
      break;
    }
    if (zone.offsetName(mid, DST_NAME_OPTS) === startName) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi;
}

function readOffsetName(zone, ts) {
  if (typeof zone.offsetName !== "function") {
    return null;
  }
  try {
    const name = zone.offsetName(ts, DST_NAME_OPTS);
    return typeof name === "string" && name ? name : null;
  } catch (e) {
    return null;
  }
}

function readOffsetNameBounds(zone, startTs, endTs) {
  if (typeof zone.offsetName !== "function" || startTs >= endTs) {
    return null;
  }
  try {
    const startName = zone.offsetName(startTs, DST_NAME_OPTS);
    const endName = zone.offsetName(endTs, DST_NAME_OPTS);
    if (typeof startName === "string" && typeof endName === "string" && startName && endName) {
      return { startName, endName };
    }
  } catch (e) {
    return null;
  }
  return null;
}

function safeFindOffsetNameTransition(zone, lo, hi, startName) {
  try {
    return findOffsetNameTransition(zone, lo, hi, startName);
  } catch (e) {
    return null;
  }
}

function checkMultiYearDstDome(
  zone,
  ts,
  o,
  knownPrev,
  prevSearchedMs,
  knownNext,
  nextSearchedMs,
  canCache,
  cacheKey
) {
  const curName = readOffsetName(zone, ts);
  if (!curName || !DST_DAYLIGHT_NAME_RE.test(curName)) {
    return false;
  }

  let domePrev = knownPrev;
  if (!domePrev) {
    const backAnchor = ts - prevSearchedMs;
    const minPrevTs = knownNext
      ? knownNext.ts - DST_MULTIYEAR_SPAN_MS
      : ts + nextSearchedMs - DST_MULTIYEAR_SPAN_MS;
    const backRem = backAnchor - minPrevTs;
    if (backAnchor <= -MAX_DATE || backRem <= 0 || zone.offset(backAnchor) !== o) {
      return false;
    }
    domePrev = findOffsetTransition(zone, backAnchor, o, -1, backRem);
  }
  if (!domePrev || domePrev.offset >= o || o - domePrev.offset < 20) {
    return false;
  }

  let domeNext = knownNext;
  if (!domeNext) {
    const maxEnd = Math.min(MAX_DATE, domePrev.ts + DST_MULTIYEAR_SPAN_MS);
    const fwdAnchor = ts + nextSearchedMs;
    const fwdRem = maxEnd - fwdAnchor;
    if (fwdAnchor >= MAX_DATE || fwdRem <= 0 || zone.offset(fwdAnchor) !== o) {
      return false;
    }
    domeNext = findOffsetTransition(zone, fwdAnchor, o, 1, fwdRem);
  }
  if (
    !domeNext ||
    domeNext.offset >= o ||
    o - domeNext.offset < 20 ||
    domePrev.ts >= domeNext.ts - 1 ||
    domeNext.ts - domePrev.ts >= DST_MULTIYEAR_SPAN_MS
  ) {
    return false;
  }

  const startName = readOffsetName(zone, domePrev.ts);
  const endName = readOffsetName(zone, domeNext.ts - 1);
  if (
    !startName ||
    !endName ||
    !DST_DAYLIGHT_NAME_RE.test(startName) ||
    !DST_DAYLIGHT_NAME_RE.test(endName)
  ) {
    return false;
  }

  for (
    let t = domePrev.ts + DST_MULTIYEAR_SAMPLE_MS;
    t < domeNext.ts - 1;
    t += DST_MULTIYEAR_SAMPLE_MS
  ) {
    const sampleName = readOffsetName(zone, t);
    if (!sampleName || !DST_DAYLIGHT_NAME_RE.test(sampleName)) {
      return false;
    }
  }

  if (canCache) {
    cacheDstSegment(cacheKey, domePrev.ts, domeNext.ts, o, true);
  }
  return true;
}

function cacheDstSegment(zoneName, start, end, o, isDST) {
  if (start >= end) {
    return;
  }
  let segs = dstSegmentCache.get(zoneName);
  if (segs === undefined) {
    if (dstSegmentCache.size >= DST_CACHE_MAX_ZONES) {
      dstSegmentCache.clear();
    }
    segs = [];
    dstSegmentCache.set(zoneName, segs);
  }
  if (segs.length >= DST_CACHE_MAX_SEGMENTS_PER_ZONE) {
    segs.shift();
  }
  segs.push({ start, end, o, isDST });
}

function computeIsInDST(zone, ts, o) {
  if (!Number.isInteger(ts)) {
    const truncated = Math.trunc(ts);
    if (zone.offset(truncated) === o) {
      ts = truncated;
    }
  }
  if (
    ts >= MAX_DATE - (DST_STAIR_SPAN_MS + DST_MAX_SPAN_MS) &&
    isBuiltinTzdbZone(zone) &&
    zone.offset(ts - GREGORIAN_400Y_MS) === o
  ) {
    ts -= GREGORIAN_400Y_MS;
  }
  const canCache =
    isBuiltinIanaZone(zone) &&
    Number.isInteger(ts) &&
    ts > -MAX_DATE + DST_STAIR_SPAN_MS &&
    ts < MAX_DATE - (DST_STAIR_SPAN_MS + DST_MAX_SPAN_MS);
  const cacheKey = canCache ? zone.zoneName : null;
  if (canCache) {
    const segs = dstSegmentCache.get(cacheKey);
    if (segs !== undefined) {
      for (let i = segs.length - 1; i >= 0; i--) {
        const seg = segs[i];
        if (ts >= seg.start && ts < seg.end && seg.o === o) {
          return seg.isDST;
        }
      }
    }
  }

  let next = findOffsetTransition(zone, ts, o, 1, DST_MAX_SPAN_MS);
  let prevNear = null;
  if (!next) {
    prevNear = findOffsetTransition(zone, ts, o, -1, DST_STAIR_SPAN_MS);
    if (prevNear && prevNear.offset < o) {
      const remSpan = prevNear.ts + DST_STAIR_SPAN_MS - (ts + DST_MAX_SPAN_MS);
      if (remSpan > 0 && ts + DST_MAX_SPAN_MS < MAX_DATE) {
        next = findOffsetTransition(zone, ts + DST_MAX_SPAN_MS, o, 1, remSpan);
      }
    }
    if (!next) {
      if (prevNear && prevNear.offset < o && o - prevNear.offset >= 20) {
        const hi = Math.min(MAX_DATE, prevNear.ts + DST_ABOLISH_SPAN_MS);
        if (prevNear.ts < hi && zone.offset(hi) === o) {
          const names = readOffsetNameBounds(zone, prevNear.ts, hi);
          if (
            names &&
            names.startName !== names.endName &&
            DST_DAYLIGHT_NAME_RE.test(names.startName) &&
            !DST_DAYLIGHT_NAME_RE.test(names.endName)
          ) {
            const splitTs = safeFindOffsetNameTransition(zone, prevNear.ts, hi, names.startName);
            if (
              splitTs !== null &&
              !findOffsetTransition(zone, splitTs - 1, o, 1, DST_MAX_SPAN_MS)
            ) {
              if (canCache) {
                const farNext = findOffsetTransition(
                  zone,
                  ts + DST_MAX_SPAN_MS,
                  o,
                  1,
                  DST_HALF_SPAN_MS
                );
                const safeEnd = farNext ? farNext.ts - DST_MAX_SPAN_MS : ts + DST_HALF_SPAN_MS;
                cacheDstSegment(cacheKey, prevNear.ts, splitTs, o, true);
                cacheDstSegment(cacheKey, splitTs, safeEnd, o, false);
              }
              return ts < splitTs;
            }
          }
        }
      }
      if (
        checkMultiYearDstDome(
          zone,
          ts,
          o,
          prevNear,
          DST_STAIR_SPAN_MS,
          null,
          DST_MAX_SPAN_MS,
          canCache,
          cacheKey
        )
      ) {
        return true;
      }
      if (canCache) {
        const safeStart = prevNear ? prevNear.ts : ts - (DST_STAIR_SPAN_MS - DST_ABOLISH_SPAN_MS);
        const farNext = findOffsetTransition(zone, ts + DST_MAX_SPAN_MS, o, 1, DST_HALF_SPAN_MS);
        const safeEnd = farNext ? farNext.ts - DST_MAX_SPAN_MS : ts + DST_HALF_SPAN_MS;
        cacheDstSegment(cacheKey, safeStart, safeEnd, o, false);
      }
      return false;
    }
  }

  if (next.offset > o) {
    const remBack = DST_STAIR_SPAN_MS - (next.ts - ts);
    const prev = prevNear || (remBack > 0 ? findOffsetTransition(zone, ts, o, -1, remBack) : null);
    if (prev && prev.offset < o) {
      const segLen = next.ts - prev.ts;
      if (segLen < DST_STAIR_SHORT_MS) {
        const next2 = findOffsetTransition(zone, next.ts, next.offset, 1, DST_MAX_SPAN_MS - segLen);
        let isDST = false;
        if (next2 && next2.offset < next.offset && next2.ts - prev.ts < DST_MAX_SPAN_MS) {
          if (next.offset - o >= 720 || next2.offset < o) {
            isDST = true;
          } else if (next2.ts - prev.ts < DST_STAIR_SHORT_MS) {
            const next3 = findOffsetTransition(
              zone,
              next2.ts,
              next2.offset,
              1,
              DST_STAIR_SHORT_MS - (next2.ts - prev.ts)
            );
            isDST = Boolean(next3 && next3.offset < o && next3.ts - prev.ts < DST_STAIR_SHORT_MS);
          }
        }
        if (canCache) {
          cacheDstSegment(cacheKey, prev.ts, next.ts, o, isDST);
        }
        return isDST;
      }
      if (segLen < DST_STAIR_SPAN_MS) {
        const next2 = findOffsetTransition(zone, next.ts, next.offset, 1, DST_MAX_SPAN_MS);
        if (
          next2 &&
          next2.offset === o &&
          next2.ts - next.ts < DST_MAX_SPAN_MS &&
          o - prev.offset >= 20
        ) {
          const names = readOffsetNameBounds(zone, prev.ts, next.ts - 1);
          if (
            names &&
            names.startName !== names.endName &&
            !DST_STANDARD_NAME_RE.test(names.startName)
          ) {
            const splitTs = safeFindOffsetNameTransition(
              zone,
              prev.ts,
              next.ts - 1,
              names.startName
            );
            if (splitTs !== null) {
              if (canCache) {
                cacheDstSegment(cacheKey, prev.ts, splitTs, o, true);
                cacheDstSegment(cacheKey, splitTs, next.ts, o, false);
              }
              return ts < splitTs;
            }
          }
        }
      }
      if (canCache) {
        cacheDstSegment(cacheKey, prev.ts, next.ts, o, false);
      }
      return false;
    }
    if (canCache) {
      const safeStart = prev ? prev.ts : next.ts - DST_STAIR_SPAN_MS;
      cacheDstSegment(cacheKey, safeStart, next.ts, o, false);
    }
    return false;
  }

  const prev = prevNear || findOffsetTransition(zone, ts, o, -1, DST_STAIR_SPAN_MS);
  const segLen = prev ? next.ts - prev.ts : Infinity;

  if (prev && prev.offset < o && segLen < DST_MAX_SPAN_MS) {
    if (segLen >= DST_STAIR_SHORT_MS) {
      const names = readOffsetNameBounds(zone, prev.ts, next.ts - 1);
      if (names) {
        const startIsStd = DST_STANDARD_NAME_RE.test(names.startName);
        const endIsStd = DST_STANDARD_NAME_RE.test(names.endName);
        if (startIsStd && endIsStd) {
          if (canCache) {
            cacheDstSegment(cacheKey, prev.ts, next.ts, o, false);
          }
          return false;
        }
        if (
          names.startName !== names.endName &&
          startIsStd !== endIsStd &&
          !DST_GMT_NAME_RE.test(names.startName) &&
          !DST_GMT_NAME_RE.test(names.endName)
        ) {
          const splitTs = safeFindOffsetNameTransition(zone, prev.ts, next.ts - 1, names.startName);
          if (splitTs !== null) {
            if (canCache) {
              cacheDstSegment(cacheKey, prev.ts, splitTs, o, !startIsStd);
              cacheDstSegment(cacheKey, splitTs, next.ts, o, startIsStd);
            }
            return startIsStd ? ts >= splitTs : ts < splitTs;
          }
        }
      }
    }
    if (canCache) {
      cacheDstSegment(cacheKey, prev.ts, next.ts, o, true);
    }
    return true;
  }

  if (prev && prev.offset > o && segLen < DST_STAIR_SPAN_MS) {
    const next2 = findOffsetTransition(zone, next.ts, next.offset, 1, DST_MAX_SPAN_MS);
    const valleyLen = next2 ? next2.ts - next.ts : DST_MAX_SPAN_MS;
    if (!next2 || next2.offset !== o || valleyLen >= DST_MAX_SPAN_MS) {
      if (segLen < DST_STAIR_SHORT_MS) {
        let isDST = false;
        if (prev.ts > -MAX_DATE && zone.offset(prev.ts - 1) === prev.offset) {
          const prev2 = findOffsetTransition(
            zone,
            prev.ts - 1,
            prev.offset,
            -1,
            DST_MAX_SPAN_MS - segLen
          );
          if (prev2 && prev2.offset < prev.offset && next.ts - prev2.ts < DST_MAX_SPAN_MS) {
            if (prev2.offset < o) {
              isDST = true;
            } else if (prev2.ts > -MAX_DATE && zone.offset(prev2.ts - 1) === prev2.offset) {
              const prev3 = findOffsetTransition(
                zone,
                prev2.ts - 1,
                prev2.offset,
                -1,
                DST_MAX_SPAN_MS - (next.ts - prev2.ts)
              );
              isDST = Boolean(prev3 && prev3.offset < o && next.ts - prev3.ts < DST_MAX_SPAN_MS);
            }
          }
        }
        if (canCache) {
          cacheDstSegment(cacheKey, prev.ts, next.ts, o, isDST);
        }
        return isDST;
      }
    } else {
      if (segLen < DST_STAIR_SHORT_MS) {
        if (canCache) {
          cacheDstSegment(cacheKey, prev.ts, next.ts, o, true);
        }
        return true;
      }

      const lo = Math.max(prev.ts, next.ts - DST_MAX_SPAN_MS);
      const names = readOffsetNameBounds(zone, lo, next.ts - 1);
      if (names) {
        if (
          DST_STANDARD_NAME_RE.test(names.startName) &&
          DST_STANDARD_NAME_RE.test(names.endName)
        ) {
          if (canCache) {
            cacheDstSegment(cacheKey, prev.ts, next.ts, o, false);
          }
          return false;
        }
        if (
          names.startName !== names.endName &&
          !DST_STANDARD_NAME_RE.test(names.endName) &&
          !DST_GMT_NAME_RE.test(names.endName)
        ) {
          const splitTs = safeFindOffsetNameTransition(zone, lo, next.ts - 1, names.startName);
          if (splitTs !== null) {
            if (canCache) {
              cacheDstSegment(cacheKey, prev.ts, splitTs, o, false);
              cacheDstSegment(cacheKey, splitTs, next.ts, o, true);
            }
            return ts >= splitTs;
          }
        }
      }

      const splitTs = Math.min(
        next.ts,
        Math.max(prev.ts + Math.max(valleyLen, DST_HALF_SPAN_MS), next.ts - DST_MAX_SPAN_MS)
      );
      if (canCache) {
        cacheDstSegment(cacheKey, prev.ts, splitTs, o, false);
        cacheDstSegment(cacheKey, splitTs, next.ts, o, true);
      }
      return ts >= splitTs;
    }
  }

  const lo = Math.max(prev ? prev.ts : -MAX_DATE, next.ts - DST_MAX_SPAN_MS);
  if (lo < next.ts - 1 && zone.offset(lo) === o) {
    const names = readOffsetNameBounds(zone, lo, next.ts - 1);
    if (
      names &&
      names.startName !== names.endName &&
      !DST_DAYLIGHT_NAME_RE.test(names.startName) &&
      DST_DAYLIGHT_NAME_RE.test(names.endName)
    ) {
      const splitTs = safeFindOffsetNameTransition(zone, lo, next.ts - 1, names.startName);
      if (splitTs !== null) {
        if (canCache) {
          cacheDstSegment(cacheKey, lo, splitTs, o, false);
          cacheDstSegment(cacheKey, splitTs, next.ts, o, true);
        }
        return ts >= splitTs;
      }
    }
  }
  if (
    checkMultiYearDstDome(
      zone,
      ts,
      o,
      prev,
      DST_STAIR_SPAN_MS,
      next,
      DST_MAX_SPAN_MS,
      canCache,
      cacheKey
    )
  ) {
    return true;
  }
  if (canCache) {
    cacheDstSegment(cacheKey, lo, next.ts, o, false);
  }
  return false;
}

/**
 * A DateTime is an immutable data structure representing a specific date and time and accompanying methods. It contains class and instance methods for creating, parsing, interrogating, transforming, and formatting them.
 *
 * A DateTime comprises of:
 * * A timestamp. Each DateTime instance refers to a specific millisecond of the Unix epoch.
 * * A time zone. Each instance is considered in the context of a specific zone (by default the local system's zone).
 * * Configuration properties that effect how output strings are formatted, such as `locale`, `numberingSystem`, and `outputCalendar`.
 *
 * Here is a brief overview of the most commonly used functionality it provides:
 *
 * * **Creation**: To create a DateTime from its components, use one of its factory class methods: {@link DateTime.local}, {@link DateTime.utc}, and (most flexibly) {@link DateTime.fromObject}. To create one from a standard string format, use {@link DateTime.fromISO}, {@link DateTime.fromHTTP}, and {@link DateTime.fromRFC2822}. To create one from a custom string format, use {@link DateTime.fromFormat}. To create one from a native JS date, use {@link DateTime.fromJSDate}.
 * * **Gregorian calendar and time**: To examine the Gregorian properties of a DateTime individually (i.e as opposed to collectively through {@link DateTime#toObject}), use the {@link DateTime#year}, {@link DateTime#month},
 * {@link DateTime#day}, {@link DateTime#hour}, {@link DateTime#minute}, {@link DateTime#second}, {@link DateTime#millisecond} accessors.
 * * **Week calendar**: For ISO week calendar attributes, see the {@link DateTime#weekYear}, {@link DateTime#weekNumber}, and {@link DateTime#weekday} accessors.
 * * **Configuration** See the {@link DateTime#locale} and {@link DateTime#numberingSystem} accessors.
 * * **Transformation**: To transform the DateTime into other DateTimes, use {@link DateTime#set}, {@link DateTime#reconfigure}, {@link DateTime#setZone}, {@link DateTime#setLocale}, {@link DateTime#plus}, {@link DateTime#minus}, {@link DateTime#endOf}, {@link DateTime#startOf}, {@link DateTime#toUTC}, and {@link DateTime#toLocal}.
 * * **Output**: To convert the DateTime to other representations, use the {@link DateTime#toRelative}, {@link DateTime#toRelativeCalendar}, {@link DateTime#toJSON}, {@link DateTime#toISO}, {@link DateTime#toHTTP}, {@link DateTime#toObject}, {@link DateTime#toRFC2822}, {@link DateTime#toString}, {@link DateTime#toLocaleString}, {@link DateTime#toFormat}, {@link DateTime#toMillis} and {@link DateTime#toJSDate}.
 *
 * There's plenty others documented below. In addition, for more information on subtler topics like internationalization, time zones, alternative calendars, validity, and so on, see the external documentation.
 */
export default class DateTime {
  /**
   * @access private
   */
  constructor(config) {
    const zone = config.zone || Settings.defaultZone;

    let invalid =
      config.invalid ||
      (Number.isNaN(config.ts) ? new Invalid("invalid input") : null) ||
      (!zone.isValid ? unsupportedZone(zone) : null);
    /**
     * @access private
     */
    this.ts = isUndefined(config.ts) ? Settings.now() : config.ts;

    let c = null;
    let o = null;
    if (!invalid) {
      const unchanged = config.old && config.old.ts === this.ts && config.old.zone.equals(zone);

      if (unchanged) {
        c = config.old.c;
        o = config.old.o;
      } else if (this.ts < -MAX_DATE || this.ts > MAX_DATE) {
        invalid = new Invalid("invalid input");
      } else {
        // If an offset has been passed and we have not been called from
        // clone(), we can trust it and avoid the offset calculation.
        const ot = isNumber(config.o) && !config.old ? config.o : zone.offset(this.ts);
        c = tsToObj(this.ts, ot);
        invalid = Number.isNaN(c.year) ? new Invalid("invalid input") : null;
        c = invalid ? null : c;
        o = invalid ? null : ot;
      }
    }

    /**
     * @access private
     */
    this._zone = zone;
    /**
     * @access private
     */
    this.loc = config.loc || Locale.create();
    /**
     * @access private
     */
    this.invalid = invalid;
    /**
     * @access private
     */
    this.weekData = null;
    /**
     * @access private
     */
    this.localWeekData = null;
    /**
     * @access private
     */
    this.c = c;

    /**
     * @access private
     */
    this._wasHole = config.wasHole || false;

    this.o = o;
    /**
     * @access private
     */
    this.isLuxonDateTime = true;
  }

  // CONSTRUCT

  /**
   * Create a DateTime for the current instant, in the system's time zone.
   *
   * Use Settings to override these default values if needed.
   * @example DateTime.now().toISO() //~> now in the ISO format
   * @return {DateTime}
   */
  static now() {
    return returnOrInvalid(new DateTime({}));
  }

  /**
   * Create a local DateTime
   * @param {number} [year] - The calendar year. If omitted (as in, call `local()` with no arguments), the current time will be used
   * @param {number} [month=1] - The month, 1-indexed
   * @param {number} [day=1] - The day of the month, 1-indexed
   * @param {number} [hour=0] - The hour of the day, in 24-hour time
   * @param {number} [minute=0] - The minute of the hour, meaning a number between 0 and 59
   * @param {number} [second=0] - The second of the minute, meaning a number between 0 and 59
   * @param {number} [millisecond=0] - The millisecond of the second, meaning a number between 0 and 999
   * @example DateTime.local()                                  //~> now
   * @example DateTime.local({ zone: "America/New_York" })      //~> now, in US east coast time
   * @example DateTime.local(2017)                              //~> 2017-01-01T00:00:00
   * @example DateTime.local(2017, 3)                           //~> 2017-03-01T00:00:00
   * @example DateTime.local(2017, 3, 12, { locale: "fr" })     //~> 2017-03-12T00:00:00, with a French locale
   * @example DateTime.local(2017, 3, 12, 5)                    //~> 2017-03-12T05:00:00
   * @example DateTime.local(2017, 3, 12, 5, { zone: "utc" })   //~> 2017-03-12T05:00:00, in UTC
   * @example DateTime.local(2017, 3, 12, 5, 45)                //~> 2017-03-12T05:45:00
   * @example DateTime.local(2017, 3, 12, 5, 45, 10)            //~> 2017-03-12T05:45:10
   * @example DateTime.local(2017, 3, 12, 5, 45, 10, 765)       //~> 2017-03-12T05:45:10.765
   * @return {DateTime}
   */
  static local() {
    const [opts, args] = lastOpts(arguments),
      [year, month, day, hour, minute, second, millisecond] = args;
    return quickDT({ year, month, day, hour, minute, second, millisecond }, opts);
  }

  /**
   * Create a DateTime in UTC
   * @param {number} [year] - The calendar year. If omitted (as in, call `utc()` with no arguments), the current time will be used
   * @param {number} [month=1] - The month, 1-indexed
   * @param {number} [day=1] - The day of the month
   * @param {number} [hour=0] - The hour of the day, in 24-hour time
   * @param {number} [minute=0] - The minute of the hour, meaning a number between 0 and 59
   * @param {number} [second=0] - The second of the minute, meaning a number between 0 and 59
   * @param {number} [millisecond=0] - The millisecond of the second, meaning a number between 0 and 999
   * @param {Object} options - configuration options for the DateTime
   * @param {string} [options.locale] - a locale to set on the resulting DateTime instance
   * @param {string} [options.outputCalendar] - the output calendar to set on the resulting DateTime instance
   * @param {string} [options.numberingSystem] - the numbering system to set on the resulting DateTime instance
   * @param {string} [options.weekSettings] - the week settings to set on the resulting DateTime instance
   * @example DateTime.utc()                                              //~> now
   * @example DateTime.utc(2017)                                          //~> 2017-01-01T00:00:00Z
   * @example DateTime.utc(2017, 3)                                       //~> 2017-03-01T00:00:00Z
   * @example DateTime.utc(2017, 3, 12)                                   //~> 2017-03-12T00:00:00Z
   * @example DateTime.utc(2017, 3, 12, 5)                                //~> 2017-03-12T05:00:00Z
   * @example DateTime.utc(2017, 3, 12, 5, 45)                            //~> 2017-03-12T05:45:00Z
   * @example DateTime.utc(2017, 3, 12, 5, 45, { locale: "fr" })          //~> 2017-03-12T05:45:00Z with a French locale
   * @example DateTime.utc(2017, 3, 12, 5, 45, 10)                        //~> 2017-03-12T05:45:10Z
   * @example DateTime.utc(2017, 3, 12, 5, 45, 10, 765, { locale: "fr" }) //~> 2017-03-12T05:45:10.765Z with a French locale
   * @return {DateTime}
   */
  static utc() {
    const [opts, args] = lastOpts(arguments),
      [year, month, day, hour, minute, second, millisecond] = args;

    opts.zone = FixedOffsetZone.utcInstance;
    return quickDT({ year, month, day, hour, minute, second, millisecond }, opts);
  }

  /**
   * Create a DateTime from a JavaScript Date object. Uses the default zone.
   * @param {Date} date - a JavaScript Date object
   * @param {Object} options - configuration options for the DateTime
   * @param {string|Zone} [options.zone='local'] - the zone to place the DateTime into
   * @return {DateTime}
   */
  static fromJSDate(date, options = {}) {
    const ts = isDate(date) ? date.valueOf() : NaN;
    if (Number.isNaN(ts)) {
      return DateTime.invalid("invalid input");
    }

    const zoneToUse = normalizeZone(options.zone, Settings.defaultZone);
    if (!zoneToUse.isValid) {
      return DateTime.invalid(unsupportedZone(zoneToUse));
    }

    return returnOrInvalid(
      new DateTime({
        ts: ts,
        zone: zoneToUse,
        loc: Locale.fromObject(options),
      })
    );
  }

  /**
   * Create a DateTime from a number of milliseconds since the epoch (meaning since 1 January 1970 00:00:00 UTC). Uses the default zone.
   * @param {number} milliseconds - a number of milliseconds since 1970 UTC
   * @param {Object} options - configuration options for the DateTime
   * @param {string|Zone} [options.zone='local'] - the zone to place the DateTime into
   * @param {string} [options.locale] - a locale to set on the resulting DateTime instance
   * @param {string} options.outputCalendar - the output calendar to set on the resulting DateTime instance
   * @param {string} options.numberingSystem - the numbering system to set on the resulting DateTime instance
   * @param {string} options.weekSettings - the week settings to set on the resulting DateTime instance
   * @return {DateTime}
   */
  static fromMillis(milliseconds, options = {}) {
    if (!isNumber(milliseconds)) {
      throw new InvalidArgumentError(
        `fromMillis requires a numerical input, but received a ${typeof milliseconds} with value ${milliseconds}`
      );
    } else if (milliseconds < -MAX_DATE || milliseconds > MAX_DATE) {
      // this isn't perfect because we can still end up out of range because of additional shifting, but it's a start
      return DateTime.invalid("Timestamp out of range");
    } else {
      return returnOrInvalid(
        new DateTime({
          ts: milliseconds + 0,
          zone: normalizeZone(options.zone, Settings.defaultZone),
          loc: Locale.fromObject(options),
        })
      );
    }
  }

  /**
   * Create a DateTime from a number of seconds since the epoch (meaning since 1 January 1970 00:00:00 UTC). Uses the default zone.
   * @param {number} seconds - a number of seconds since 1970 UTC
   * @param {Object} options - configuration options for the DateTime
   * @param {string|Zone} [options.zone='local'] - the zone to place the DateTime into
   * @param {string} [options.locale] - a locale to set on the resulting DateTime instance
   * @param {string} options.outputCalendar - the output calendar to set on the resulting DateTime instance
   * @param {string} options.numberingSystem - the numbering system to set on the resulting DateTime instance
   * @param {string} options.weekSettings - the week settings to set on the resulting DateTime instance
   * @return {DateTime}
   */
  static fromSeconds(seconds, options = {}) {
    if (!isNumber(seconds)) {
      throw new InvalidArgumentError("fromSeconds requires a numerical input");
    } else {
      const raw = seconds * 1000;
      const rounded = Math.round(raw);
      let ts = raw;
      if (Number.isFinite(rounded)) {
        if (rounded / 1000 === seconds) {
          ts = rounded + 0;
        } else if (rounded - raw === 0.5 && (rounded - 1) / 1000 === seconds) {
          ts = rounded - 1 + 0;
        }
      }
      return returnOrInvalid(
        new DateTime({
          ts,
          zone: normalizeZone(options.zone, Settings.defaultZone),
          loc: Locale.fromObject(options),
        })
      );
    }
  }

  /**
   * Create a DateTime from a JavaScript object with keys like 'year' and 'hour' with reasonable defaults.
   * @param {Object} obj - the object to create the DateTime from
   * @param {number} obj.year - a year, such as 1987
   * @param {number} obj.month - a month, 1-12
   * @param {number} obj.day - a day of the month, 1-31, depending on the month
   * @param {number} obj.ordinal - day of the year, 1-365 or 366
   * @param {number} obj.weekYear - an ISO week year
   * @param {number} obj.weekNumber - an ISO week number, between 1 and 52 or 53, depending on the year
   * @param {number} obj.weekday - an ISO weekday, 1-7, where 1 is Monday and 7 is Sunday
   * @param {number} obj.localWeekYear - a week year, according to the locale
   * @param {number} obj.localWeekNumber - a week number, between 1 and 52 or 53, depending on the year, according to the locale
   * @param {number} obj.localWeekday - a weekday, 1-7, where 1 is the first and 7 is the last day of the week, according to the locale
   * @param {number} obj.hour - hour of the day, 0-23
   * @param {number} obj.minute - minute of the hour, 0-59
   * @param {number} obj.second - second of the minute, 0-59
   * @param {number} obj.millisecond - millisecond of the second, 0-999
   * @param {Object} opts - options for creating this DateTime
   * @param {string|Zone} [opts.zone='local'] - interpret the numbers in the context of a particular zone. Can take any value taken as the first argument to setZone()
   * @param {string} [opts.locale='system\'s locale'] - a locale to set on the resulting DateTime instance
   * @param {string} opts.outputCalendar - the output calendar to set on the resulting DateTime instance
   * @param {string} opts.numberingSystem - the numbering system to set on the resulting DateTime instance
   * @param {string} opts.weekSettings - the week settings to set on the resulting DateTime instance
   * @example DateTime.fromObject({ year: 1982, month: 5, day: 25}).toISODate() //=> '1982-05-25'
   * @example DateTime.fromObject({ year: 1982 }).toISODate() //=> '1982-01-01'
   * @example DateTime.fromObject({ hour: 10, minute: 26, second: 6 }) //~> today at 10:26:06
   * @example DateTime.fromObject({ hour: 10, minute: 26, second: 6 }, { zone: 'utc' }),
   * @example DateTime.fromObject({ hour: 10, minute: 26, second: 6 }, { zone: 'local' })
   * @example DateTime.fromObject({ hour: 10, minute: 26, second: 6 }, { zone: 'America/New_York' })
   * @example DateTime.fromObject({ weekYear: 2016, weekNumber: 2, weekday: 3 }).toISODate() //=> '2016-01-13'
   * @example DateTime.fromObject({ localWeekYear: 2022, localWeekNumber: 1, localWeekday: 1 }, { locale: "en-US" }).toISODate() //=> '2021-12-26'
   * @return {DateTime}
   */
  static fromObject(obj, opts = {}) {
    obj = obj || {};
    const zoneToUse = normalizeZone(opts.zone, Settings.defaultZone);
    if (!zoneToUse.isValid) {
      return DateTime.invalid(unsupportedZone(zoneToUse));
    }

    const loc = Locale.fromObject(opts);
    const normalized = normalizeObject(obj, normalizeUnitWithLocalWeeks);
    const { minDaysInFirstWeek, startOfWeek, useLocaleWeeks } = usesLocalWeekValues(
      normalized,
      loc
    );

    const tsNow = opts.overrideNow != null ? opts.overrideNow : Settings.now(),
      offsetNow = zoneToUse.offset(tsNow),
      offsetProvis = !isUndefined(opts.specificOffset) ? opts.specificOffset : offsetNow,
      containsOrdinal = !isUndefined(normalized.ordinal),
      containsGregorYear = !isUndefined(normalized.year),
      containsGregorMD = !isUndefined(normalized.month) || !isUndefined(normalized.day),
      containsGregor = containsGregorYear || containsGregorMD,
      definiteWeekDef = !isUndefined(normalized.weekYear) || !isUndefined(normalized.weekNumber);

    // cases:
    // just a weekday -> this week's instance of that weekday, no worries
    // (gregorian data or ordinal) + (weekYear or weekNumber) -> error
    // (gregorian month or day) + ordinal -> error
    // otherwise just use weeks or ordinals or gregorian, depending on what's specified

    if ((containsGregor || containsOrdinal) && definiteWeekDef) {
      throw new ConflictingSpecificationError(
        "Can't mix weekYear/weekNumber units with year/month/day or ordinals"
      );
    }

    if (containsGregorMD && containsOrdinal) {
      throw new ConflictingSpecificationError("Can't mix ordinal dates with month/day");
    }

    const useWeekData =
      definiteWeekDef || (!isUndefined(normalized.weekday) && !containsGregor && !containsOrdinal);

    // configure ourselves to deal with gregorian dates or week stuff
    let units,
      defaultValues,
      objNow = opts.overrideNowObj || tsToObj(tsNow, offsetNow);
    if (useWeekData) {
      units = orderedWeekUnits;
      defaultValues = defaultWeekUnitValues;
      objNow = gregorianToWeek(objNow, minDaysInFirstWeek, startOfWeek);
    } else if (containsOrdinal) {
      units = orderedOrdinalUnits;
      defaultValues = defaultOrdinalUnitValues;
      objNow = gregorianToOrdinal(objNow);
    } else {
      units = orderedUnits;
      defaultValues = defaultUnitValues;
    }

    // set default values for missing stuff
    let foundFirst = false;
    for (const u of units) {
      const v = normalized[u];
      if (!isUndefined(v)) {
        foundFirst = true;
      } else if (foundFirst) {
        normalized[u] = defaultValues[u];
      } else {
        normalized[u] = objNow[u];
      }
    }

    // make sure the values we have are in range
    const higherOrderInvalid = useWeekData
        ? hasInvalidWeekData(normalized, minDaysInFirstWeek, startOfWeek)
        : containsOrdinal
        ? hasInvalidOrdinalData(normalized)
        : hasInvalidGregorianData(normalized),
      invalid = higherOrderInvalid || hasInvalidTimeData(normalized);

    if (invalid) {
      return DateTime.invalid(invalid);
    }

    // compute the actual time
    const gregorian = useWeekData
      ? weekToGregorian(normalized, minDaysInFirstWeek, startOfWeek)
      : containsOrdinal
      ? ordinalToGregorian(normalized)
      : normalized;

    const [tsFinal, offsetFinal, wasHole] = objToTS(gregorian, offsetProvis, zoneToUse),
      inst = new DateTime({
        ts: tsFinal,
        zone: zoneToUse,
        o: offsetFinal,
        loc,
        wasHole,
      });

    if (!inst.isValid) {
      return DateTime.invalid(inst.invalid);
    }

    // gregorian/ordinal data + weekday serves only to validate
    if (!isUndefined(normalized.weekday) && (containsGregor || containsOrdinal)) {
      const isoWeekday = dayOfWeek(gregorian.year, gregorian.month, gregorian.day);
      const expectedWeekday = useLocaleWeeks
        ? isoWeekdayToLocal(isoWeekday, startOfWeek)
        : isoWeekday;
      if (normalized.weekday !== expectedWeekday) {
        return DateTime.invalid(
          "mismatched weekday",
          `you can't specify both a weekday of ${normalized.weekday} and a date of ${inst.toISO()}`
        );
      }
    }

    return inst;
  }

  /**
   * Create a DateTime from an ISO 8601 string
   * @param {string} text - the ISO string
   * @param {Object} opts - options to affect the creation
   * @param {string|Zone} [opts.zone='local'] - use this zone if no offset is specified in the input string itself. Will also convert the time to this zone
   * @param {boolean} [opts.setZone=false] - override the zone with a fixed-offset zone specified in the string itself, if it specifies one
   * @param {string} [opts.locale='system's locale'] - a locale to set on the resulting DateTime instance
   * @param {string} [opts.outputCalendar] - the output calendar to set on the resulting DateTime instance
   * @param {string} [opts.numberingSystem] - the numbering system to set on the resulting DateTime instance
   * @param {string} [opts.weekSettings] - the week settings to set on the resulting DateTime instance
   * @example DateTime.fromISO('2016-05-25T09:08:34.123')
   * @example DateTime.fromISO('2016-05-25T09:08:34.123+06:00')
   * @example DateTime.fromISO('2016-05-25T09:08:34.123+06:00', {setZone: true})
   * @example DateTime.fromISO('2016-05-25T09:08:34.123', {zone: 'utc'})
   * @example DateTime.fromISO('2016-W05-4')
   * @return {DateTime}
   */
  static fromISO(text, opts = {}) {
    const [vals, parsedZone, specificOffset, isUTC] = parseISODate(text);
    return parseDataToDateTime(vals, parsedZone, opts, "ISO 8601", text, specificOffset, isUTC);
  }

  /**
   * Create a DateTime from an RFC 2822 string
   * @param {string} text - the RFC 2822 string
   * @param {Object} opts - options to affect the creation
   * @param {string|Zone} [opts.zone='local'] - convert the time to this zone. Since the offset is always specified in the string itself, this has no effect on the interpretation of string, merely the zone the resulting DateTime is expressed in.
   * @param {boolean} [opts.setZone=false] - override the zone with a fixed-offset zone specified in the string itself, if it specifies one
   * @param {string} [opts.locale='system's locale'] - a locale to set on the resulting DateTime instance
   * @param {string} opts.outputCalendar - the output calendar to set on the resulting DateTime instance
   * @param {string} opts.numberingSystem - the numbering system to set on the resulting DateTime instance
   * @param {string} opts.weekSettings - the week settings to set on the resulting DateTime instance
   * @example DateTime.fromRFC2822('25 Nov 2016 13:23:12 GMT')
   * @example DateTime.fromRFC2822('Fri, 25 Nov 2016 13:23:12 +0600')
   * @example DateTime.fromRFC2822('25 Nov 2016 13:23 Z')
   * @return {DateTime}
   */
  static fromRFC2822(text, opts = {}) {
    const [vals, parsedZone] = parseRFC2822Date(text);
    return parseDataToDateTime(vals, parsedZone, opts, "RFC 2822", text);
  }

  /**
   * Create a DateTime from an HTTP header date
   * @see https://www.w3.org/Protocols/rfc2616/rfc2616-sec3.html#sec3.3.1
   * @param {string} text - the HTTP header date
   * @param {Object} opts - options to affect the creation
   * @param {string|Zone} [opts.zone='local'] - convert the time to this zone. Since HTTP dates are always in UTC, this has no effect on the interpretation of string, merely the zone the resulting DateTime is expressed in.
   * @param {boolean} [opts.setZone=false] - override the zone with the fixed-offset zone specified in the string. For HTTP dates, this is always UTC, so this option is equivalent to setting the `zone` option to 'utc', but this option is included for consistency with similar methods.
   * @param {string} [opts.locale='system's locale'] - a locale to set on the resulting DateTime instance
   * @param {string} opts.outputCalendar - the output calendar to set on the resulting DateTime instance
   * @param {string} opts.numberingSystem - the numbering system to set on the resulting DateTime instance
   * @param {string} opts.weekSettings - the week settings to set on the resulting DateTime instance
   * @example DateTime.fromHTTP('Sun, 06 Nov 1994 08:49:37 GMT')
   * @example DateTime.fromHTTP('Sunday, 06-Nov-94 08:49:37 GMT')
   * @example DateTime.fromHTTP('Sun Nov  6 08:49:37 1994')
   * @return {DateTime}
   */
  static fromHTTP(text, opts = {}) {
    const [vals, parsedZone] = parseHTTPDate(text);
    return parseDataToDateTime(vals, parsedZone, opts, "HTTP", text);
  }

  /**
   * Create a DateTime from an input string and format string.
   * Defaults to en-US if no locale has been specified, regardless of the system's locale. For a table of tokens and their interpretations, see [here](https://moment.github.io/luxon/#/parsing?id=table-of-tokens).
   * @param {string} text - the string to parse
   * @param {string} fmt - the format the string is expected to be in (see the link below for the formats)
   * @param {Object} opts - options to affect the creation
   * @param {string|Zone} [opts.zone='local'] - use this zone if no offset is specified in the input string itself. Will also convert the DateTime to this zone
   * @param {boolean} [opts.setZone=false] - override the zone with a zone specified in the string itself, if it specifies one
   * @param {string} [opts.locale='en-US'] - a locale string to use when parsing. Will also set the DateTime to this locale
   * @param {string} opts.numberingSystem - the numbering system to use when parsing. Will also set the resulting DateTime to this numbering system
   * @param {string} opts.weekSettings - the week settings to set on the resulting DateTime instance
   * @param {string} opts.outputCalendar - the output calendar to set on the resulting DateTime instance
   * @return {DateTime}
   */
  static fromFormat(text, fmt, opts = {}) {
    if (isUndefined(text) || isUndefined(fmt)) {
      throw new InvalidArgumentError("fromFormat requires an input string and a format");
    }

    const { locale = null, numberingSystem = null } = opts,
      localeToUse = Locale.fromOpts({
        locale,
        numberingSystem,
        defaultToEN: true,
      }),
      [vals, parsedZone, specificOffset, invalid] = parseFromTokens(localeToUse, text, fmt);
    if (invalid) {
      return DateTime.invalid(invalid);
    } else {
      return parseDataToDateTime(vals, parsedZone, opts, `format ${fmt}`, text, specificOffset);
    }
  }

  /**
   * @deprecated use fromFormat instead
   */
  static fromString(text, fmt, opts = {}) {
    return DateTime.fromFormat(text, fmt, opts);
  }

  /**
   * Create a DateTime from a SQL date, time, or datetime
   * Defaults to en-US if no locale has been specified, regardless of the system's locale
   * @param {string} text - the string to parse
   * @param {Object} opts - options to affect the creation
   * @param {string|Zone} [opts.zone='local'] - use this zone if no offset is specified in the input string itself. Will also convert the DateTime to this zone
   * @param {boolean} [opts.setZone=false] - override the zone with a zone specified in the string itself, if it specifies one
   * @param {string} [opts.locale='en-US'] - a locale string to use when parsing. Will also set the DateTime to this locale
   * @param {string} opts.numberingSystem - the numbering system to use when parsing. Will also set the resulting DateTime to this numbering system
   * @param {string} opts.weekSettings - the week settings to set on the resulting DateTime instance
   * @param {string} opts.outputCalendar - the output calendar to set on the resulting DateTime instance
   * @example DateTime.fromSQL('2017-05-15')
   * @example DateTime.fromSQL('2017-05-15 09:12:34')
   * @example DateTime.fromSQL('2017-05-15 09:12:34.342')
   * @example DateTime.fromSQL('2017-05-15 09:12:34.342+06:00')
   * @example DateTime.fromSQL('2017-05-15 09:12:34.342 America/Los_Angeles')
   * @example DateTime.fromSQL('2017-05-15 09:12:34.342 America/Los_Angeles', { setZone: true })
   * @example DateTime.fromSQL('2017-05-15 09:12:34.342', { zone: 'America/Los_Angeles' })
   * @example DateTime.fromSQL('09:12:34.342')
   * @return {DateTime}
   */
  static fromSQL(text, opts = {}) {
    const [vals, parsedZone] = parseSQL(text);
    return parseDataToDateTime(vals, parsedZone, opts, "SQL", text);
  }

  /**
   * Create an invalid DateTime.
   * @param {string} reason - simple string of why this DateTime is invalid. Should not contain parameters or anything else data-dependent.
   * @param {string} [explanation=null] - longer explanation, may include parameters and other useful debugging information
   * @return {DateTime}
   */
  static invalid(reason, explanation = null) {
    if (!reason) {
      throw new InvalidArgumentError("need to specify a reason the DateTime is invalid");
    }

    const invalid = reason instanceof Invalid ? reason : new Invalid(reason, explanation);

    if (Settings.throwOnInvalid) {
      throw new InvalidDateTimeError(invalid);
    } else {
      return new DateTime({ invalid });
    }
  }

  /**
   * Check if an object is an instance of DateTime. Works across context boundaries
   * @param {object} o
   * @return {boolean}
   */
  static isDateTime(o) {
    return (o && o.isLuxonDateTime) || false;
  }

  /**
   * Produce the format string for a set of options
   * @param formatOpts
   * @param localeOpts
   * @returns {string}
   */
  static parseFormatForOpts(formatOpts, localeOpts = {}) {
    const tokenList = formatOptsToTokens(formatOpts, Locale.fromObject(localeOpts));
    return !tokenList ? null : tokenList.map((t) => (t ? t.val : null)).join("");
  }

  /**
   * Produce the the fully expanded format token for the locale
   * Does NOT quote characters, so quoted tokens will not round trip correctly
   * @param fmt
   * @param localeOpts
   * @returns {string}
   */
  static expandFormat(fmt, localeOpts = {}) {
    const expanded = expandMacroTokens(Formatter.parseFormat(fmt), Locale.fromObject(localeOpts));
    return expanded.map((t) => t.val).join("");
  }

  static resetCache() {
    zoneOffsetTs = undefined;
    zoneOffsetGuessCache.clear();
    dstSegmentCache.clear();
  }

  // INFO

  /**
   * Get the value of unit.
   * @param {string} unit - a unit such as 'minute' or 'day'
   * @example DateTime.local(2017, 7, 4).get('month'); //=> 7
   * @example DateTime.local(2017, 7, 4).get('day'); //=> 4
   * @return {number}
   */
  get(unit) {
    return this[unit];
  }

  /**
   * Returns whether the DateTime is valid. Invalid DateTimes occur when:
   * * The DateTime was created from invalid calendar information, such as the 13th month or February 30
   * * The DateTime was created by an operation on another invalid date
   * @type {boolean}
   */
  get isValid() {
    return this.invalid === null;
  }

  /**
   * Returns an error code if this DateTime is invalid, or null if the DateTime is valid
   * @type {string}
   */
  get invalidReason() {
    return this.invalid ? this.invalid.reason : null;
  }

  /**
   * Returns an explanation of why this DateTime became invalid, or null if the DateTime is valid
   * @type {string}
   */
  get invalidExplanation() {
    return this.invalid ? this.invalid.explanation : null;
  }

  /**
   * Get the locale of a DateTime, such 'en-GB'. The locale is used when formatting the DateTime
   *
   * @type {string}
   */
  get locale() {
    return this.isValid ? this.loc.locale : null;
  }

  /**
   * Get the numbering system of a DateTime, such 'beng'. The numbering system is used when formatting the DateTime
   *
   * @type {string}
   */
  get numberingSystem() {
    return this.isValid ? this.loc.numberingSystem : null;
  }

  /**
   * Get the output calendar of a DateTime, such 'islamic'. The output calendar is used when formatting the DateTime
   *
   * @type {string}
   */
  get outputCalendar() {
    return this.isValid ? this.loc.outputCalendar : null;
  }

  /**
   * Get the time zone associated with this DateTime.
   * @type {Zone}
   */
  get zone() {
    return this._zone;
  }

  /**
   * Get the name of the time zone.
   * @type {string}
   */
  get zoneName() {
    return this.isValid ? this.zone.name : null;
  }

  /**
   * Whether this DateTime was created from a "hole time" that can exist during DST due to the
   * clocks moving forward.
   *
   * @example DateTime.local(2017, 3, 12, 2).wasHole; //=> true
   * @example DateTime.local(2017, 3, 12, 4).wasHole; //=> false
   *
   * @return {boolean}
   */
  get wasHole() {
    return this._wasHole;
  }

  /**
   * Get the year
   * @example DateTime.local(2017, 5, 25).year //=> 2017
   * @type {number}
   */
  get year() {
    return this.isValid ? this.c.year : NaN;
  }

  /**
   * Get the quarter
   * @example DateTime.local(2017, 5, 25).quarter //=> 2
   * @type {number}
   */
  get quarter() {
    return this.isValid ? Math.ceil(this.c.month / 3) : NaN;
  }

  /**
   * Get the month (1-12).
   * @example DateTime.local(2017, 5, 25).month //=> 5
   * @type {number}
   */
  get month() {
    return this.isValid ? this.c.month : NaN;
  }

  /**
   * Get the day of the month (1-30ish).
   * @example DateTime.local(2017, 5, 25).day //=> 25
   * @type {number}
   */
  get day() {
    return this.isValid ? this.c.day : NaN;
  }

  /**
   * Get the hour of the day (0-23).
   * @example DateTime.local(2017, 5, 25, 9).hour //=> 9
   * @type {number}
   */
  get hour() {
    return this.isValid ? this.c.hour : NaN;
  }

  /**
   * Get the minute of the hour (0-59).
   * @example DateTime.local(2017, 5, 25, 9, 30).minute //=> 30
   * @type {number}
   */
  get minute() {
    return this.isValid ? this.c.minute : NaN;
  }

  /**
   * Get the second of the minute (0-59).
   * @example DateTime.local(2017, 5, 25, 9, 30, 52).second //=> 52
   * @type {number}
   */
  get second() {
    return this.isValid ? this.c.second : NaN;
  }

  /**
   * Get the millisecond of the second (0-999).
   * @example DateTime.local(2017, 5, 25, 9, 30, 52, 654).millisecond //=> 654
   * @type {number}
   */
  get millisecond() {
    return this.isValid ? this.c.millisecond : NaN;
  }

  /**
   * Get the week year
   * @see https://en.wikipedia.org/wiki/ISO_week_date
   * @example DateTime.local(2014, 12, 31).weekYear //=> 2015
   * @type {number}
   */
  get weekYear() {
    return this.isValid ? possiblyCachedWeekData(this).weekYear : NaN;
  }

  /**
   * Get the week number of the week year (1-52ish).
   * @see https://en.wikipedia.org/wiki/ISO_week_date
   * @example DateTime.local(2017, 5, 25).weekNumber //=> 21
   * @type {number}
   */
  get weekNumber() {
    return this.isValid ? possiblyCachedWeekData(this).weekNumber : NaN;
  }

  /**
   * Get the day of the week.
   * 1 is Monday and 7 is Sunday
   * @see https://en.wikipedia.org/wiki/ISO_week_date
   * @example DateTime.local(2014, 11, 31).weekday //=> 4
   * @type {number}
   */
  get weekday() {
    return this.isValid ? possiblyCachedWeekData(this).weekday : NaN;
  }

  /**
   * Returns true if this date is on a weekend according to the locale, false otherwise
   * @returns {boolean}
   */
  get isWeekend() {
    return this.isValid && this.loc.getWeekendDays().includes(this.weekday);
  }

  /**
   * Get the day of the week according to the locale.
   * 1 is the first day of the week and 7 is the last day of the week.
   * If the locale assigns Sunday as the first day of the week, then a date which is a Sunday will return 1,
   * @returns {number}
   */
  get localWeekday() {
    return this.isValid ? possiblyCachedLocalWeekData(this).weekday : NaN;
  }

  /**
   * Get the week number of the week year according to the locale. Different locales assign week numbers differently,
   * because the week can start on different days of the week (see localWeekday) and because a different number of days
   * is required for a week to count as the first week of a year.
   * @returns {number}
   */
  get localWeekNumber() {
    return this.isValid ? possiblyCachedLocalWeekData(this).weekNumber : NaN;
  }

  /**
   * Get the week year according to the locale. Different locales assign week numbers (and therefor week years)
   * differently, see localWeekNumber.
   * @returns {number}
   */
  get localWeekYear() {
    return this.isValid ? possiblyCachedLocalWeekData(this).weekYear : NaN;
  }

  /**
   * Get the ordinal (meaning the day of the year)
   * @example DateTime.local(2017, 5, 25).ordinal //=> 145
   * @type {number|DateTime}
   */
  get ordinal() {
    return this.isValid ? gregorianToOrdinal(this.c).ordinal : NaN;
  }

  /**
   * Get the human readable short month name, such as 'Oct'.
   * Defaults to the system's locale if no locale has been specified
   * @example DateTime.local(2017, 10, 30).monthShort //=> Oct
   * @type {string}
   */
  get monthShort() {
    if (!this.isValid) {
      return null;
    }
    if (
      this.loc.outputCalendar &&
      this.loc.explicitOutputCalendar !== false &&
      this.loc.outputCalendar !== "gregory"
    ) {
      const target = resolveIntlDateTime(this);
      return this.loc.usesWholeMonthFormat("short")
        ? this.loc.dtFormatter(target, { month: "short" }).format()
        : this.loc.extract(target, { month: "short" }, "month");
    }
    return Info.months("short", { locObj: this.loc })[this.month - 1];
  }

  /**
   * Get the human readable long month name, such as 'October'.
   * Defaults to the system's locale if no locale has been specified
   * @example DateTime.local(2017, 10, 30).monthLong //=> October
   * @type {string}
   */
  get monthLong() {
    if (!this.isValid) {
      return null;
    }
    if (
      this.loc.outputCalendar &&
      this.loc.explicitOutputCalendar !== false &&
      this.loc.outputCalendar !== "gregory"
    ) {
      const target = resolveIntlDateTime(this);
      return this.loc.usesWholeMonthFormat("long")
        ? this.loc.dtFormatter(target, { month: "long" }).format()
        : this.loc.extract(target, { month: "long" }, "month");
    }
    return Info.months("long", { locObj: this.loc })[this.month - 1];
  }

  /**
   * Get the human readable short weekday, such as 'Mon'.
   * Defaults to the system's locale if no locale has been specified
   * @example DateTime.local(2017, 10, 30).weekdayShort //=> Mon
   * @type {string}
   */
  get weekdayShort() {
    return this.isValid ? Info.weekdays("short", { locObj: this.loc })[this.weekday - 1] : null;
  }

  /**
   * Get the human readable long weekday, such as 'Monday'.
   * Defaults to the system's locale if no locale has been specified
   * @example DateTime.local(2017, 10, 30).weekdayLong //=> Monday
   * @type {string}
   */
  get weekdayLong() {
    return this.isValid ? Info.weekdays("long", { locObj: this.loc })[this.weekday - 1] : null;
  }

  /**
   * Get the UTC offset of this DateTime in minutes
   * @example DateTime.now().offset //=> -240
   * @example DateTime.utc().offset //=> 0
   * @type {number}
   */
  get offset() {
    return this.isValid ? +this.o : NaN;
  }

  /**
   * Get the short human name for the zone's current offset, for example "EST" or "EDT".
   * Defaults to the system's locale if no locale has been specified
   * @type {string}
   */
  get offsetNameShort() {
    if (this.isValid) {
      const zone = isDefaultSystemOffsetName(this.zone)
        ? resolveIntlDateTime(this).zone
        : this.zone;
      return zone.offsetName(this.ts, {
        format: "short",
        locale: this.loc.offsetNameLocale(),
      });
    } else {
      return null;
    }
  }

  /**
   * Get the long human name for the zone's current offset, for example "Eastern Standard Time" or "Eastern Daylight Time".
   * Defaults to the system's locale if no locale has been specified
   * @type {string}
   */
  get offsetNameLong() {
    if (this.isValid) {
      const zone = isDefaultSystemOffsetName(this.zone)
        ? resolveIntlDateTime(this).zone
        : this.zone;
      return zone.offsetName(this.ts, {
        format: "long",
        locale: this.loc.offsetNameLocale(),
      });
    } else {
      return null;
    }
  }

  /**
   * Get whether this zone's offset ever changes, as in a DST.
   * @type {boolean}
   */
  get isOffsetFixed() {
    return this.isValid ? this.zone.isUniversal : null;
  }

  /**
   * Get whether the DateTime is in a DST.
   * @type {boolean}
   */
  get isInDST() {
    if (!this.isValid || this.isOffsetFixed) {
      return false;
    } else {
      const o = this.zone.type === "system" ? this.zone.offset(this.ts) : this.o;
      return Number.isFinite(o) ? computeIsInDST(this.zone, this.ts, o) : false;
    }
  }

  /**
   * Get those DateTimes which have the same local time as this DateTime, but a different offset from UTC
   * in this DateTime's zone. During DST changes local time can be ambiguous, for example
   * `2023-10-29T02:30:00` in `Europe/Berlin` can have offset `+01:00` or `+02:00`.
   * This method will return both possible DateTimes if this DateTime's local time is ambiguous.
   * @returns {DateTime[]}
   */
  getPossibleOffsets() {
    if (!this.isValid || this.isOffsetFixed) {
      return [this];
    }
    let inst = this;
    if (inst.zone.type === "system") {
      inst = setZoneNoThrow(inst, inst.zone);
      if (!inst.isValid) {
        return [this];
      }
    }
    const dayMs = 86400000;
    const minuteMs = 60000;
    const localTS = objToLocalTS(inst.c);
    const oEarlier = inst.zone.offset(localTS - dayMs);
    const oLater = inst.zone.offset(localTS + dayMs);

    const o1 = inst.zone.offset(localTS - oEarlier * minuteMs);
    const o2 = inst.zone.offset(localTS - oLater * minuteMs);
    if (o1 === o2) {
      return [inst];
    }
    const ts1 = localTS - o1 * minuteMs;
    const ts2 = localTS - o2 * minuteMs;
    const c1 = tsToObj(ts1, o1);
    const c2 = tsToObj(ts2, o2);
    if (
      c1.hour === c2.hour &&
      c1.minute === c2.minute &&
      c1.second === c2.second &&
      c1.millisecond === c2.millisecond
    ) {
      return [clone(inst, { ts: ts1 }), clone(inst, { ts: ts2 })];
    }
    return [inst];
  }

  /**
   * Returns true if this DateTime is in a leap year, false otherwise
   * @example DateTime.local(2016).isInLeapYear //=> true
   * @example DateTime.local(2013).isInLeapYear //=> false
   * @type {boolean}
   */
  get isInLeapYear() {
    return isLeapYear(this.year);
  }

  /**
   * Returns the number of days in this DateTime's month
   * @example DateTime.local(2016, 2).daysInMonth //=> 29
   * @example DateTime.local(2016, 3).daysInMonth //=> 31
   * @type {number}
   */
  get daysInMonth() {
    return daysInMonth(this.year, this.month);
  }

  /**
   * Returns the number of days in this DateTime's year
   * @example DateTime.local(2016).daysInYear //=> 366
   * @example DateTime.local(2013).daysInYear //=> 365
   * @type {number}
   */
  get daysInYear() {
    return this.isValid ? daysInYear(this.year) : NaN;
  }

  /**
   * Returns the number of weeks in this DateTime's year
   * @see https://en.wikipedia.org/wiki/ISO_week_date
   * @example DateTime.local(2004).weeksInWeekYear //=> 53
   * @example DateTime.local(2013).weeksInWeekYear //=> 52
   * @type {number}
   */
  get weeksInWeekYear() {
    return this.isValid ? weeksInWeekYear(this.weekYear) : NaN;
  }

  /**
   * Returns the number of weeks in this DateTime's local week year
   * @example DateTime.local(2020, 6, {locale: 'en-US'}).weeksInLocalWeekYear //=> 52
   * @example DateTime.local(2020, 6, {locale: 'de-DE'}).weeksInLocalWeekYear //=> 53
   * @type {number}
   */
  get weeksInLocalWeekYear() {
    return this.isValid
      ? weeksInWeekYear(
          this.localWeekYear,
          this.loc.getMinDaysInFirstWeek(),
          this.loc.getStartOfWeek()
        )
      : NaN;
  }

  /**
   * Returns the resolved Intl options for this DateTime.
   * This is useful in understanding the behavior of formatting methods
   * @param {Object} opts - the same options as toLocaleString
   * @return {Object}
   */
  resolvedLocaleOptions(opts = {}) {
    if (!this.isValid) return {};
    const { locale, numberingSystem, calendar } = Formatter.create(
      this.loc.clone(opts),
      opts
    ).resolvedOptions(this);
    return { locale, numberingSystem, outputCalendar: calendar };
  }

  // TRANSFORM

  /**
   * "Set" the DateTime's zone to UTC. Returns a newly-constructed DateTime.
   *
   * Equivalent to {@link DateTime#setZone}('utc')
   * @param {number} [offset=0] - optionally, an offset from UTC in minutes
   * @param {Object} [opts={}] - options to pass to `setZone()`
   * @return {DateTime}
   */
  toUTC(offset = 0, opts = {}) {
    return this.setZone(FixedOffsetZone.instance(offset), opts);
  }

  /**
   * "Set" the DateTime's zone to the host's local zone. Returns a newly-constructed DateTime.
   *
   * Equivalent to `setZone('local')`
   * @return {DateTime}
   */
  toLocal() {
    return this.setZone(Settings.defaultZone);
  }

  /**
   * "Set" the DateTime's zone to specified zone. Returns a newly-constructed DateTime.
   *
   * By default, the setter keeps the underlying time the same (as in, the same timestamp), but the new instance will report different local times and consider DSTs when making computations, as with {@link DateTime#plus}. You may wish to use {@link DateTime#toLocal} and {@link DateTime#toUTC} which provide simple convenience wrappers for commonly used zones.
   * @param {string|Zone} [zone='local'] - a zone identifier. As a string, that can be any IANA zone supported by the host environment, or a fixed-offset name of the form 'UTC+3', or the strings 'local' or 'utc'. You may also supply an instance of a {@link DateTime#Zone} class.
   * @param {Object} opts - options
   * @param {boolean} [opts.keepLocalTime=false] - If true, adjust the underlying time so that the local time stays the same, but in the target zone. You should rarely need this.
   * @return {DateTime}
   */
  setZone(zone, opts) {
    if (!this.isValid) return this;
    return returnOrInvalid(setZoneNoThrow(this, zone, opts));
  }

  /**
   * "Set" the locale, numberingSystem, outputCalendar, or weekSettings. Returns a newly-constructed DateTime.
   * @param {Object} properties - the properties to set
   * @param {string} [properties.locale] - the locale to set
   * @param {string} [properties.numberingSystem] - the numbering system to set
   * @param {string} [properties.outputCalendar] - the output calendar to set
   * @param {Object} [properties.weekSettings] - the week settings to set
   * @param {number} [properties.weekSettings.firstDay] - the first day of the week (1-7, Monday-Sunday)
   * @param {number} [properties.weekSettings.minimalDays] - the minimum number of days in the first week
   * @param {number[]} [properties.weekSettings.weekend] - the weekend days
   * @example DateTime.local(2017, 5, 25).reconfigure({ locale: 'en-GB' })
   * @example DateTime.local(2017, 5, 25).reconfigure({ weekSettings: { firstDay: 1 } })
   * @return {DateTime}
   */
  reconfigure({ locale, numberingSystem, outputCalendar, weekSettings } = {}) {
    const loc = this.loc.clone({ locale, numberingSystem, outputCalendar, weekSettings });
    return clone(this, { loc });
  }

  /**
   * "Set" the locale. Returns a newly-constructed DateTime.
   * Just a convenient alias for reconfigure({ locale })
   * @example DateTime.local(2017, 5, 25).setLocale('en-GB')
   * @return {DateTime}
   */
  setLocale(locale) {
    return this.reconfigure({ locale });
  }

  /**
   * "Set" the values of specified units. Returns a newly-constructed DateTime.
   * You can only set units with this method; for "setting" metadata, see {@link DateTime#reconfigure} and {@link DateTime#setZone}.
   *
   * This method also supports setting locale-based week units, i.e. `localWeekday`, `localWeekNumber` and `localWeekYear`.
   * They cannot be mixed with ISO-week units like `weekday`.
   * @param {Object} values - a mapping of units to numbers
   * @example dt.set({ year: 2017 })
   * @example dt.set({ hour: 8, minute: 30 })
   * @example dt.set({ weekday: 5 })
   * @example dt.set({ year: 2005, ordinal: 234 })
   * @return {DateTime}
   */
  set(values) {
    if (!this.isValid) return this;
    return returnOrInvalid(setNoThrow(this, values));
  }

  /**
   * Add a period of time to this DateTime and return the resulting DateTime
   *
   * Adding hours, minutes, seconds, or milliseconds increases the timestamp by the right number of milliseconds. Adding days, months, or years shifts the calendar, accounting for DSTs and leap years along the way. Thus, `dt.plus({ hours: 24 })` may result in a different time than `dt.plus({ days: 1 })` if there's a DST shift in between.
   * @param {Duration|Object|number} duration - The amount to add. Either a Luxon Duration, a number of milliseconds, the object argument to Duration.fromObject()
   * @example DateTime.now().plus(123) //~> in 123 milliseconds
   * @example DateTime.now().plus({ minutes: 15 }) //~> in 15 minutes
   * @example DateTime.now().plus({ days: 1 }) //~> this time tomorrow
   * @example DateTime.now().plus({ days: -1 }) //~> this time yesterday
   * @example DateTime.now().plus({ hours: 3, minutes: 13 }) //~> in 3 hr, 13 min
   * @example DateTime.now().plus(Duration.fromObject({ hours: 3, minutes: 13 })) //~> in 3 hr, 13 min
   * @return {DateTime}
   */
  plus(duration) {
    if (!this.isValid) return this;
    return returnOrInvalid(plusNoThrow(this, duration));
  }

  /**
   * Subtract a period of time to this DateTime and return the resulting DateTime
   * See {@link DateTime#plus}
   * @param {Duration|Object|number} duration - The amount to subtract. Either a Luxon Duration, a number of milliseconds, the object argument to Duration.fromObject()
   @return {DateTime}
   */
  minus(duration) {
    if (!this.isValid) return this;
    const dur = Duration.fromDurationLike(duration).negate();
    return returnOrInvalid(plusNoThrow(this, dur));
  }

  /**
   * "Set" this DateTime to the beginning of a unit of time.
   * @param {string} unit - The unit to go to the beginning of. Can be 'year', 'quarter', 'month', 'week', 'day', 'hour', 'minute', 'second', or 'millisecond'.
   * @param {Object} opts - options
   * @param {boolean} [opts.useLocaleWeeks=false] - If true, use weeks based on the locale, i.e. use the locale-dependent start of the week
   * @example DateTime.local(2014, 3, 3).startOf('month').toISODate(); //=> '2014-03-01'
   * @example DateTime.local(2014, 3, 3).startOf('year').toISODate(); //=> '2014-01-01'
   * @example DateTime.local(2014, 3, 3).startOf('week').toISODate(); //=> '2014-03-03', weeks always start on Mondays
   * @example DateTime.local(2014, 3, 3, 5, 30).startOf('day').toISOTime(); //=> '00:00.000-05:00'
   * @example DateTime.local(2014, 3, 3, 5, 30).startOf('hour').toISOTime(); //=> '05:00:00.000-05:00'
   * @return {DateTime}
   */
  startOf(unit, opts) {
    if (!this.isValid) return this;
    return returnOrInvalid(startOfNoThrow(this, unit, opts));
  }

  /**
   * "Set" this DateTime to the end (meaning the last millisecond) of a unit of time
   * @param {string} unit - The unit to go to the end of. Can be 'year', 'quarter', 'month', 'week', 'day', 'hour', 'minute', 'second', or 'millisecond'.
   * @param {Object} opts - options
   * @param {boolean} [opts.useLocaleWeeks=false] - If true, use weeks based on the locale, i.e. use the locale-dependent start of the week
   * @example DateTime.local(2014, 3, 3).endOf('month').toISO(); //=> '2014-03-31T23:59:59.999-05:00'
   * @example DateTime.local(2014, 3, 3).endOf('year').toISO(); //=> '2014-12-31T23:59:59.999-05:00'
   * @example DateTime.local(2014, 3, 3).endOf('week').toISO(); // => '2014-03-09T23:59:59.999-05:00', weeks start on Mondays
   * @example DateTime.local(2014, 3, 3, 5, 30).endOf('day').toISO(); //=> '2014-03-03T23:59:59.999-05:00'
   * @example DateTime.local(2014, 3, 3, 5, 30).endOf('hour').toISO(); //=> '2014-03-03T05:59:59.999-05:00'
   * @return {DateTime}
   */
  endOf(unit, { useLocaleWeeks = false } = {}) {
    if (!this.isValid) return this;

    const normalizedUnit = Duration.normalizeUnit(unit);
    let inst = this;
    if (inst.zone.type === "system") {
      inst = setZoneNoThrow(inst, inst.zone);
      if (!inst.isValid) return returnOrInvalid(inst);
    }
    if (normalizedUnit === "milliseconds") {
      return Number.isInteger(inst.ts)
        ? inst
        : cloneOrInvalid(inst, {
            ts: normalizeSubdayTs(inst.ts, inst.o),
            o: inst.o,
            wasHole: false,
          });
    }

    if (
      normalizedUnit === "hours" ||
      normalizedUnit === "minutes" ||
      normalizedUnit === "seconds"
    ) {
      const [ts, o] = findSubdayEnd(inst.ts, inst.o, inst.c, inst.zone, normalizedUnit);
      return cloneOrInvalid(inst, { ts, o, wasHole: false });
    }

    const nextLocalTS = calendarUnitStartLocalTS(inst, normalizedUnit, useLocaleWeeks, true);
    if (inst.zone.isUniversal) {
      return cloneOrInvalid(inst, {
        ts: nextLocalTS - inst.o * 60000 - 1,
        o: inst.o,
        wasHole: false,
      });
    }

    let oBefore = inst.zone.offset(nextLocalTS - DAY_MS);
    if (Number.isNaN(oBefore)) {
      oBefore = inst.o;
    }
    const [nextTsEarly, oEarly] = resolveCalendarBoundary(nextLocalTS, oBefore, inst.zone);
    if (Number.isNaN(nextTsEarly)) {
      return DateTime.invalid("invalid input");
    }

    let oAfter = inst.zone.offset(nextLocalTS + DAY_MS);
    if (Number.isNaN(oAfter)) {
      oAfter = oEarly;
    }

    if (oBefore > oAfter) {
      const [nextTsLate] = fixOffset(nextLocalTS, oAfter, inst.zone);
      if (!Number.isNaN(nextTsLate) && nextTsLate !== nextTsEarly) {
        const candTs = nextTsLate - 1;
        const candO = inst.zone.offset(candTs);
        if (!Number.isNaN(candO)) {
          const candObj = tsToObj(candTs, candO);
          if (inSameCalendarUnit(candObj, inst.c, normalizedUnit, nextLocalTS)) {
            return cloneOrInvalid(inst, { ts: candTs, o: candO, wasHole: false });
          }
        }
      }
    }

    const endTs = nextTsEarly - 1;
    return cloneOrInvalid(inst, { ts: endTs, wasHole: false });
  }

  // OUTPUT

  /**
   * Returns a string representation of this DateTime formatted according to the specified format string.
   * **You may not want this.** See {@link DateTime#toLocaleString} for a more flexible formatting tool. For a table of tokens and their interpretations, see [here](https://moment.github.io/luxon/#/formatting?id=table-of-tokens).
   * Defaults to en-US if no locale has been specified, regardless of the system's locale.
   * @param {string} fmt - the format string
   * @param {Object} opts - opts to override the configuration options on this DateTime
   * @example DateTime.now().toFormat('yyyy LLL dd') //=> '2017 Apr 22'
   * @example DateTime.now().setLocale('fr').toFormat('yyyy LLL dd') //=> '2017 avr. 22'
   * @example DateTime.now().toFormat('yyyy LLL dd', { locale: "fr" }) //=> '2017 avr. 22'
   * @example DateTime.now().toFormat("HH 'hours and' mm 'minutes'") //=> '20 hours and 55 minutes'
   * @return {string}
   */
  toFormat(fmt, opts = {}) {
    return this.isValid
      ? Formatter.create(this.loc.redefaultToEN(opts)).formatDateTimeFromString(this, fmt)
      : INVALID;
  }

  /**
   * Returns a localized string representing this date. Accepts the same options as the Intl.DateTimeFormat constructor and any presets defined by Luxon, such as `DateTime.DATE_FULL` or `DateTime.TIME_SIMPLE`.
   * The exact behavior of this method is browser-specific, but in general it will return an appropriate representation
   * of the DateTime in the assigned locale.
   * Defaults to the system's locale if no locale has been specified
   * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DateTimeFormat
   * @param formatOpts {Object} - Intl.DateTimeFormat constructor options and configuration options
   * @param {Object} opts - opts to override the configuration options on this DateTime
   * @example DateTime.now().toLocaleString(); //=> 4/20/2017
   * @example DateTime.now().setLocale('en-gb').toLocaleString(); //=> '20/04/2017'
   * @example DateTime.now().toLocaleString(DateTime.DATE_FULL); //=> 'April 20, 2017'
   * @example DateTime.now().toLocaleString(DateTime.DATE_FULL, { locale: 'fr' }); //=> '28 août 2022'
   * @example DateTime.now().toLocaleString(DateTime.TIME_SIMPLE); //=> '11:32 AM'
   * @example DateTime.now().toLocaleString(DateTime.DATETIME_SHORT); //=> '4/20/2017, 11:32 AM'
   * @example DateTime.now().toLocaleString({ weekday: 'long', month: 'long', day: '2-digit' }); //=> 'Thursday, April 20'
   * @example DateTime.now().toLocaleString({ weekday: 'short', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }); //=> 'Thu, Apr 20, 11:27 AM'
   * @example DateTime.now().toLocaleString({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); //=> '11:32'
   * @return {string}
   */
  toLocaleString(formatOpts = Formats.DATE_SHORT, opts = {}) {
    return this.isValid
      ? Formatter.create(this.loc.clone(opts), formatOpts).formatDateTime(this)
      : INVALID;
  }

  /**
   * Returns an array of format "parts", meaning individual tokens along with metadata. This is allows callers to post-process individual sections of the formatted output.
   * Defaults to the system's locale if no locale has been specified
   * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DateTimeFormat/formatToParts
   * @param opts {Object} - Intl.DateTimeFormat constructor options, same as `toLocaleString`.
   * @example DateTime.now().toLocaleParts(); //=> [
   *                                   //=>   { type: 'day', value: '25' },
   *                                   //=>   { type: 'literal', value: '/' },
   *                                   //=>   { type: 'month', value: '05' },
   *                                   //=>   { type: 'literal', value: '/' },
   *                                   //=>   { type: 'year', value: '1982' }
   *                                   //=> ]
   */
  toLocaleParts(opts = {}) {
    if (!this.isValid) {
      return [];
    }
    const loc =
      opts && (opts.locale != null || opts.outputCalendar != null || opts.weekSettings != null)
        ? this.loc.clone({
            locale: opts.locale,
            outputCalendar: opts.outputCalendar,
            weekSettings: opts.weekSettings,
          })
        : this.loc;
    return Formatter.create(loc, opts).formatDateTimeParts(this);
  }

  /**
   * Returns an ISO 8601-compliant string representation of this DateTime
   * @param {Object} opts - options
   * @param {boolean} [opts.suppressMilliseconds=false] - exclude milliseconds from the format if they're 0
   * @param {boolean} [opts.suppressSeconds=false] - exclude seconds from the format if they're 0
   * @param {boolean} [opts.includeOffset=true] - include the offset, such as 'Z' or '-04:00'
   * @param {boolean} [opts.extendedZone=false] - add the time zone format extension
   * @param {string} [opts.format='extended'] - choose between the basic and extended format
   * @param {string} [opts.precision='milliseconds'] - truncate output to desired presicion: 'years', 'months', 'days', 'hours', 'minutes', 'seconds' or 'milliseconds'. When precision and suppressSeconds or suppressMilliseconds are used together, precision sets the maximum unit shown in the output, however seconds or milliseconds will still be suppressed if they are 0.
   * @example DateTime.utc(1983, 5, 25).toISO() //=> '1982-05-25T00:00:00.000Z'
   * @example DateTime.now().toISO() //=> '2017-04-22T20:47:05.335-04:00'
   * @example DateTime.now().toISO({ includeOffset: false }) //=> '2017-04-22T20:47:05.335'
   * @example DateTime.now().toISO({ format: 'basic' }) //=> '20170422T204705.335-0400'
   * @example DateTime.now().toISO({ precision: 'day' }) //=> '2017-04-22Z'
   * @example DateTime.now().toISO({ precision: 'minute' }) //=> '2017-04-22T20:47Z'
   * @return {string|null}
   */
  toISO({
    format = "extended",
    suppressSeconds = false,
    suppressMilliseconds = false,
    includeOffset = true,
    extendedZone = false,
    precision = "milliseconds",
  } = {}) {
    if (!this.isValid) {
      return null;
    }

    precision = normalizeISOPrecision(precision);
    const ext = format === "extended";

    let c = toISODate(this, ext, precision);
    if (orderedUnits.indexOf(precision) >= 3) c += "T";
    c += toISOTime(
      this,
      ext,
      suppressSeconds,
      suppressMilliseconds,
      includeOffset,
      extendedZone,
      precision
    );
    return c;
  }

  /**
   * Returns an ISO 8601-compliant string representation of this DateTime's date component
   * @param {Object} opts - options
   * @param {string} [opts.format='extended'] - choose between the basic and extended format
   * @param {string} [opts.precision='day'] - truncate output to desired precision: 'years', 'months', or 'days'.
   * @example DateTime.utc(1982, 5, 25).toISODate() //=> '1982-05-25'
   * @example DateTime.utc(1982, 5, 25).toISODate({ format: 'basic' }) //=> '19820525'
   * @example DateTime.utc(1982, 5, 25).toISODate({ precision: 'month' }) //=> '1982-05'
   * @return {string|null}
   */
  toISODate({ format = "extended", precision = "day" } = {}) {
    if (!this.isValid) {
      return null;
    }
    return toISODate(this, format === "extended", normalizeISOPrecision(precision));
  }

  /**
   * Returns an ISO 8601-compliant string representation of this DateTime's week date
   * @example DateTime.utc(1982, 5, 25).toISOWeekDate() //=> '1982-W21-2'
   * @return {string}
   */
  toISOWeekDate() {
    if (!this.isValid) {
      return null;
    }
    const { weekYear, weekNumber, weekday } = possiblyCachedWeekData(this);
    const longFormat = weekYear > 9999 || weekYear < 0;
    let c = "";
    if (longFormat && weekYear >= 0) c += "+";
    c += padStart(weekYear, longFormat ? 6 : 4);
    c += `-W${padStart(weekNumber)}-${weekday}`;
    return c;
  }

  /**
   * Returns an ISO 8601-compliant string representation of this DateTime's time component
   * @param {Object} opts - options
   * @param {boolean} [opts.suppressMilliseconds=false] - exclude milliseconds from the format if they're 0
   * @param {boolean} [opts.suppressSeconds=false] - exclude seconds from the format if they're 0
   * @param {boolean} [opts.includeOffset=true] - include the offset, such as 'Z' or '-04:00'
   * @param {boolean} [opts.extendedZone=true] - add the time zone format extension
   * @param {boolean} [opts.includePrefix=false] - include the `T` prefix
   * @param {string} [opts.format='extended'] - choose between the basic and extended format
   * @param {string} [opts.precision='milliseconds'] - truncate output to desired presicion: 'hours', 'minutes', 'seconds' or 'milliseconds'. When precision and suppressSeconds or suppressMilliseconds are used together, precision sets the maximum unit shown in the output, however seconds or milliseconds will still be suppressed if they are 0.
   * @example DateTime.utc().set({ hour: 7, minute: 34 }).toISOTime() //=> '07:34:19.361Z'
   * @example DateTime.utc().set({ hour: 7, minute: 34, seconds: 0, milliseconds: 0 }).toISOTime({ suppressSeconds: true }) //=> '07:34Z'
   * @example DateTime.utc().set({ hour: 7, minute: 34 }).toISOTime({ format: 'basic' }) //=> '073419.361Z'
   * @example DateTime.utc().set({ hour: 7, minute: 34 }).toISOTime({ includePrefix: true }) //=> 'T07:34:19.361Z'
   * @example DateTime.utc().set({ hour: 7, minute: 34, second: 56 }).toISOTime({ precision: 'minute' }) //=> '07:34Z'
   * @return {string}
   */
  toISOTime({
    suppressMilliseconds = false,
    suppressSeconds = false,
    includeOffset = true,
    includePrefix = false,
    extendedZone = false,
    format = "extended",
    precision = "milliseconds",
  } = {}) {
    if (!this.isValid) {
      return null;
    }

    precision = normalizeISOPrecision(precision);
    let c = includePrefix && orderedUnits.indexOf(precision) >= 3 ? "T" : "";
    return (
      c +
      toISOTime(
        this,
        format === "extended",
        suppressSeconds,
        suppressMilliseconds,
        includeOffset,
        extendedZone,
        precision
      )
    );
  }

  /**
   * Returns an RFC 2822-compatible string representation of this DateTime
   * @example DateTime.utc(2014, 7, 13).toRFC2822() //=> 'Sun, 13 Jul 2014 00:00:00 +0000'
   * @example DateTime.local(2014, 7, 13).toRFC2822() //=> 'Sun, 13 Jul 2014 00:00:00 -0400'
   * @return {string}
   */
  toRFC2822() {
    return toTechFormat(this, "EEE, dd LLL yyyy HH:mm:ss ZZZ", false);
  }

  /**
   * Returns a string representation of this DateTime appropriate for use in HTTP headers. The output is always expressed in GMT.
   * Specifically, the string conforms to RFC 1123.
   * @see https://www.w3.org/Protocols/rfc2616/rfc2616-sec3.html#sec3.3.1
   * @example DateTime.utc(2014, 7, 13).toHTTP() //=> 'Sun, 13 Jul 2014 00:00:00 GMT'
   * @example DateTime.utc(2014, 7, 13, 19).toHTTP() //=> 'Sun, 13 Jul 2014 19:00:00 GMT'
   * @return {string}
   */
  toHTTP() {
    return toTechFormat(this.toUTC(), "EEE, dd LLL yyyy HH:mm:ss 'GMT'");
  }

  /**
   * Returns a string representation of this DateTime appropriate for use in SQL Date
   * @example DateTime.utc(2014, 7, 13).toSQLDate() //=> '2014-07-13'
   * @return {string|null}
   */
  toSQLDate() {
    if (!this.isValid) {
      return null;
    }
    return toISODate(this, true);
  }

  /**
   * Returns a string representation of this DateTime appropriate for use in SQL Time
   * @param {Object} opts - options
   * @param {boolean} [opts.includeZone=false] - include the zone, such as 'America/New_York'. Overrides includeOffset.
   * @param {boolean} [opts.includeOffset=true] - include the offset, such as 'Z' or '-04:00'
   * @param {boolean} [opts.includeOffsetSpace=true] - include the space between the time and the offset, such as '05:15:16.345 -04:00'
   * @example DateTime.utc().toSQL() //=> '05:15:16.345'
   * @example DateTime.now().toSQL() //=> '05:15:16.345 -04:00'
   * @example DateTime.now().toSQL({ includeOffset: false }) //=> '05:15:16.345'
   * @example DateTime.now().toSQL({ includeZone: false }) //=> '05:15:16.345 America/New_York'
   * @return {string}
   */
  toSQLTime({ includeOffset = true, includeZone = false, includeOffsetSpace = true } = {}) {
    let fmt = "HH:mm:ss.SSS";

    if (includeZone || includeOffset) {
      if (includeOffsetSpace) {
        fmt += " ";
      }
      if (includeZone) {
        fmt += "z";
      } else if (includeOffset) {
        fmt += "ZZ";
      }
    }

    return toTechFormat(this, fmt, true);
  }

  /**
   * Returns a string representation of this DateTime appropriate for use in SQL DateTime
   * @param {Object} opts - options
   * @param {boolean} [opts.includeZone=false] - include the zone, such as 'America/New_York'. Overrides includeOffset.
   * @param {boolean} [opts.includeOffset=true] - include the offset, such as 'Z' or '-04:00'
   * @param {boolean} [opts.includeOffsetSpace=true] - include the space between the time and the offset, such as '05:15:16.345 -04:00'
   * @example DateTime.utc(2014, 7, 13).toSQL() //=> '2014-07-13 00:00:00.000 Z'
   * @example DateTime.local(2014, 7, 13).toSQL() //=> '2014-07-13 00:00:00.000 -04:00'
   * @example DateTime.local(2014, 7, 13).toSQL({ includeOffset: false }) //=> '2014-07-13 00:00:00.000'
   * @example DateTime.local(2014, 7, 13).toSQL({ includeZone: true }) //=> '2014-07-13 00:00:00.000 America/New_York'
   * @return {string}
   */
  toSQL(opts = {}) {
    if (!this.isValid) {
      return null;
    }

    return `${this.toSQLDate()} ${this.toSQLTime(opts)}`;
  }

  /**
   * Returns a string representation of this DateTime appropriate for debugging
   * @return {string}
   */
  toString() {
    return this.isValid ? this.toISO() : INVALID;
  }

  /**
   * Returns a string representation of this DateTime appropriate for the REPL.
   * @return {string}
   */
  [Symbol.for("nodejs.util.inspect.custom")]() {
    if (this.isValid) {
      return `DateTime { ts: ${this.toISO()}, zone: ${this.zone.name}, locale: ${this.locale} }`;
    } else {
      return `DateTime { Invalid, reason: ${this.invalidReason} }`;
    }
  }

  /**
   * Returns the epoch milliseconds of this DateTime. Alias of {@link DateTime#toMillis}
   * @return {number}
   */
  valueOf() {
    return this.toMillis();
  }

  /**
   * Returns the epoch milliseconds of this DateTime.
   * @return {number}
   */
  toMillis() {
    return this.isValid ? this.ts : NaN;
  }

  /**
   * Returns the epoch seconds (including milliseconds in the fractional part) of this DateTime.
   * @return {number}
   */
  toSeconds() {
    return this.isValid ? this.ts / 1000 : NaN;
  }

  /**
   * Returns the epoch seconds (as a whole number) of this DateTime.
   * @return {number}
   */
  toUnixInteger() {
    return this.isValid ? Math.floor(this.ts / 1000) : NaN;
  }

  /**
   * Returns an ISO 8601 representation of this DateTime appropriate for use in JSON.
   * @return {string}
   */
  toJSON() {
    return this.toISO();
  }

  /**
   * Returns a BSON serializable equivalent to this DateTime.
   * @return {Date}
   */
  toBSON() {
    return this.toJSDate();
  }

  /**
   * Returns a JavaScript object with this DateTime's year, month, day, and so on.
   * @param opts - options for generating the object
   * @param {boolean} [opts.includeConfig=false] - include configuration attributes in the output
   * @example DateTime.now().toObject() //=> { year: 2017, month: 4, day: 22, hour: 20, minute: 49, second: 42, millisecond: 268 }
   * @return {Object}
   */
  toObject(opts = {}) {
    if (!this.isValid) return {};

    const base = { ...this.c };

    if (opts.includeConfig) {
      base.outputCalendar = this.outputCalendar;
      base.numberingSystem = this.loc.numberingSystem;
      base.locale = this.loc.locale;
    }
    return base;
  }

  /**
   * Returns a JavaScript Date equivalent to this DateTime.
   * @return {Date}
   */
  toJSDate() {
    return new Date(this.isValid ? this.ts : NaN);
  }

  // COMPARE

  /**
   * Return the difference between two DateTimes as a Duration.
   * @param {DateTime} otherDateTime - the DateTime to compare this one to
   * @param {string|string[]} [unit=['milliseconds']] - the unit or array of units (such as 'hours' or 'days') to include in the duration.
   * @param {Object} opts - options that affect the creation of the Duration
   * @param {string} [opts.conversionAccuracy='casual'] - the conversion system to use
   * @example
   * var i1 = DateTime.fromISO('1982-05-25T09:45'),
   *     i2 = DateTime.fromISO('1983-10-14T10:30');
   * i2.diff(i1).toObject() //=> { milliseconds: 43807500000 }
   * i2.diff(i1, 'hours').toObject() //=> { hours: 12168.75 }
   * i2.diff(i1, ['months', 'days']).toObject() //=> { months: 16, days: 19.03125 }
   * i2.diff(i1, ['months', 'days', 'hours']).toObject() //=> { months: 16, days: 19, hours: 0.75 }
   * @return {Duration}
   */
  diff(otherDateTime, unit = "milliseconds", opts = {}) {
    if (!this.isValid || !DateTime.isDateTime(otherDateTime) || !otherDateTime.isValid) {
      return Duration.invalid("created by diffing an invalid DateTime");
    }

    const durOpts = { locale: this.locale, numberingSystem: this.numberingSystem, ...opts };

    const units = maybeArray(unit).map(Duration.normalizeUnit),
      otherIsLater = otherDateTime.valueOf() > this.valueOf(),
      earlier = otherIsLater ? this : otherDateTime,
      later = otherIsLater ? otherDateTime : this,
      diffed = diff(earlier, later, units, durOpts, diffHelpers);

    return otherIsLater ? diffed.negate() : diffed;
  }

  /**
   * Return the difference between this DateTime and right now.
   * See {@link DateTime#diff}
   * @param {string|string[]} [unit=['milliseconds']] - the unit or units units (such as 'hours' or 'days') to include in the duration
   * @param {Object} opts - options that affect the creation of the Duration
   * @param {string} [opts.conversionAccuracy='casual'] - the conversion system to use
   * @return {Duration}
   */
  diffNow(unit = "milliseconds", opts = {}) {
    return this.diff(DateTime.now(), unit, opts);
  }

  /**
   * Return an Interval spanning between this DateTime and another DateTime
   * @param {DateTime} otherDateTime - the other end point of the Interval
   * @return {Interval|DateTime}
   */
  until(otherDateTime) {
    return this.isValid ? Interval.fromDateTimes(this, otherDateTime) : this;
  }

  /**
   * Return whether this DateTime is in the same unit of time as another DateTime.
   * Higher-order units must also be identical for this function to return `true`.
   * Note that time zones are **ignored** in this comparison, which compares the **local** calendar time. Use {@link DateTime#setZone} to convert one of the dates if needed.
   * @param {DateTime} otherDateTime - the other DateTime
   * @param {string} unit - the unit of time to check sameness on
   * @param {Object} opts - options
   * @param {boolean} [opts.useLocaleWeeks=false] - If true, use weeks based on the locale, i.e. use the locale-dependent start of the week; only the locale of this DateTime is used
   * @example DateTime.now().hasSame(otherDT, 'day'); //~> true if otherDT is in the same current calendar day
   * @return {boolean}
   */
  hasSame(otherDateTime, unit, opts) {
    if (!this.isValid) return false;
    const normalizedUnit = Duration.normalizeUnit(unit);
    if (!DateTime.isDateTime(otherDateTime) || !otherDateTime.isValid) return false;
    const a = this.c;
    const b = otherDateTime.c;
    switch (normalizedUnit) {
      case "years":
        return a.year === b.year;
      case "quarters":
        return a.year === b.year && Math.ceil(a.month / 3) === Math.ceil(b.month / 3);
      case "months":
        return a.year === b.year && a.month === b.month;
      case "weeks": {
        const startOfWeek = opts && opts.useLocaleWeeks ? this.loc.getStartOfWeek() : 1;
        return localWeekStartDayNum(a, startOfWeek) === localWeekStartDayNum(b, startOfWeek);
      }
      case "days":
        return a.year === b.year && a.month === b.month && a.day === b.day;
      default: {
        let sameWall;
        switch (normalizedUnit) {
          case "hours":
            sameWall =
              a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour;
            break;
          case "minutes":
            sameWall =
              a.year === b.year &&
              a.month === b.month &&
              a.day === b.day &&
              a.hour === b.hour &&
              a.minute === b.minute;
            break;
          case "seconds":
            sameWall =
              a.year === b.year &&
              a.month === b.month &&
              a.day === b.day &&
              a.hour === b.hour &&
              a.minute === b.minute &&
              a.second === b.second;
            break;
          case "milliseconds":
            sameWall =
              a.year === b.year &&
              a.month === b.month &&
              a.day === b.day &&
              a.hour === b.hour &&
              a.minute === b.minute &&
              a.second === b.second &&
              a.millisecond === b.millisecond;
            break;
        }
        if (!sameWall) {
          return false;
        }
        // On a DST fall-back fold (including equivalent zones such as SystemZone vs IANAZone
        // and IANA/CLDR zone aliases), two instants sharing wall-clock fields but differing
        // in offset belong to distinct sub-day slots (e.g. 01:30-04 vs 01:30-05).
        if (this.o !== otherDateTime.o && sameEffectiveZone(this, otherDateTime)) {
          if (this.zone.equals(otherDateTime.zone)) {
            return false;
          }
          const refZone = isBuiltinIanaZone(this.zone) ? this.zone : otherDateTime.zone;
          if (safeZoneOffset(refZone, this.ts) !== safeZoneOffset(refZone, otherDateTime.ts)) {
            return false;
          }
        }
        return true;
      }
    }
  }

  /**
   * Equality check
   * Two DateTimes are equal if and only if they represent the same millisecond, have the same zone and location, and are both valid.
   * To compare just the millisecond values, use `+dt1 === +dt2`.
   * @param {DateTime} other - the other DateTime
   * @return {boolean}
   */
  equals(other) {
    return (
      this.isValid &&
      DateTime.isDateTime(other) &&
      other.isValid &&
      this.valueOf() === other.valueOf() &&
      this.zone.equals(other.zone) &&
      this.loc.equals(other.loc)
    );
  }

  /**
   * Returns a string representation of a this time relative to now, such as "in two days". Can only internationalize if your
   * platform supports Intl.RelativeTimeFormat. Rounds towards zero by default.
   * @param {Object} options - options that affect the output
   * @param {DateTime} [options.base=DateTime.now()] - the DateTime to use as the basis to which this time is compared. Defaults to now.
   * @param {string} [options.style="long"] - the style of units, must be "long", "short", or "narrow"
   * @param {string|string[]} options.unit - use a specific unit or array of units; if omitted, or an array, the method will pick the best unit. Use an array or one of "years", "quarters", "months", "weeks", "days", "hours", "minutes", or "seconds"
   * @param {boolean} [options.round=true] - whether to round the numbers in the output.
   * @param {string} [options.rounding="trunc"] - rounding method to use when rounding the numbers in the output. Can be "trunc" (toward zero), "expand" (away from zero), "round", "floor", or "ceil".
   * @param {number} [options.padding=0] - padding in milliseconds. This allows you to round up the result if it fits inside the threshold. Don't use in combination with {round: false} because the decimal output will include the padding.
   * @param {string} options.locale - override the locale of this DateTime
   * @param {string} options.numberingSystem - override the numberingSystem of this DateTime. The Intl system may choose not to honor this
   * @example DateTime.now().plus({ days: 1 }).toRelative() //=> "in 1 day"
   * @example DateTime.now().setLocale("es").plus({ days: 1 }).toRelative() //=> "dentro de 1 día"
   * @example DateTime.now().plus({ days: 1 }).toRelative({ locale: "fr" }) //=> "dans 23 heures"
   * @example DateTime.now().minus({ days: 2 }).toRelative() //=> "2 days ago"
   * @example DateTime.now().minus({ days: 2 }).toRelative({ unit: "hours" }) //=> "48 hours ago"
   * @example DateTime.now().minus({ hours: 36 }).toRelative({ round: false }) //=> "1.5 days ago"
   */
  toRelative(options = {}) {
    if (!this.isValid) return null;
    const base = options.base == null ? DateTime.fromObject({}, { zone: this.zone }) : options.base;
    if (!DateTime.isDateTime(base) || !base.isValid) return null;
    const rawPadding = Number.isFinite(options.padding) ? options.padding : 0;
    const padding = rawPadding !== 0 ? (this < base ? -rawPadding : rawPadding) : 0;
    let start = base;
    let end = this;
    if (padding !== 0) {
      const paddedEnd = plusNoThrow(this, padding);
      if (paddedEnd.isValid) {
        end = paddedEnd;
      } else {
        const shiftedBase = plusNoThrow(base, -padding);
        if (shiftedBase.isValid) {
          start = shiftedBase;
        }
      }
    }
    let units = ["years", "months", "days", "hours", "minutes", "seconds"];
    let unit = options.unit;
    if (Array.isArray(options.unit)) {
      units = options.unit;
      unit = undefined;
    }
    return diffRelative(start, end, {
      ...options,
      numeric: "always",
      units,
      unit,
    });
  }

  /**
   * Returns a string representation of this date relative to today, such as "yesterday" or "next month".
   * Only internationalizes on platforms that supports Intl.RelativeTimeFormat.
   * @param {Object} options - options that affect the output
   * @param {DateTime} [options.base=DateTime.now()] - the DateTime to use as the basis to which this time is compared. Defaults to now.
   * @param {string} options.locale - override the locale of this DateTime
   * @param {string} options.unit - use a specific unit; if omitted, the method will pick the unit. Use one of "years", "quarters", "months", "weeks", or "days"
   * @param {string} options.numberingSystem - override the numberingSystem of this DateTime. The Intl system may choose not to honor this
   * @param {boolean} [options.useLocaleWeeks=false] - If true, use weeks based on the locale when `unit` is `"weeks"`, i.e. use the locale-dependent start of the week
   * @example DateTime.now().plus({ days: 1 }).toRelativeCalendar() //=> "tomorrow"
   * @example DateTime.now().setLocale("es").plus({ days: 1 }).toRelativeCalendar() //=> "mañana"
   * @example DateTime.now().plus({ days: 1 }).toRelativeCalendar({ locale: "fr" }) //=> "demain"
   * @example DateTime.now().minus({ days: 2 }).toRelativeCalendar() //=> "2 days ago"
   */
  toRelativeCalendar(options = {}) {
    if (!this.isValid) return null;
    const base = options.base == null ? DateTime.fromObject({}, { zone: this.zone }) : options.base;
    if (!DateTime.isDateTime(base) || !base.isValid) return null;

    return diffRelative(base, this, {
      ...options,
      numeric: "auto",
      units: ["years", "months", "days"],
      calendary: true,
    });
  }

  /**
   * Return the min of several date times
   * @param {...DateTime} dateTimes - the DateTimes from which to choose the minimum
   * @return {DateTime} the min DateTime, or undefined if called with no argument
   */
  static min(...dateTimes) {
    if (!dateTimes.every(DateTime.isDateTime)) {
      throw new InvalidArgumentError("min requires all arguments be DateTimes");
    }
    return bestBy(dateTimes, (i) => i.valueOf(), Math.min);
  }

  /**
   * Return the max of several date times
   * @param {...DateTime} dateTimes - the DateTimes from which to choose the maximum
   * @return {DateTime} the max DateTime, or undefined if called with no argument
   */
  static max(...dateTimes) {
    if (!dateTimes.every(DateTime.isDateTime)) {
      throw new InvalidArgumentError("max requires all arguments be DateTimes");
    }
    return bestBy(dateTimes, (i) => i.valueOf(), Math.max);
  }

  // MISC

  /**
   * Explain how a string would be parsed by fromFormat()
   * @param {string} text - the string to parse
   * @param {string} fmt - the format the string is expected to be in (see description)
   * @param {Object} options - options taken by fromFormat()
   * @return {Object}
   */
  static fromFormatExplain(text, fmt, options = {}) {
    const { locale = null, numberingSystem = null } = options,
      localeToUse = Locale.fromOpts({
        locale,
        numberingSystem,
        defaultToEN: true,
      });
    return explainFromTokens(localeToUse, text, fmt);
  }

  /**
   * @deprecated use fromFormatExplain instead
   */
  static fromStringExplain(text, fmt, options = {}) {
    return DateTime.fromFormatExplain(text, fmt, options);
  }

  /**
   * Build a parser for `fmt` using the given locale. This parser can be passed
   * to {@link DateTime.fromFormatParser} to a parse a date in this format. This
   * can be used to optimize cases where many dates need to be parsed in a
   * specific format.
   *
   * @param {String} fmt - the format the string is expected to be in (see
   * description)
   * @param {Object} options - options used to set locale and numberingSystem
   * for parser
   * @returns {TokenParser} - opaque object to be used
   */
  static buildFormatParser(fmt, options = {}) {
    const { locale = null, numberingSystem = null } = options,
      localeToUse = Locale.fromOpts({
        locale,
        numberingSystem,
        defaultToEN: true,
      });
    return new TokenParser(localeToUse, fmt);
  }

  /**
   * Create a DateTime from an input string and format parser.
   *
   * The format parser must have been created with the same locale as this call.
   *
   * @param {String} text - the string to parse
   * @param {TokenParser} formatParser - parser from {@link DateTime.buildFormatParser}
   * @param {Object} opts - options taken by fromFormat()
   * @returns {DateTime}
   */
  static fromFormatParser(text, formatParser, opts = {}) {
    if (isUndefined(text) || isUndefined(formatParser)) {
      throw new InvalidArgumentError(
        "fromFormatParser requires an input string and a format parser"
      );
    }
    const { locale = null, numberingSystem = null } = opts,
      localeToUse = Locale.fromOpts({
        locale,
        numberingSystem,
        defaultToEN: true,
      });

    if (
      localeToUse.locale !== formatParser.locale.locale ||
      localeToUse.numberingSystem !== formatParser.locale.numberingSystem ||
      localeToUse.outputCalendar !== formatParser.locale.outputCalendar ||
      localeToUse.explicitNumberingSystem !== formatParser.locale.explicitNumberingSystem ||
      localeToUse.explicitOutputCalendar !== formatParser.locale.explicitOutputCalendar
    ) {
      throw new InvalidArgumentError(
        `fromFormatParser called with a locale of ${localeToUse}, ` +
          `but the format parser was created for ${formatParser.locale}`
      );
    }

    const { result, zone, specificOffset, invalidReason } = formatParser.explainFromTokens(text);

    if (invalidReason) {
      return DateTime.invalid(invalidReason);
    } else {
      return parseDataToDateTime(
        result,
        zone,
        opts,
        `format ${formatParser.format}`,
        text,
        specificOffset
      );
    }
  }

  // FORMAT PRESETS

  /**
   * {@link DateTime#toLocaleString} format like 10/14/1983
   * @type {Object}
   */
  static get DATE_SHORT() {
    return Formats.DATE_SHORT;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'Oct 14, 1983'
   * @type {Object}
   */
  static get DATE_MED() {
    return Formats.DATE_MED;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'Fri, Oct 14, 1983'
   * @type {Object}
   */
  static get DATE_MED_WITH_WEEKDAY() {
    return Formats.DATE_MED_WITH_WEEKDAY;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'October 14, 1983'
   * @type {Object}
   */
  static get DATE_FULL() {
    return Formats.DATE_FULL;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'Tuesday, October 14, 1983'
   * @type {Object}
   */
  static get DATE_HUGE() {
    return Formats.DATE_HUGE;
  }

  /**
   * {@link DateTime#toLocaleString} format like '09:30 AM'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get TIME_SIMPLE() {
    return Formats.TIME_SIMPLE;
  }

  /**
   * {@link DateTime#toLocaleString} format like '09:30:23 AM'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get TIME_WITH_SECONDS() {
    return Formats.TIME_WITH_SECONDS;
  }

  /**
   * {@link DateTime#toLocaleString} format like '09:30:23 AM EDT'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get TIME_WITH_SHORT_OFFSET() {
    return Formats.TIME_WITH_SHORT_OFFSET;
  }

  /**
   * {@link DateTime#toLocaleString} format like '09:30:23 AM Eastern Daylight Time'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get TIME_WITH_LONG_OFFSET() {
    return Formats.TIME_WITH_LONG_OFFSET;
  }

  /**
   * {@link DateTime#toLocaleString} format like '09:30', always 24-hour.
   * @type {Object}
   */
  static get TIME_24_SIMPLE() {
    return Formats.TIME_24_SIMPLE;
  }

  /**
   * {@link DateTime#toLocaleString} format like '09:30:23', always 24-hour.
   * @type {Object}
   */
  static get TIME_24_WITH_SECONDS() {
    return Formats.TIME_24_WITH_SECONDS;
  }

  /**
   * {@link DateTime#toLocaleString} format like '09:30:23 EDT', always 24-hour.
   * @type {Object}
   */
  static get TIME_24_WITH_SHORT_OFFSET() {
    return Formats.TIME_24_WITH_SHORT_OFFSET;
  }

  /**
   * {@link DateTime#toLocaleString} format like '09:30:23 Eastern Daylight Time', always 24-hour.
   * @type {Object}
   */
  static get TIME_24_WITH_LONG_OFFSET() {
    return Formats.TIME_24_WITH_LONG_OFFSET;
  }

  /**
   * {@link DateTime#toLocaleString} format like '10/14/1983, 9:30 AM'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get DATETIME_SHORT() {
    return Formats.DATETIME_SHORT;
  }

  /**
   * {@link DateTime#toLocaleString} format like '10/14/1983, 9:30:33 AM'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get DATETIME_SHORT_WITH_SECONDS() {
    return Formats.DATETIME_SHORT_WITH_SECONDS;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'Oct 14, 1983, 9:30 AM'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get DATETIME_MED() {
    return Formats.DATETIME_MED;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'Oct 14, 1983, 9:30:33 AM'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get DATETIME_MED_WITH_SECONDS() {
    return Formats.DATETIME_MED_WITH_SECONDS;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'Fri, 14 Oct 1983, 9:30 AM'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get DATETIME_MED_WITH_WEEKDAY() {
    return Formats.DATETIME_MED_WITH_WEEKDAY;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'October 14, 1983, 9:30 AM EDT'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get DATETIME_FULL() {
    return Formats.DATETIME_FULL;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'October 14, 1983, 9:30:33 AM EDT'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get DATETIME_FULL_WITH_SECONDS() {
    return Formats.DATETIME_FULL_WITH_SECONDS;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'Friday, October 14, 1983, 9:30 AM Eastern Daylight Time'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get DATETIME_HUGE() {
    return Formats.DATETIME_HUGE;
  }

  /**
   * {@link DateTime#toLocaleString} format like 'Friday, October 14, 1983, 9:30:33 AM Eastern Daylight Time'. Only 12-hour if the locale is.
   * @type {Object}
   */
  static get DATETIME_HUGE_WITH_SECONDS() {
    return Formats.DATETIME_HUGE_WITH_SECONDS;
  }
}

/**
 * @private
 */
export function friendlyDateTime(dateTimeish) {
  if (DateTime.isDateTime(dateTimeish)) {
    return dateTimeish;
  } else if (dateTimeish && dateTimeish.valueOf && isNumber(dateTimeish.valueOf())) {
    return DateTime.fromJSDate(dateTimeish);
  } else if (dateTimeish && typeof dateTimeish === "object") {
    return DateTime.fromObject(dateTimeish);
  } else {
    throw new InvalidArgumentError(
      `Unknown datetime argument: ${dateTimeish}, of type ${typeof dateTimeish}`
    );
  }
}
