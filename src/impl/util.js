/*
  This is just a junk drawer, containing anything used across multiple classes.
  Because Luxon is small(ish), this should stay small and we won't worry about splitting
  it up into, say, parsingUtil.js and basicUtil.js and so on. But they are divided up by feature area.
*/

import { InvalidArgumentError } from "../errors.js";
import Settings from "../settings.js";
import { dayOfWeek, isoWeekdayToLocal } from "./conversions.js";

/**
 * @private
 */

// TYPES

export function isUndefined(o) {
  return typeof o === "undefined";
}

export function isNumber(o) {
  return typeof o === "number";
}

export function isInteger(o) {
  return typeof o === "number" && o % 1 === 0;
}

export function isString(o) {
  return typeof o === "string";
}

export function isDate(o) {
  return Object.prototype.toString.call(o) === "[object Date]";
}

// CAPABILITIES

export function hasRelative() {
  try {
    return typeof Intl !== "undefined" && !!Intl.RelativeTimeFormat;
  } catch (e) {
    return false;
  }
}

export function hasLocaleWeekInfo() {
  try {
    return (
      typeof Intl !== "undefined" &&
      !!Intl.Locale &&
      ("weekInfo" in Intl.Locale.prototype || "getWeekInfo" in Intl.Locale.prototype)
    );
  } catch (e) {
    return false;
  }
}

// OBJECTS AND ARRAYS

export function maybeArray(thing) {
  return Array.isArray(thing) ? thing : [thing];
}

export function bestBy(arr, by, compare) {
  if (arr.length === 0) {
    return undefined;
  }
  return arr.reduce((best, next) => {
    const pair = [by(next), next];
    if (!best) {
      return pair;
    } else {
      const compared = compare(best[0], pair[0]);
      if (compared === best[0] || (Number.isNaN(compared) && Number.isNaN(best[0]))) {
        return best;
      } else {
        return pair;
      }
    }
  }, null)[1];
}

export function pick(obj, keys) {
  return keys.reduce((a, k) => {
    a[k] = obj[k];
    return a;
  }, {});
}

export function hasOwnProperty(obj, prop) {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export function validateWeekSettings(settings) {
  if (settings == null) {
    return null;
  } else if (typeof settings !== "object") {
    throw new InvalidArgumentError("Week settings must be an object");
  } else {
    if (
      !integerBetween(settings.firstDay, 1, 7) ||
      !integerBetween(settings.minimalDays, 1, 7) ||
      !Array.isArray(settings.weekend) ||
      settings.weekend.some((v) => !integerBetween(v, 1, 7))
    ) {
      throw new InvalidArgumentError("Invalid week settings");
    }
    return {
      firstDay: settings.firstDay,
      minimalDays: settings.minimalDays,
      weekend: Array.from(settings.weekend),
    };
  }
}

// NUMBERS AND STRINGS

export function integerBetween(thing, bottom, top) {
  return isInteger(thing) && thing >= bottom && thing <= top;
}

// x % n but takes the sign of n instead of x
export function floorMod(x, n) {
  return x - n * Math.floor(x / n);
}

export function padStart(input, n = 2) {
  const isNeg = input < 0;
  let padded;
  if (isNeg) {
    padded = "-" + ("" + -input).padStart(n, "0");
  } else {
    padded = ("" + input).padStart(n, "0");
  }
  return padded;
}

export function parseInteger(string) {
  if (isUndefined(string) || string === null || string === "") {
    return undefined;
  } else {
    return parseInt(string, 10);
  }
}

export function parseFloating(string) {
  if (isUndefined(string) || string === null || string === "") {
    return undefined;
  } else {
    return parseFloat(string);
  }
}

export function parseMillis(fraction) {
  // Return undefined (instead of 0) in these cases, where fraction is not set
  if (isUndefined(fraction) || fraction === null || fraction === "") {
    return undefined;
  } else {
    const s = String(fraction);
    if (!/^\d+$/.test(s)) {
      return NaN;
    }
    return parseInt(s.slice(0, 3).padEnd(3, "0"), 10);
  }
}

function snapNonZeroInteger(val) {
  const r = Math.round(val);
  const diff = Math.abs(val - r);
  return r !== 0 && diff < 1e-6 && diff < 4 * Number.EPSILON * Math.abs(r) ? r : val;
}

export function roundTo(number, digits, rounding = "round") {
  const factor = 10 ** digits;
  const raw = number * factor;
  const scaled = snapNonZeroInteger(raw);
  switch (rounding) {
    case "expand":
      return number > 0 ? Math.ceil(scaled) / factor : Math.floor(scaled) / factor;
    case "trunc":
      return Math.trunc(scaled) / factor;
    case "round": {
      const doubled = raw * 2;
      const halfSnapped = Number.isFinite(doubled) ? snapNonZeroInteger(doubled) / 2 : raw;
      return Math.round(halfSnapped) / factor;
    }
    case "floor":
      return Math.floor(scaled) / factor;
    case "ceil":
      return Math.ceil(scaled) / factor;
    default:
      throw new RangeError(`Value rounding ${rounding} is out of range`);
  }
}

export function snapFloatingPoint(val) {
  const r = Math.round(val);
  return Math.abs(val - r) < 4 * Number.EPSILON * Math.max(1, Math.abs(r)) ? r : val;
}

// DATE BASICS

export function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInYear(year) {
  return isLeapYear(year) ? 366 : 365;
}

export function daysInMonth(year, month) {
  const modMonth = floorMod(month - 1, 12) + 1,
    modYear = year + (month - modMonth) / 12;

  if (modMonth === 2) {
    return isLeapYear(modYear) ? 29 : 28;
  } else {
    return [31, null, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][modMonth - 1];
  }
}

// Howard Hinnant's proleptic Gregorian days_from_civil:
// maps (year, month, day) to exact integer day number since 1970-01-01 without Date.UTC.
export function daysFromCivil(year, month, day) {
  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

const FOUR_HUNDRED_YEARS_MS = 146097 * 86400000;
const MAX_DATE = 8.64e15;

// convert a calendar object to a local timestamp (epoch, but with the offset baked in)
export function objToLocalTS(obj) {
  const year = Math.trunc(obj.year);

  // for legacy reasons, Date.UTC interprets years between 0 and 99 as 19XX;
  // shifting by 400 years preserves the exact proleptic Gregorian calendar
  // (including leap year 0 and non-leap year 100) while letting Date.UTC
  // handle arbitrary rollovers across all date and time units
  if (year < 100 && year >= 0) {
    let ts =
      Date.UTC(
        year + 400,
        obj.month - 1,
        obj.day,
        obj.hour,
        obj.minute,
        obj.second,
        obj.millisecond
      ) - FOUR_HUNDRED_YEARS_MS;
    if (Number.isNaN(ts)) {
      ts =
        Date.UTC(
          year - 400,
          obj.month - 1,
          obj.day,
          obj.hour,
          obj.minute,
          obj.second,
          obj.millisecond
        ) + FOUR_HUNDRED_YEARS_MS;
    }
    return Math.abs(ts) <= MAX_DATE ? ts + 0 : NaN;
  }

  return Date.UTC(
    obj.year,
    obj.month - 1,
    obj.day,
    obj.hour,
    obj.minute,
    obj.second,
    obj.millisecond
  );
}

// adapted from moment.js: https://github.com/moment/moment/blob/000ac1800e620f770f4eb31b5ae908f6167b0ab2/src/lib/units/week-calendar-utils.js
function firstWeekOffset(year, minDaysInFirstWeek, startOfWeek) {
  const fwdlw = isoWeekdayToLocal(dayOfWeek(year, 1, minDaysInFirstWeek), startOfWeek);
  return -fwdlw + minDaysInFirstWeek - 1;
}

export function weeksInWeekYear(weekYear, minDaysInFirstWeek = 4, startOfWeek = 1) {
  const weekOffset = firstWeekOffset(weekYear, minDaysInFirstWeek, startOfWeek);
  const weekOffsetNext = firstWeekOffset(weekYear + 1, minDaysInFirstWeek, startOfWeek);
  return (daysInYear(weekYear) - weekOffset + weekOffsetNext) / 7;
}

export function untruncateYear(year) {
  if (year > 99) {
    return year;
  } else return year > Settings.twoDigitCutoffYear ? 1900 + year : 2000 + year;
}

// PARSING

const UNICODE_EXT_TYPE_RE = /^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/;

function extractUnicodeKeyValue(localeStr, targetKey) {
  if (typeof localeStr !== "string" || localeStr.length < 7) {
    return null;
  }
  const len = localeStr.length;
  const c0 = localeStr.charCodeAt(0);
  if ((c0 === 120 || c0 === 88) && localeStr.charCodeAt(1) === 45) {
    return null;
  }
  let hasDashU = false;
  for (let i = 1; i < len - 2; i++) {
    if (localeStr.charCodeAt(i) === 45 && localeStr.charCodeAt(i + 2) === 45) {
      const c = localeStr.charCodeAt(i + 1);
      if (c === 120 || c === 88) {
        return null;
      }
      if (c === 117 || c === 85) {
        hasDashU = true;
        break;
      }
    }
  }
  if (!hasDashU) {
    return null;
  }

  const subtags = localeStr.split("-");
  let uIdx = -1;
  for (let i = 1; i < subtags.length; i++) {
    const lower = subtags[i].toLowerCase();
    if (lower === "x") {
      return null;
    }
    if (lower === "u") {
      uIdx = i;
      break;
    }
  }
  if (uIdx === -1) {
    return null;
  }

  let uEnd = uIdx + 1;
  while (uEnd < subtags.length && subtags[uEnd].length > 1) {
    uEnd++;
  }

  let i = uIdx + 1;
  while (i < uEnd && subtags[i].length > 2) {
    i++;
  }
  while (i < uEnd) {
    if (subtags[i].length === 2 && subtags[i].toLowerCase() === targetKey) {
      let next = i + 1;
      while (next < uEnd && subtags[next].length > 2) {
        next++;
      }
      if (next > i + 1) {
        const val = subtags
          .slice(i + 1, next)
          .join("-")
          .toLowerCase();
        return UNICODE_EXT_TYPE_RE.test(val) ? val : null;
      }
      return null;
    }
    i++;
    while (i < uEnd && subtags[i].length > 2) {
      i++;
    }
  }

  return null;
}

export function applyUnicodeIntlOpts(locString, opts, includeCalendar = false) {
  const needCa = includeCalendar && (!opts || opts.calendar === undefined);
  const needNu = !opts || opts.numberingSystem === undefined;
  if (!needCa && !needNu) {
    return opts;
  }
  const ca = needCa ? extractUnicodeKeyValue(locString, "ca") : null;
  const nu = needNu ? extractUnicodeKeyValue(locString, "nu") : null;
  if (!ca && !nu) {
    return opts;
  }
  const next = opts ? { ...opts } : {};
  if (ca) {
    next.calendar = ca;
  }
  if (nu) {
    next.numberingSystem = nu;
  }
  return next;
}

export function parseZoneInfo(ts, offsetFormat, locale, timeZone = null) {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const intlOpts = {
    timeZoneName: offsetFormat,
  };

  if (timeZone) {
    intlOpts.timeZone = timeZone;
  }

  const loc = locale == null ? undefined : locale;
  const parsed = new Intl.DateTimeFormat(loc, applyUnicodeIntlOpts(loc, intlOpts, false))
    .formatToParts(date)
    .find((m) => m.type.toLowerCase() === "timezonename");
  return parsed ? parsed.value : null;
}

// signedOffset('-5', '30') -> -330
export function signedOffset(offHourStr, offMinuteStr) {
  let offHour = parseInt(offHourStr, 10);

  // don't || this because we want to preserve -0
  if (Number.isNaN(offHour)) {
    offHour = 0;
  }

  const offMin = parseInt(offMinuteStr, 10) || 0,
    offMinSigned = offHour < 0 || Object.is(offHour, -0) ? -offMin : offMin;
  return offHour * 60 + offMinSigned;
}

// COERCION

export function asNumber(value) {
  const numericValue = Number(value);
  if (typeof value === "boolean" || value === "" || !Number.isFinite(numericValue))
    throw new InvalidArgumentError(`Invalid unit value ${value}`);
  return numericValue;
}

export function normalizeObject(obj, normalizer) {
  const normalized = {};
  for (const u in obj) {
    if (hasOwnProperty(obj, u)) {
      const v = obj[u];
      if (v === undefined || v === null) continue;
      normalized[normalizer(u)] = asNumber(v);
    }
  }
  return normalized;
}

/**
 * Returns the offset's value as a string
 * @param {number} ts - Epoch milliseconds for which to get the offset
 * @param {string} format - What style of offset to return.
 *                          Accepts 'narrow', 'short', or 'techie'. Returning '+6', '+06:00', or '+0600' respectively
 * @return {string}
 * @ignore
 */
export function formatOffset(offset, format) {
  if (!Number.isFinite(offset)) {
    return "";
  }
  const hours = Math.trunc(Math.abs(offset / 60)),
    minutes = Math.trunc(Math.abs(offset % 60)),
    sign = offset >= 0 ? "+" : "-";

  switch (format) {
    case "short":
      return `${sign}${padStart(hours, 2)}:${padStart(minutes, 2)}`;
    case "narrow":
      return `${sign}${hours}${minutes > 0 ? `:${padStart(minutes, 2)}` : ""}`;
    case "techie":
      return `${sign}${padStart(hours, 2)}${padStart(minutes, 2)}`;
    default:
      throw new RangeError(`Value format ${format} is out of range for property format`);
  }
}

export function timeObject(obj) {
  return pick(obj, ["hour", "minute", "second", "millisecond"]);
}
