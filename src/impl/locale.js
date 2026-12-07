import {
  applyUnicodeIntlOpts,
  hasLocaleWeekInfo,
  hasRelative,
  padStart,
  roundTo,
  validateWeekSettings,
} from "./util.js";
import * as English from "./english.js";
import Settings from "../settings.js";
import DateTime from "../datetime.js";
import IANAZone from "../zones/IANAZone.js";

// todo - remap caching

const MAX_INTL_CACHE_SIZE = 500;

const intlLFCache = new Map();
function getCachedLF(locString, opts = {}) {
  const key = JSON.stringify([locString, opts]);
  let lf = intlLFCache.get(key);
  if (lf === undefined) {
    lf = new Intl.ListFormat(locString, opts);
    if (intlLFCache.size >= MAX_INTL_CACHE_SIZE) {
      intlLFCache.clear();
    }
    intlLFCache.set(key, lf);
  }
  return lf;
}

const UNSET_ENV_TZ = {};
const JAN_REF_DATE = new Date(1704067200000); // 2024-01-01T00:00:00Z
const JUL_REF_DATE = new Date(1719792000000); // 2024-07-01T00:00:00Z
let cachedEnvTZ = UNSET_ENV_TZ;
let cachedJanOffset = NaN;
let cachedJulOffset = NaN;
let cachedJanTimeString = null;
let cachedJulTimeString = null;
let cachedSystemTZ = null;

function getSystemTimeZoneKey() {
  const envTZ =
    typeof process !== "undefined" && process && process.env ? process.env.TZ : undefined;
  const janOffset = JAN_REF_DATE.getTimezoneOffset();
  const julOffset = JUL_REF_DATE.getTimezoneOffset();
  const janTimeString = envTZ === undefined ? JAN_REF_DATE.toTimeString() : null;
  const julTimeString = envTZ === undefined ? JUL_REF_DATE.toTimeString() : null;
  if (
    cachedSystemTZ === null ||
    envTZ !== cachedEnvTZ ||
    janOffset !== cachedJanOffset ||
    julOffset !== cachedJulOffset ||
    janTimeString !== cachedJanTimeString ||
    julTimeString !== cachedJulTimeString
  ) {
    const resolved = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    const keyJanTimeString = janTimeString === null ? JAN_REF_DATE.toTimeString() : janTimeString;
    const keyJulTimeString = julTimeString === null ? JUL_REF_DATE.toTimeString() : julTimeString;
    cachedSystemTZ =
      resolved && resolved !== "Etc/Unknown"
        ? JSON.stringify([resolved, janOffset, julOffset, keyJanTimeString, keyJulTimeString])
        : JSON.stringify([
            resolved || "",
            envTZ === undefined ? null : envTZ,
            janOffset,
            julOffset,
            keyJanTimeString,
            keyJulTimeString,
          ]);
    cachedEnvTZ = envTZ;
    cachedJanOffset = janOffset;
    cachedJulOffset = julOffset;
    cachedJanTimeString = janTimeString;
    cachedJulTimeString = julTimeString;
  }
  return cachedSystemTZ;
}

const intlDTCache = new Map();
function getCachedDTF(locString, opts = {}) {
  const key =
    opts && opts.timeZone
      ? JSON.stringify([locString, opts])
      : JSON.stringify([locString, opts, getSystemTimeZoneKey()]);
  let dtf = intlDTCache.get(key);
  if (dtf === undefined) {
    dtf = new Intl.DateTimeFormat(locString, opts);
    if (intlDTCache.size >= MAX_INTL_CACHE_SIZE) {
      intlDTCache.clear();
    }
    intlDTCache.set(key, dtf);
  }
  return dtf;
}

const intlNumCache = new Map();
function getCachedINF(locString, opts = {}) {
  const key = JSON.stringify([locString, opts]);
  let inf = intlNumCache.get(key);
  if (inf === undefined) {
    inf = new Intl.NumberFormat(locString, opts);
    if (intlNumCache.size >= MAX_INTL_CACHE_SIZE) {
      intlNumCache.clear();
    }
    intlNumCache.set(key, inf);
  }
  return inf;
}

const intlRelCache = new Map();
function getCachedRTF(locString, opts = {}) {
  const rtfOpts = {};
  if (opts.localeMatcher !== undefined) rtfOpts.localeMatcher = opts.localeMatcher;
  if (opts.numeric !== undefined) rtfOpts.numeric = opts.numeric;
  if (opts.style !== undefined) rtfOpts.style = opts.style;
  const resolvedOpts = applyUnicodeIntlOpts(locString, rtfOpts, false);
  const key = JSON.stringify([locString, resolvedOpts]);
  let inf = intlRelCache.get(key);
  if (inf === undefined) {
    inf = new Intl.RelativeTimeFormat(locString, resolvedOpts);
    if (intlRelCache.size >= MAX_INTL_CACHE_SIZE) {
      intlRelCache.clear();
    }
    intlRelCache.set(key, inf);
  }
  return inf;
}

let sysLocaleCache = null;
function systemLocale() {
  if (sysLocaleCache) {
    return sysLocaleCache;
  } else {
    sysLocaleCache = new Intl.DateTimeFormat().resolvedOptions().locale;
    return sysLocaleCache;
  }
}

const intlResolvedOptionsCache = new Map();
function getCachedIntResolvedOptions(locString) {
  let opts = intlResolvedOptionsCache.get(locString);
  if (opts === undefined) {
    opts = new Intl.DateTimeFormat(
      locString,
      applyUnicodeIntlOpts(locString, undefined, true)
    ).resolvedOptions();
    if (intlResolvedOptionsCache.size >= MAX_INTL_CACHE_SIZE) {
      intlResolvedOptionsCache.clear();
    }
    intlResolvedOptionsCache.set(locString, opts);
  }
  return opts;
}

const weekInfoCache = new Map();
function getCachedWeekInfo(locString) {
  let data = weekInfoCache.get(locString);
  if (!data) {
    const locale = new Intl.Locale(locString);
    // browsers currently implement this as a property, but spec says it should be a getter function
    data = "getWeekInfo" in locale ? locale.getWeekInfo() : locale.weekInfo;
    // minimalDays was removed from WeekInfo: https://github.com/tc39/proposal-intl-locale-info/issues/86
    if (!("minimalDays" in data)) {
      data = { ...fallbackWeekSettings, ...data };
    }
    if (weekInfoCache.size >= MAX_INTL_CACHE_SIZE) {
      weekInfoCache.clear();
    }
    weekInfoCache.set(locString, data);
  }
  return data;
}

function parseLocaleString(localeStr) {
  // I really want to avoid writing a BCP 47 parser
  // see, e.g. https://github.com/wooorm/bcp-47
  // Instead, we'll do this:

  // a) if the string has no -u extensions, just leave it alone
  // b) if it does, use Intl to resolve everything
  // c) if Intl fails, try again without the -u

  // private-use-only language tags (e.g. "x-u-nu-arab") have no BCP 47 -u- extension
  if (/^x-/i.test(localeStr)) {
    return [localeStr];
  }

  // private subtags and unicode subtags have ordering requirements,
  // and we're not properly parsing this, so just strip out the
  // private ones if they exist.
  const xIndex = localeStr.search(/-x-/i);
  if (xIndex !== -1) {
    localeStr = localeStr.substring(0, xIndex);
  }

  const uIndex = localeStr.search(/-u-/i);
  if (uIndex === -1) {
    return [localeStr];
  } else {
    let options;
    let selectedStr;
    try {
      options = getCachedDTF(
        localeStr,
        applyUnicodeIntlOpts(localeStr, undefined, true)
      ).resolvedOptions();
      selectedStr = localeStr;
    } catch (e) {
      const smaller = localeStr.substring(0, uIndex);
      options = getCachedDTF(smaller).resolvedOptions();
      selectedStr = smaller;
    }

    const { numberingSystem, calendar } = options;
    return [selectedStr, numberingSystem, calendar];
  }
}

function hasUnicodeKey(localeStr, targetKey) {
  if (typeof localeStr !== "string" || !localeStr) {
    return false;
  }

  const subtags = localeStr.split("-");
  if (subtags[0].toLowerCase() === "x") {
    return false;
  }

  let uIdx = -1;
  for (let i = 1; i < subtags.length; i++) {
    const lower = subtags[i].toLowerCase();
    if (lower === "x") {
      return false;
    }
    if (lower === "u") {
      uIdx = i;
      break;
    }
  }
  if (uIdx === -1) {
    return false;
  }

  let uEnd = uIdx + 1;
  while (uEnd < subtags.length && subtags[uEnd].length > 1) {
    uEnd++;
  }

  let i = uIdx + 1;
  // Skip leading Unicode attributes (>= 3 chars before the first 2-char key).
  while (i < uEnd && subtags[i].length > 2) {
    i++;
  }
  while (i < uEnd) {
    if (subtags[i].length === 2 && subtags[i].toLowerCase() === targetKey) {
      return i + 1 < uEnd && subtags[i + 1].length > 2;
    }
    i++;
    while (i < uEnd && subtags[i].length > 2) {
      i++;
    }
  }

  return false;
}

export function extractUnicodeCalendar(localeStr) {
  if (!hasUnicodeKey(localeStr, "ca")) {
    return null;
  }
  try {
    const [selectedStr, , parsedCalendar] = parseLocaleString(localeStr);
    return hasUnicodeKey(selectedStr, "ca") ? parsedCalendar || null : null;
  } catch (e) {
    return null;
  }
}

function intlConfigString(localeStr, numberingSystem, outputCalendar) {
  if (!outputCalendar && !numberingSystem) {
    return localeStr;
  }

  const subtags = localeStr.split("-");
  if (subtags[0].toLowerCase() === "x") {
    return localeStr;
  }

  let uIdx = -1;
  let xIdx = -1;
  for (let i = 1; i < subtags.length; i++) {
    const lower = subtags[i].toLowerCase();
    if (lower === "x") {
      xIdx = i;
      break;
    }
    if (lower === "u") {
      uIdx = i;
      break;
    }
  }

  if (uIdx === -1) {
    const ext = ["u"];
    if (outputCalendar) {
      ext.push("ca", outputCalendar);
    }
    if (numberingSystem) {
      ext.push("nu", numberingSystem);
    }
    if (xIdx === -1) {
      return `${localeStr}-${ext.join("-")}`;
    }
    return [...subtags.slice(0, xIdx), ...ext, ...subtags.slice(xIdx)].join("-");
  }

  // Scope stripping strictly to the -u- extension (stops at next 1-char singleton or end).
  let uEnd = uIdx + 1;
  while (uEnd < subtags.length && subtags[uEnd].length > 1) {
    uEnd++;
  }

  const uSubtags = [];
  let i = uIdx + 1;
  // Preserve any leading Unicode attributes (>= 3 chars before the first 2-char key).
  while (i < uEnd && subtags[i].length > 2) {
    uSubtags.push(subtags[i]);
    i++;
  }
  while (i < uEnd) {
    const keyLower = subtags[i].toLowerCase();
    const skip = (outputCalendar && keyLower === "ca") || (numberingSystem && keyLower === "nu");
    let next = i + 1;
    while (next < uEnd && subtags[next].length > 2) {
      next++;
    }
    if (!skip) {
      for (let j = i; j < next; j++) {
        uSubtags.push(subtags[j]);
      }
    }
    i = next;
  }

  if (outputCalendar) {
    uSubtags.push("ca", outputCalendar);
  }
  if (numberingSystem) {
    uSubtags.push("nu", numberingSystem);
  }

  return [...subtags.slice(0, uIdx), "u", ...uSubtags, ...subtags.slice(uEnd)].join("-");
}

const CALENDAR_PROBE_START_TS = Date.UTC(2024, 0, 1, 12);
const CALENDAR_PROBE_STEP_MS = 4 * 86400000;
const CALENDAR_PROBE_MAX_STEPS = 200;

const calendarMonthTSCache = new Map();
function getCalendarMonthTimestamps(cal) {
  let timestamps = calendarMonthTSCache.get(cal);
  if (timestamps === undefined) {
    let dtf;
    try {
      dtf = getCachedDTF(`en-US-u-ca-${cal}-nu-latn`, { month: "numeric", timeZone: "UTC" });
    } catch (e) {
      return null;
    }
    timestamps = [];
    let started = false;
    let lastMonth = null;
    for (let step = 0; step < CALENDAR_PROBE_MAX_STEPS; step++) {
      const ts = CALENDAR_PROBE_START_TS + step * CALENDAR_PROBE_STEP_MS;
      const m = dtf.format(new Date(ts));
      if (!/^\d+$/.test(m)) {
        continue;
      }
      if (!started) {
        if (m === "1") {
          started = true;
          lastMonth = m;
          timestamps.push(ts);
        }
        continue;
      }
      if (m === lastMonth) {
        continue;
      }
      if (m === "1") {
        break;
      }
      lastMonth = m;
      timestamps.push(ts);
    }
    if (timestamps.length === 0) {
      return null;
    }
    if (calendarMonthTSCache.size >= MAX_INTL_CACHE_SIZE) {
      calendarMonthTSCache.clear();
    }
    calendarMonthTSCache.set(cal, timestamps);
  }
  return timestamps;
}

function isGregorianAlignedCalendar(cal) {
  return (
    !cal ||
    cal === "gregory" ||
    cal === "iso8601" ||
    cal === "buddhist" ||
    cal === "japanese" ||
    cal === "roc"
  );
}

function resolveCalendarForMonths(outputCalendar, intl) {
  const lowerCal = typeof outputCalendar === "string" ? outputCalendar.toLowerCase() : null;
  if (lowerCal && isGregorianAlignedCalendar(lowerCal)) {
    return lowerCal;
  }
  try {
    return getCachedIntResolvedOptions(intl).calendar;
  } catch (e) {
    return null;
  }
}

function mapMonths(f, calendar) {
  const cal = typeof calendar === "string" ? calendar.toLowerCase() : null;
  if (!isGregorianAlignedCalendar(cal)) {
    const timestamps = getCalendarMonthTimestamps(cal);
    if (timestamps) {
      return timestamps.map((ts) => f(DateTime.fromMillis(ts, { zone: "utc" })));
    }
  }
  const ms = [];
  for (let i = 1; i <= 12; i++) {
    const dt = DateTime.utc(2009, i, 1);
    ms.push(f(dt));
  }
  return ms;
}

function mapWeekdays(f) {
  const ms = [];
  for (let i = 1; i <= 7; i++) {
    const dt = DateTime.utc(2016, 11, 13 + i);
    ms.push(f(dt));
  }
  return ms;
}

function listStuff(loc, length, englishFn, intlFn) {
  const mode = loc.listingMode();

  if (mode === "error") {
    return null;
  } else if (mode === "en") {
    return englishFn(length);
  } else {
    return intlFn(length);
  }
}

function supportsFastNumbers(loc) {
  if (loc.numberingSystem && loc.numberingSystem !== "latn") {
    return false;
  } else {
    return (
      loc.numberingSystem === "latn" ||
      !loc.locale ||
      loc.locale.startsWith("en") ||
      getCachedIntResolvedOptions(loc.locale).numberingSystem === "latn"
    );
  }
}

/**
 * @private
 */

class PolyNumberFormatter {
  constructor(intl, forceSimple, opts) {
    this.padTo = opts.padTo || 0;
    this.floor = opts.floor || false;

    const { padTo, floor, ...otherOpts } = opts;

    if (!forceSimple || Object.keys(otherOpts).length > 0) {
      const intlOpts = { useGrouping: false, ...opts };
      if (intlOpts.useGrouping === undefined) intlOpts.useGrouping = false;
      if (opts.padTo > 0) intlOpts.minimumIntegerDigits = opts.padTo;
      this.inf = getCachedINF(intl, applyUnicodeIntlOpts(intl, intlOpts, false));
    }
  }

  format(i) {
    if (this.inf) {
      const fixed = this.floor ? Math.floor(i) : i;
      return this.inf.format(fixed);
    } else {
      // to match the browser's numberformatter defaults
      const fixed = this.floor ? Math.floor(i) : roundTo(i, 3);
      return padStart(fixed, this.padTo);
    }
  }
}

/**
 * @private
 */

class PolyDateFormatter {
  constructor(dt, intl, opts, locale) {
    this.opts = opts;
    this.intl = intl;
    this.originalZone = undefined;
    this.originalTs = dt.ts;
    this.locale = locale || dt.locale;

    let z = undefined;
    if (this.opts.timeZone) {
      // Don't apply any workarounds if a timeZone is explicitly provided in opts
      this.dt = dt;
    } else if (dt.zone.type === "fixed") {
      // UTC-8 or Etc/UTC-8 are not part of tzdata, only Etc/GMT+8 and the like.
      // That is why fixed-offset TZ is set to that unless it is:
      // 1. Representing offset 0 when UTC is used to maintain previous behavior and does not become GMT.
      // 2. Unsupported by the browser:
      //    - some do not support Etc/
      //    - < Etc/GMT-14, > Etc/GMT+12, and 30-minute or 45-minute offsets are not part of tzdata
      const gmtOffset = -1 * (dt.offset / 60);
      const offsetZ = gmtOffset >= 0 ? `Etc/GMT+${gmtOffset}` : `Etc/GMT${gmtOffset}`;
      if (dt.offset !== 0 && IANAZone.create(offsetZ).valid) {
        z = offsetZ;
        this.dt = dt;
      } else {
        // Not all fixed-offset zones like Etc/+4:30 are present in tzdata so
        // we manually apply the offset and substitute the zone as needed.
        z = "UTC";
        this.dt = dt.offset === 0 ? dt : dt.setZone("UTC").plus({ minutes: dt.offset });
        this.originalZone = dt.zone;
      }
    } else if (dt.zone.type === "system") {
      this.dt = dt;
    } else if (dt.zone.type === "iana") {
      this.dt = dt;
      z = dt.zone.name;
    } else {
      // Custom zones can have any offset / offsetName so we just manually
      // apply the offset and substitute the zone as needed.
      z = "UTC";
      this.dt = dt.offset === 0 ? dt : dt.setZone("UTC").plus({ minutes: dt.offset });
      this.originalZone = dt.zone;
    }

    const intlOpts = { ...this.opts };
    intlOpts.timeZone = intlOpts.timeZone || z;
    this.dtf = getCachedDTF(intl, applyUnicodeIntlOpts(intl, intlOpts, true));
  }

  format() {
    if (this.originalZone) {
      // If we have to substitute in the actual zone name, we have to use
      // formatToParts so that the timezone can be replaced.
      return this.formatToParts()
        .map(({ value }) => value)
        .join("");
    }
    return this.dtf.format(this.dt.toJSDate());
  }

  offsetNameLocale() {
    if (this.resolvedOffsetLocale === undefined) {
      let locale = this.locale;
      if (locale && this.opts && this.opts.numberingSystem !== undefined) {
        const resolvedNs = this.dtf.resolvedOptions().numberingSystem;
        if (resolvedNs) {
          locale = intlConfigString(locale, resolvedNs, null);
        }
      }
      this.resolvedOffsetLocale = locale;
    }
    return this.resolvedOffsetLocale;
  }

  formatToParts() {
    const parts = this.dtf.formatToParts(this.dt.toJSDate());
    if (this.originalZone) {
      return parts.map((part) => {
        if (part.type === "timeZoneName") {
          const format =
            this.opts.timeZoneName ||
            (this.opts.timeStyle === "full"
              ? "long"
              : this.opts.timeStyle === "long"
              ? "short"
              : undefined);
          const offsetName = this.originalZone.offsetName(this.originalTs, {
            locale: this.offsetNameLocale(),
            format,
          });
          return {
            ...part,
            value: offsetName || "",
          };
        } else {
          return part;
        }
      });
    }
    return parts;
  }

  formatRange(start, end, getRangeSeparator) {
    if (this.originalZone && this.originalZone.type !== "fixed") {
      const startTs = this.originalTs;
      const endTs = end.ts;
      const startShifted = this.dt.toJSDate();
      const endOffset = this.originalZone.offset(endTs);
      const endShifted = endOffset === 0 ? end.toJSDate() : new Date(endTs + endOffset * 60000);
      const startShiftedMs = startShifted.getTime();
      const endShiftedMs = endShifted.getTime();
      if (Number.isNaN(startShiftedMs) || Number.isNaN(endShiftedMs)) {
        return this.dtf.formatRange(start.toJSDate(), end.toJSDate());
      }
      const format =
        this.opts.timeZoneName ||
        (this.opts.timeStyle === "full"
          ? "long"
          : this.opts.timeStyle === "long"
          ? "short"
          : undefined);
      const formatSplit = (rangeParts) => {
        const resolved = this.dtf.resolvedOptions();
        let promotedOpts = null;
        let singleUnits = null;
        if (Array.isArray(rangeParts) && !resolved.dateStyle && !resolved.timeStyle) {
          for (let i = 0; i < rangeParts.length; i++) {
            const type = rangeParts[i].type;
            const unit = type === "relatedYear" || type === "yearName" ? "year" : type;
            if ((unit === "year" || unit === "month" || unit === "day") && !this.opts[unit]) {
              if (typeof this.dtf.formatToParts === "function") {
                if (singleUnits === null) {
                  singleUnits = new Set();
                  const sp = this.dtf.formatToParts(startShifted);
                  for (let j = 0; j < sp.length; j++) {
                    const st = sp[j].type;
                    singleUnits.add(st === "relatedYear" || st === "yearName" ? "year" : st);
                  }
                }
                if (!singleUnits.has(unit)) {
                  if (!promotedOpts) promotedOpts = {};
                  promotedOpts[unit] = "numeric";
                }
              } else if (!resolved[unit]) {
                if (!promotedOpts) promotedOpts = {};
                promotedOpts[unit] = "numeric";
              }
            }
          }
        }
        const splitDtf = promotedOpts
          ? getCachedDTF(
              this.intl,
              applyUnicodeIntlOpts(
                this.intl,
                { ...this.opts, ...promotedOpts, timeZone: "UTC" },
                true
              )
            )
          : this.dtf;
        const sep =
          typeof getRangeSeparator === "function" ? getRangeSeparator(resolved.locale) : " \u2013 ";
        const formatSingle = (date, ts) => {
          if (typeof splitDtf.formatToParts !== "function") {
            return splitDtf.format(date);
          }
          return splitDtf
            .formatToParts(date)
            .map((part) =>
              part.type === "timeZoneName"
                ? this.originalZone.offsetName(ts, {
                    locale: this.offsetNameLocale(),
                    format,
                  })
                : part.value
            )
            .join("");
        };
        return `${formatSingle(startShifted, startTs)}${sep}${formatSingle(endShifted, endTs)}`;
      };
      if (typeof this.dtf.formatRangeToParts !== "function") {
        try {
          return this.dtf.formatRange(startShifted, endShifted);
        } catch (e) {
          if (e instanceof RangeError && startShiftedMs > endShiftedMs) {
            return formatSplit();
          }
          throw e;
        }
      }
      let parts;
      try {
        parts = this.dtf.formatRangeToParts(startShifted, endShifted);
      } catch (e) {
        if (e instanceof RangeError && startShiftedMs > endShiftedMs) {
          return formatSplit();
        }
        throw e;
      }
      const hasEndRange = parts.some((p) => p.source === "endRange");
      let hasStartTz = false;
      let hasEndTz = false;
      let hasSharedTz = false;
      for (let i = 0; i < parts.length; i++) {
        if (parts[i].type === "timeZoneName") {
          if (parts[i].source === "startRange") {
            hasStartTz = true;
          } else if (parts[i].source === "endRange") {
            hasEndTz = true;
          } else {
            hasSharedTz = true;
          }
        }
      }
      let needsSplit = false;
      if (startTs !== endTs) {
        if (!hasEndRange && start.offset !== endOffset) {
          const resolved = this.dtf.resolvedOptions();
          if (
            resolved.hour ||
            resolved.minute ||
            resolved.second ||
            resolved.fractionalSecondDigits ||
            resolved.timeStyle
          ) {
            needsSplit = true;
          }
        }
        if (
          !needsSplit &&
          !(hasStartTz && hasEndTz) &&
          (hasSharedTz || hasStartTz || hasEndTz || format)
        ) {
          const startTz = this.originalZone.offsetName(startTs, {
            locale: this.offsetNameLocale(),
            format,
          });
          const endTz = this.originalZone.offsetName(endTs, {
            locale: this.offsetNameLocale(),
            format,
          });
          if (startTz !== endTz) {
            needsSplit = true;
          }
        }
      }
      if (needsSplit) {
        return formatSplit(parts);
      }
      return parts
        .map((part) => {
          if (part.type === "timeZoneName") {
            const ts =
              part.source === "endRange"
                ? endTs
                : part.source === "startRange"
                ? startTs
                : hasEndRange
                ? endTs
                : startTs;
            return this.originalZone.offsetName(ts, {
              locale: this.offsetNameLocale(),
              format,
            });
          } else {
            return part.value;
          }
        })
        .join("");
    }
    return this.dtf.formatRange(start.toJSDate(), end.toJSDate());
  }

  resolvedOptions() {
    return this.dtf.resolvedOptions();
  }
}

/**
 * @private
 */
class PolyRelFormatter {
  constructor(intl, isEnglish, opts) {
    this.opts = { style: "long", ...opts };
    if (this.opts.style === undefined) this.opts.style = "long";
    if (!isEnglish && hasRelative()) {
      this.rtf = getCachedRTF(intl, opts);
    }
  }

  format(count, unit) {
    if (this.rtf) {
      return this.rtf.format(count, unit);
    } else {
      return English.formatRelativeTime(unit, count, this.opts.numeric, this.opts.style !== "long");
    }
  }

  formatToParts(count, unit) {
    if (this.rtf) {
      return this.rtf.formatToParts(count, unit);
    } else {
      return [];
    }
  }
}

const fallbackWeekSettings = {
  firstDay: 1,
  minimalDays: 4,
  weekend: [6, 7],
};

function weekSettingsEqual(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  if (
    a.firstDay !== b.firstDay ||
    a.minimalDays !== b.minimalDays ||
    a.weekend.length !== b.weekend.length
  ) {
    return false;
  }
  for (let i = 0; i < a.weekend.length; i++) {
    if (a.weekend[i] !== b.weekend[i]) {
      return false;
    }
  }
  return true;
}

function isCanonicalJapaneseLocale(lower) {
  return lower === "ja" || lower.startsWith("ja-");
}

function isJapaneseLocale(intl) {
  const c0 = intl.charCodeAt(0);
  if (c0 !== 106 && c0 !== 74) {
    return false;
  }
  const lower = intl.toLowerCase();
  if (isCanonicalJapaneseLocale(lower)) {
    return true;
  }
  if (lower !== "jpn" && !lower.startsWith("jpn-")) {
    return false;
  }
  try {
    return isCanonicalJapaneseLocale(getCachedIntResolvedOptions(intl).locale.toLowerCase());
  } catch (e) {
    return false;
  }
}

function isCanonicalSingaporeChineseLocale(lower) {
  if (!lower.startsWith("zh-") && !lower.startsWith("cmn-")) {
    return false;
  }
  const subtags = lower.split("-");
  return subtags[1] === "sg" || (subtags[1] === "hans" && subtags[2] === "sg");
}

function isSingaporeChineseLocale(intl) {
  const c0 = intl.charCodeAt(0);
  if (c0 !== 122 && c0 !== 90 && c0 !== 99 && c0 !== 67) {
    return false;
  }
  const lower = intl.toLowerCase();
  const isZhOrCmn = lower.startsWith("zh-") || lower.startsWith("cmn-");
  const isAliasLang = !isZhOrCmn && (lower.startsWith("zho-") || lower.startsWith("chi-"));
  if (!isZhOrCmn && !isAliasLang) {
    return false;
  }
  const subtags = lower.split("-");
  const region = subtags[1] === "hans" ? subtags[2] : subtags[1];
  if (region !== "sg" && region !== "702") {
    return false;
  }
  if (isZhOrCmn && region === "sg") {
    return true;
  }
  try {
    return isCanonicalSingaporeChineseLocale(
      getCachedIntResolvedOptions(intl).locale.toLowerCase()
    );
  } catch (e) {
    return false;
  }
}

/**
 * @private
 */
export default class Locale {
  static fromOpts(opts) {
    return Locale.create(
      opts.locale,
      opts.numberingSystem,
      opts.outputCalendar,
      opts.weekSettings,
      opts.defaultToEN
    );
  }

  static create(
    locale,
    numberingSystem,
    outputCalendar,
    weekSettings,
    defaultToEN = false,
    explicitNumberingSystem,
    explicitOutputCalendar
  ) {
    const specifiedLocale = locale || Settings.defaultLocale;
    // the system locale is useful for human-readable strings but annoying for parsing/formatting known formats
    const localeR = specifiedLocale || (defaultToEN ? "en-US" : systemLocale());
    const numberingSystemR =
      numberingSystem ||
      (locale && hasUnicodeKey(locale, "nu") ? null : Settings.defaultNumberingSystem);
    const outputCalendarR =
      outputCalendar ||
      (locale && hasUnicodeKey(locale, "ca") ? null : Settings.defaultOutputCalendar);
    const weekSettingsR = validateWeekSettings(weekSettings) || Settings.defaultWeekSettings;
    return new Locale(
      localeR,
      numberingSystemR,
      outputCalendarR,
      weekSettingsR,
      specifiedLocale,
      explicitNumberingSystem,
      explicitOutputCalendar
    );
  }

  static resetCache() {
    sysLocaleCache = null;
    cachedEnvTZ = UNSET_ENV_TZ;
    cachedJanOffset = NaN;
    cachedJulOffset = NaN;
    cachedJanTimeString = null;
    cachedJulTimeString = null;
    cachedSystemTZ = null;
    intlLFCache.clear();
    intlDTCache.clear();
    intlNumCache.clear();
    intlRelCache.clear();
    intlResolvedOptionsCache.clear();
    weekInfoCache.clear();
    calendarMonthTSCache.clear();
  }

  static fromObject({ locale, numberingSystem, outputCalendar, weekSettings } = {}) {
    return Locale.create(locale, numberingSystem, outputCalendar, weekSettings);
  }

  constructor(
    locale,
    numbering,
    outputCalendar,
    weekSettings,
    specifiedLocale,
    explicitNumberingSystem,
    explicitOutputCalendar
  ) {
    const [parsedLocale, parsedNumberingSystem, parsedOutputCalendar] = parseLocaleString(locale);

    this.locale = parsedLocale;
    this.numberingSystem = numbering || parsedNumberingSystem || null;
    this.explicitNumberingSystem =
      explicitNumberingSystem !== undefined
        ? explicitNumberingSystem || hasUnicodeKey(parsedLocale, "nu")
        : Boolean(numbering || hasUnicodeKey(parsedLocale, "nu"));
    this.outputCalendar = outputCalendar || parsedOutputCalendar || null;
    this.explicitOutputCalendar =
      explicitOutputCalendar !== undefined
        ? explicitOutputCalendar || hasUnicodeKey(parsedLocale, "ca")
        : Boolean(outputCalendar || hasUnicodeKey(parsedLocale, "ca"));
    this.weekSettings = weekSettings || null;
    this.intl = intlConfigString(this.locale, this.numberingSystem, this.outputCalendar);

    this.weekdaysCache = { format: {}, standalone: {} };
    this.monthsCache = { format: {}, standalone: {} };
    this.meridiemCache = null;
    this.eraCache = {};

    this.specifiedLocale = specifiedLocale;
    this.fastNumbersCached = null;
    this.resolvedNumberingSystemCached = null;
  }

  get fastNumbers() {
    if (this.fastNumbersCached == null) {
      this.fastNumbersCached = supportsFastNumbers(this);
    }

    return this.fastNumbersCached;
  }

  resolvedNumberingSystem() {
    if (this.resolvedNumberingSystemCached !== null) {
      return this.resolvedNumberingSystemCached;
    }

    let resolved;
    if (this.numberingSystem) {
      resolved = this.numberingSystem;
    } else {
      const lower = this.locale ? this.locale.toLowerCase() : "";
      if (!lower || lower === "en" || lower.startsWith("en-")) {
        resolved = "latn";
      } else {
        try {
          resolved = getCachedIntResolvedOptions(this.locale).numberingSystem || "latn";
        } catch (e) {
          resolved = "latn";
        }
      }
    }

    this.resolvedNumberingSystemCached = resolved;
    return resolved;
  }

  listingMode() {
    const isActuallyEn = this.isEnglish();
    const hasNoWeirdness =
      (this.numberingSystem === null || this.numberingSystem === "latn") &&
      (this.outputCalendar === null || this.outputCalendar === "gregory");
    return isActuallyEn && hasNoWeirdness ? "en" : "intl";
  }

  clone(alts) {
    if (
      !alts ||
      (alts.locale == null &&
        alts.numberingSystem == null &&
        alts.outputCalendar == null &&
        alts.weekSettings == null &&
        alts.defaultToEN === undefined)
    ) {
      return this;
    } else {
      const specifiedLocale = alts.locale || this.specifiedLocale || null;
      const localeR =
        specifiedLocale ||
        (alts.defaultToEN ? "en-US" : alts.defaultToEN === false ? systemLocale() : this.locale);
      const localeChanging = Boolean(alts.locale || (alts.defaultToEN && !this.specifiedLocale));
      const keepNs =
        (!localeChanging || this.explicitNumberingSystem) &&
        !(alts.locale && hasUnicodeKey(alts.locale, "nu"));
      const numberingSystem = alts.numberingSystem || (keepNs ? this.numberingSystem : null);
      const explicitNs = alts.numberingSystem
        ? true
        : keepNs && this.numberingSystem
        ? this.explicitNumberingSystem
        : undefined;
      const keepCal =
        (!localeChanging || this.explicitOutputCalendar) &&
        !(alts.locale && hasUnicodeKey(alts.locale, "ca"));
      const outputCalendar = alts.outputCalendar || (keepCal ? this.outputCalendar : null);
      const explicitCal = alts.outputCalendar
        ? true
        : keepCal && this.outputCalendar
        ? this.explicitOutputCalendar
        : undefined;
      const weekSettings = validateWeekSettings(alts.weekSettings) || this.weekSettings;
      return new Locale(
        localeR,
        numberingSystem,
        outputCalendar,
        weekSettings,
        specifiedLocale,
        explicitNs,
        explicitCal
      );
    }
  }

  redefaultToEN(alts = {}) {
    return this.clone({ ...alts, defaultToEN: true });
  }

  redefaultToSystem(alts = {}) {
    return this.clone({ ...alts, defaultToEN: false });
  }

  usesWholeMonthFormat(length) {
    if (isJapaneseLocale(this.intl)) {
      return true;
    }
    if (
      (length === undefined || length === "long" || length === "short" || length === "narrow") &&
      isSingaporeChineseLocale(this.intl)
    ) {
      return true;
    }
    return false;
  }

  months(length, format = false) {
    return listStuff(this, length, English.months, () => {
      // Workaround for locales ("ja", "zh-SG" / "zh-Hans-SG") where formatToParts splits
      // the trailing "月" into a "literal" part instead of "month", and there is no
      // difference between "format" and "standalone". Use format() to keep the whole string.
      const monthSpecialCase = this.usesWholeMonthFormat(length);
      format &= !monthSpecialCase;
      const intl = format ? { month: length, day: "numeric" } : { month: length },
        formatStr = format ? "format" : "standalone";
      if (!this.monthsCache[formatStr][length]) {
        const hasExplicitCalendar = Boolean(
          this.outputCalendar && this.explicitOutputCalendar !== false
        );
        const monthsIntl = !hasExplicitCalendar ? this.gregorianIntl() : this.intl;
        const mapper = !monthSpecialCase
          ? (dt) => this.extractWithIntl(dt, monthsIntl, intl, "month")
          : (dt) => new PolyDateFormatter(dt, monthsIntl, intl, this.locale).format();
        const calendar = !hasExplicitCalendar
          ? "gregory"
          : resolveCalendarForMonths(this.outputCalendar, monthsIntl);
        this.monthsCache[formatStr][length] = mapMonths(mapper, calendar);
      }
      return this.monthsCache[formatStr][length];
    });
  }

  monthsFormatWithYear(length) {
    if (this.listingMode() !== "intl") {
      return null;
    }
    if (this.usesWholeMonthFormat(length)) {
      return null;
    }
    if (!this.monthsCache.formatWithYear) {
      this.monthsCache.formatWithYear = {};
    }
    if (!this.monthsCache.formatWithYear[length]) {
      const intl = { year: "numeric", month: length, day: "numeric" };
      const hasExplicitCalendar = Boolean(
        this.outputCalendar && this.explicitOutputCalendar !== false
      );
      const monthsIntl = !hasExplicitCalendar ? this.gregorianIntl() : this.intl;
      const calendar = !hasExplicitCalendar
        ? "gregory"
        : resolveCalendarForMonths(this.outputCalendar, monthsIntl);
      this.monthsCache.formatWithYear[length] = mapMonths(
        (dt) => this.extractWithIntl(dt, monthsIntl, intl, "month"),
        calendar
      );
    }
    return this.monthsCache.formatWithYear[length];
  }

  weekdays(length, format = false) {
    return listStuff(this, length, English.weekdays, () => {
      const formatStr = format ? "format" : "standalone";
      if (!this.weekdaysCache[formatStr][length]) {
        if (length === "numeric") {
          const nf = this.numberFormatter();
          this.weekdaysCache[formatStr][length] = [1, 2, 3, 4, 5, 6, 7].map((i) => nf.format(i));
        } else {
          const intl = format
            ? { weekday: length, year: "numeric", month: "long", day: "numeric" }
            : { weekday: length };
          this.weekdaysCache[formatStr][length] = mapWeekdays((dt) =>
            this.extract(dt, intl, "weekday")
          );
        }
      }
      return this.weekdaysCache[formatStr][length];
    });
  }

  meridiems() {
    return listStuff(
      this,
      undefined,
      () => [...English.meridiems],
      () => {
        // In theory there could be aribitrary day periods. We're gonna assume there are exactly two
        // for AM and PM. This is probably wrong, but it's makes parsing way easier.
        if (!this.meridiemCache) {
          const intl = { hour: "numeric", hourCycle: "h12" };
          this.meridiemCache = [DateTime.utc(2016, 11, 13, 9), DateTime.utc(2016, 11, 13, 19)].map(
            (dt) => this.extract(dt, intl, "dayperiod")
          );
        }

        return this.meridiemCache;
      }
    );
  }

  eras(length) {
    return listStuff(this, length, English.eras, () => {
      const intl = { era: length };

      // Eras in Luxon parsing and Info.eras are Gregorian BC/AD; probe with Gregorian
      // so locales whose default Intl calendar is non-Gregorian (e.g. th-TH, fa-IR)
      // do not return duplicate single-era strings that negate AD years to BC.
      if (!this.eraCache[length]) {
        const gregIntl = this.gregorianIntl();
        this.eraCache[length] = [DateTime.utc(-40, 1, 1), DateTime.utc(2017, 1, 1)].map((dt) =>
          this.extractWithIntl(dt, gregIntl, intl, "era")
        );
      }

      return this.eraCache[length];
    });
  }

  gregorianIntl() {
    return this.outputCalendar === "gregory"
      ? this.intl
      : intlConfigString(this.locale, this.numberingSystem, "gregory");
  }

  extractWithIntl(dt, intl, intlOpts, field) {
    const df = new PolyDateFormatter(dt, intl, intlOpts, this.locale),
      results = df.formatToParts(),
      matching =
        results.find((m) => m.type.toLowerCase() === field) ||
        (field === "year" &&
          (results.find((m) => m.type.toLowerCase() === "relatedyear") ||
            results.find((m) => m.type.toLowerCase() === "yearname")));
    if (
      matching &&
      field === "month" &&
      !intlOpts.day &&
      !intlOpts.year &&
      (intlOpts.month === "long" || intlOpts.month === "short" || intlOpts.month === "narrow") &&
      results.length === 2 &&
      results[0] === matching &&
      results[1].type === "literal" &&
      results[1].value === "月"
    ) {
      return matching.value + results[1].value;
    }
    return matching ? matching.value : null;
  }

  extract(dt, intlOpts, field) {
    return this.extractWithIntl(dt, this.intl, intlOpts, field);
  }

  numberFormatter(opts = {}) {
    // this forcesimple option is never used (the only caller short-circuits on it, but it seems safer to leave)
    // (in contrast, the rest of the condition is used heavily)
    return new PolyNumberFormatter(this.intl, opts.forceSimple || this.fastNumbers, opts);
  }

  offsetNameLocale() {
    if (!this.numberingSystem) {
      return this.locale;
    }
    return this.outputCalendar
      ? intlConfigString(this.locale, this.numberingSystem, null)
      : this.intl;
  }

  dtFormatter(dt, intlOpts = {}) {
    return new PolyDateFormatter(dt, this.intl, intlOpts, this.offsetNameLocale());
  }

  relFormatter(opts = {}) {
    const effectiveNumberingSystem = opts.numberingSystem || this.numberingSystem;
    const isLatinOrDefault =
      effectiveNumberingSystem === null ||
      (typeof effectiveNumberingSystem === "string" &&
        effectiveNumberingSystem.toLowerCase() === "latn");
    const canUseEnglishFallback = this.isEnglish() && isLatinOrDefault;
    const intl =
      !canUseEnglishFallback && opts.numberingSystem
        ? intlConfigString(this.locale, opts.numberingSystem, this.outputCalendar)
        : this.intl;
    return new PolyRelFormatter(intl, canUseEnglishFallback, opts);
  }

  listFormatter(opts = {}) {
    return getCachedLF(this.intl, opts);
  }

  isEnglish() {
    const lower = this.locale.toLowerCase();
    if (lower === "en" || lower === "en-us") {
      return true;
    }
    const resolved = getCachedIntResolvedOptions(this.intl).locale.toLowerCase();
    return (
      resolved === "en" ||
      resolved === "en-us" ||
      resolved.startsWith("en-u-") ||
      resolved.startsWith("en-us-")
    );
  }

  getWeekSettings() {
    if (this.weekSettings) {
      return this.weekSettings;
    } else if (!hasLocaleWeekInfo()) {
      return fallbackWeekSettings;
    } else {
      return getCachedWeekInfo(this.locale);
    }
  }

  getStartOfWeek() {
    return this.getWeekSettings().firstDay;
  }

  getMinDaysInFirstWeek() {
    return this.getWeekSettings().minimalDays;
  }

  getWeekendDays() {
    return this.getWeekSettings().weekend;
  }

  equals(other) {
    return (
      this.locale === other.locale &&
      this.numberingSystem === other.numberingSystem &&
      this.outputCalendar === other.outputCalendar &&
      Boolean(this.explicitNumberingSystem) === Boolean(other.explicitNumberingSystem) &&
      Boolean(this.explicitOutputCalendar) === Boolean(other.explicitOutputCalendar) &&
      weekSettingsEqual(this.weekSettings, other.weekSettings)
    );
  }

  toString() {
    return `Locale(${this.locale}, ${this.numberingSystem}, ${this.outputCalendar})`;
  }
}
