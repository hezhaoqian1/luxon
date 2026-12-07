import * as English from "./english.js";
import * as Formats from "./formats.js";
import { formatOffset as formatOffsetValue, padStart } from "./util.js";
import { gregorianToWeek } from "./conversions.js";
import IANAZone from "../zones/IANAZone.js";
import Zone from "../zone.js";
import {
  defaultSystemOffset,
  isDefaultSystemFormatOffset,
  isDefaultSystemOffsetName,
  isDefaultSystemZoneName,
} from "./subdayCount.js";

class SnapshotOffsetZone extends Zone {
  constructor(offset) {
    super();
    this._offset = offset === 0 ? 0 : offset;
  }

  get type() {
    return "snapshot";
  }

  get name() {
    return this._offset === 0 ? "UTC" : `UTC${formatOffsetValue(this._offset, "narrow")}`;
  }

  get isUniversal() {
    return true;
  }

  get isValid() {
    return true;
  }

  offset() {
    return this._offset;
  }

  offsetName() {
    return this.name;
  }

  formatOffset(ts, format) {
    return formatOffsetValue(this._offset, format);
  }

  equals(otherZone) {
    return otherZone === this;
  }
}

export function resolveIntlDateTime(dt) {
  if (
    !dt.isValid ||
    dt.zone.type !== "system" ||
    !Number.isFinite(dt.o) ||
    dt.o === defaultSystemOffset(dt.ts)
  ) {
    return dt;
  }
  if (Number.isInteger(dt.o) && dt.o > -1440 && dt.o < 1440) {
    return dt.toUTC(dt.o);
  }
  return dt.setZone(new SnapshotOffsetZone(dt.o));
}

const RANGE_SEP_SAMPLE_START = new Date(Date.UTC(2024, 5, 15, 10, 30, 0));
const RANGE_SEP_SAMPLE_END = new Date(Date.UTC(2025, 6, 16, 14, 45, 0));
const MAX_RANGE_SEP_CACHE_SIZE = 128;
const rangeSeparatorCache = new Map();

function getLocaleRangeSeparator(locale) {
  let sep = rangeSeparatorCache.get(locale);
  if (sep !== undefined) {
    return sep;
  }
  sep = " \u2013 ";
  try {
    const dtf = new Intl.DateTimeFormat(locale, {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "UTC",
    });
    const s1 = dtf.format(RANGE_SEP_SAMPLE_START);
    const s2 = dtf.format(RANGE_SEP_SAMPLE_END);
    const full = dtf.formatRange(RANGE_SEP_SAMPLE_START, RANGE_SEP_SAMPLE_END);
    if (full.startsWith(s1) && full.endsWith(s2) && full.length > s1.length + s2.length) {
      sep = full.slice(s1.length, full.length - s2.length);
    } else if (typeof dtf.formatRangeToParts === "function") {
      const parts = dtf.formatRangeToParts(RANGE_SEP_SAMPLE_START, RANGE_SEP_SAMPLE_END);
      let lastStart = -1;
      let firstEnd = -1;
      for (let i = 0; i < parts.length; i++) {
        if (parts[i].source === "startRange") {
          lastStart = i;
        } else if (parts[i].source === "endRange" && firstEnd === -1) {
          firstEnd = i;
        }
      }
      if (lastStart !== -1 && firstEnd > lastStart) {
        let extracted = "";
        for (let i = lastStart + 1; i < firstEnd; i++) {
          if (parts[i].source === "shared") {
            extracted += parts[i].value;
          }
        }
        if (extracted) {
          sep = extracted;
        }
      }
    }
  } catch (e) {
    return " \u2013 ";
  }
  if (rangeSeparatorCache.size >= MAX_RANGE_SEP_CACHE_SIZE) {
    rangeSeparatorCache.clear();
  }
  rangeSeparatorCache.set(locale, sep);
  return sep;
}

function extractTimeZoneNamePart(dtf, date) {
  if (typeof dtf.formatToParts !== "function") {
    return null;
  }
  const parts = dtf.formatToParts(date);
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].type === "timeZoneName") {
      return parts[i].value;
    }
  }
  return null;
}

function hasDifferentFormatOffset(interval, explicitTimeZone) {
  if (explicitTimeZone) {
    const iana = IANAZone.create(explicitTimeZone);
    if (!iana.isValid) {
      return false;
    }
    return iana.offset(interval.start.ts) !== iana.offset(interval.end.ts);
  }
  if (interval.start.zone.isUniversal) {
    return false;
  }
  if (interval.start.zone.type === "system") {
    return (
      interval.start.zone.offset(interval.start.ts) !== interval.start.zone.offset(interval.end.ts)
    );
  }
  const endOffset = interval.start.zone.equals(interval.end.zone)
    ? interval.end.offset
    : interval.start.zone.offset(interval.end.ts);
  return interval.start.offset !== endOffset;
}

function stringifyTokens(splits, tokenToString) {
  let s = "";
  for (const token of splits) {
    if (token.literal) {
      s += token.val;
    } else {
      s += tokenToString(token.val);
    }
  }
  return s;
}

const DURATION_ROUNDING_OPTS = [
  "minimumFractionDigits",
  "maximumFractionDigits",
  "minimumSignificantDigits",
  "maximumSignificantDigits",
  "roundingIncrement",
  "roundingMode",
  "roundingPriority",
];

const roundingINFCache = new Map();

function roundDurationUnit(val, opts) {
  const nfOpts = { useGrouping: false };
  let cacheable = true;
  let cacheKey = "";
  for (let i = 0; i < DURATION_ROUNDING_OPTS.length; i++) {
    const key = DURATION_ROUNDING_OPTS[i];
    const v = opts[key];
    if (v !== undefined) {
      nfOpts[key] = v;
      if (cacheable) {
        if (typeof v === "string") {
          cacheKey += `${i}:s:${v.length}:${v};`;
        } else if (typeof v === "number" && Number.isFinite(v)) {
          cacheKey += `${i}:n:${v};`;
        } else {
          cacheable = false;
        }
      }
    }
  }
  let nf;
  if (cacheable) {
    nf = roundingINFCache.get(cacheKey);
    if (nf === undefined) {
      nf = new Intl.NumberFormat("en-US", nfOpts);
      if (roundingINFCache.size >= 100) {
        roundingINFCache.clear();
      }
      roundingINFCache.set(cacheKey, nf);
    }
  } else {
    nf = new Intl.NumberFormat("en-US", nfOpts);
  }
  return Number(nf.format(val));
}

function hasDurationRoundingOpts(opts) {
  for (let i = 0; i < DURATION_ROUNDING_OPTS.length; i++) {
    if (opts[DURATION_ROUNDING_OPTS[i]] !== undefined) {
      return true;
    }
  }
  return false;
}

function carryRoundedDuration(collapsed, opts, invertLargest) {
  if (opts.forceSimple) {
    return collapsed;
  }
  const units = Object.keys(collapsed.values);
  if (units.length <= 1) {
    return collapsed;
  }
  const hasRoundingOpts = hasDurationRoundingOpts(opts);
  const checkIntermediate =
    opts.maximumSignificantDigits !== undefined || opts.roundingIncrement !== undefined;
  const minIdx = checkIntermediate ? 1 : units.length - 1;
  const inversionFactor = collapsed < 0 ? invertLargest : 1;
  let current = collapsed;

  for (let idx = units.length - 1; idx >= minIdx; idx--) {
    const unit = units[idx];
    const val = current.get(unit);
    if (val === 0 || !Number.isFinite(val)) {
      continue;
    }
    const rawDisplayVal = val * inversionFactor;
    const displayVal = opts.floor ? Math.floor(rawDisplayVal) : rawDisplayVal;
    const roundedDisplay =
      opts.floor && !hasRoundingOpts ? displayVal : roundDurationUnit(displayVal, opts);
    const roundedVal = roundedDisplay * inversionFactor;
    if (!Number.isFinite(roundedVal) || Math.abs(roundedVal) <= Math.abs(val)) {
      continue;
    }
    const candidate = current.set({ [unit]: roundedVal }).shiftTo(...units);
    let changedIdx = -1;
    for (let i = 0; i < idx; i++) {
      if (!Object.is(candidate.get(units[i]), current.get(units[i]))) {
        changedIdx = i;
        break;
      }
    }
    if (changedIdx === -1) {
      continue;
    }
    const carriedVal = candidate.get(units[changedIdx]);
    if (!Number.isFinite(carriedVal)) {
      continue;
    }
    const carried = { [units[changedIdx]]: carriedVal };
    for (let i = changedIdx + 1; i < units.length; i++) {
      carried[units[i]] = 0;
    }
    current = current.set(carried);
  }

  return current;
}

const macroTokenToFormatOpts = {
  D: Formats.DATE_SHORT,
  DD: Formats.DATE_MED,
  DDD: Formats.DATE_FULL,
  DDDD: Formats.DATE_HUGE,
  t: Formats.TIME_SIMPLE,
  tt: Formats.TIME_WITH_SECONDS,
  ttt: Formats.TIME_WITH_SHORT_OFFSET,
  tttt: Formats.TIME_WITH_LONG_OFFSET,
  T: Formats.TIME_24_SIMPLE,
  TT: Formats.TIME_24_WITH_SECONDS,
  TTT: Formats.TIME_24_WITH_SHORT_OFFSET,
  TTTT: Formats.TIME_24_WITH_LONG_OFFSET,
  f: Formats.DATETIME_SHORT,
  ff: Formats.DATETIME_MED,
  fff: Formats.DATETIME_FULL,
  ffff: Formats.DATETIME_HUGE,
  F: Formats.DATETIME_SHORT_WITH_SECONDS,
  FF: Formats.DATETIME_MED_WITH_SECONDS,
  FFF: Formats.DATETIME_FULL_WITH_SECONDS,
  FFFF: Formats.DATETIME_HUGE_WITH_SECONDS,
};

/**
 * @private
 */

export default class Formatter {
  static create(locale, opts = {}) {
    return new Formatter(locale, opts);
  }

  static resetCache() {
    rangeSeparatorCache.clear();
    roundingINFCache.clear();
  }

  static parseFormat(fmt) {
    // white-space is always considered a literal in user-provided formats
    // the " " token has a special meaning (see unitForToken)

    let current = null,
      currentFull = "",
      bracketed = false;
    const splits = [];
    for (let i = 0; i < fmt.length; i++) {
      const c = fmt.charAt(i);
      if (c === "'") {
        // turn '' into a literal single quote both inside and outside quoted literals
        if (fmt.charAt(i + 1) === "'") {
          if (bracketed) {
            currentFull += "'";
          } else {
            if (currentFull.length > 0) {
              splits.push({ literal: /^\s+$/.test(currentFull), val: currentFull });
            }
            splits.push({ literal: true, val: "'" });
            current = null;
            currentFull = "";
          }
          i++;
        } else {
          if (currentFull.length > 0) {
            splits.push({
              literal: bracketed || /^\s+$/.test(currentFull),
              val: currentFull,
            });
          }
          current = null;
          currentFull = "";
          bracketed = !bracketed;
        }
      } else if (bracketed) {
        currentFull += c;
      } else if (c === current) {
        currentFull += c;
      } else {
        if (currentFull.length > 0) {
          splits.push({ literal: /^\s+$/.test(currentFull), val: currentFull });
        }
        currentFull = c;
        current = c;
      }
    }

    if (currentFull.length > 0) {
      splits.push({ literal: bracketed || /^\s+$/.test(currentFull), val: currentFull });
    }

    return splits;
  }

  static macroTokenToFormatOpts(token) {
    return macroTokenToFormatOpts[token];
  }

  constructor(locale, formatOpts) {
    this.opts = formatOpts;
    this.loc = locale;
    this.systemLoc = null;
  }

  formatWithSystemDefault(dt, opts) {
    if (this.systemLoc === null) {
      this.systemLoc = this.loc.redefaultToSystem();
    }
    const df = this.systemLoc.dtFormatter(dt, { ...this.opts, ...opts });
    return df.format();
  }

  dtFormatter(dt, opts = {}) {
    return this.loc.dtFormatter(dt, { ...this.opts, ...opts });
  }

  formatDateTime(dt, opts) {
    return this.dtFormatter(resolveIntlDateTime(dt), opts).format();
  }

  formatDateTimeParts(dt, opts) {
    return this.dtFormatter(resolveIntlDateTime(dt), opts).formatToParts();
  }

  formatInterval(interval, opts) {
    const df = this.dtFormatter(interval.start, opts);
    const startDate = interval.start.toJSDate();
    const endDate = interval.end.toJSDate();
    const explicitTimeZone = (opts && opts.timeZone) || (this.opts && this.opts.timeZone);
    if (
      !interval.isEmpty() &&
      !df.originalZone &&
      typeof df.dtf.formatRangeToParts === "function" &&
      hasDifferentFormatOffset(interval, explicitTimeZone)
    ) {
      const parts = df.dtf.formatRangeToParts(startDate, endDate);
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
      let resolved;
      let needsSplit = false;
      if (!hasEndRange) {
        resolved = df.dtf.resolvedOptions();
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
      if (!needsSplit && !(hasStartTz && hasEndTz)) {
        let shouldCheckTz = hasSharedTz || hasStartTz || hasEndTz;
        if (!shouldCheckTz) {
          resolved = resolved || df.dtf.resolvedOptions();
          shouldCheckTz = Boolean(
            resolved.timeZoneName || resolved.timeStyle === "full" || resolved.timeStyle === "long"
          );
        }
        if (shouldCheckTz) {
          const startTz = extractTimeZoneNamePart(df.dtf, startDate);
          const endTz = extractTimeZoneNamePart(df.dtf, endDate);
          if (startTz !== null && endTz !== null && startTz !== endTz) {
            needsSplit = true;
          }
        }
      }
      if (needsSplit) {
        resolved = resolved || df.dtf.resolvedOptions();
        let promotedOpts = null;
        let singleUnits = null;
        if (!resolved.dateStyle && !resolved.timeStyle) {
          for (let i = 0; i < parts.length; i++) {
            const type = parts[i].type;
            const unit = type === "relatedYear" || type === "yearName" ? "year" : type;
            if (
              (unit === "year" || unit === "month" || unit === "day") &&
              !(opts && opts[unit]) &&
              !(this.opts && this.opts[unit])
            ) {
              if (typeof df.dtf.formatToParts === "function") {
                if (singleUnits === null) {
                  singleUnits = new Set();
                  const sp = df.dtf.formatToParts(startDate);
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
          ? this.dtFormatter(interval.start, { ...opts, ...promotedOpts }).dtf
          : df.dtf;
        const sep = getLocaleRangeSeparator(resolved.locale);
        return `${splitDtf.format(startDate)}${sep}${splitDtf.format(endDate)}`;
      }
      return parts.map((p) => p.value).join("");
    }
    return df.formatRange(interval.start, interval.end, getLocaleRangeSeparator);
  }

  resolvedOptions(dt, opts) {
    return this.dtFormatter(dt, opts).resolvedOptions();
  }

  num(n, p = 0, signDisplay = undefined) {
    // we get some perf out of doing this here, annoyingly
    if (this.opts.forceSimple) {
      return padStart(n, p);
    }

    const opts = { ...this.opts };

    if (p > 0) {
      opts.padTo = p;
    }
    if (signDisplay) {
      opts.signDisplay = signDisplay;
    }

    return this.loc.numberFormatter(opts).format(n);
  }

  formatDateTimeFromString(dt, fmt) {
    let localWeekData = null;
    let intlDt = null;
    const getIntlDt = () => {
        if (intlDt === null) {
          intlDt = resolveIntlDateTime(dt);
        }
        return intlDt;
      },
      knownEnglish = this.loc.listingMode() === "en",
      useDateTimeFormatter =
        this.loc.outputCalendar &&
        this.loc.explicitOutputCalendar !== false &&
        this.loc.outputCalendar !== "gregory",
      intlLower = this.loc.intl.toLowerCase(),
      isJapanese = intlLower === "ja" || intlLower.startsWith("ja-"),
      string = (opts, extract) => this.loc.extract(getIntlDt(), opts, extract),
      formatOffset = (opts) => {
        if (dt.isOffsetFixed && dt.offset === 0 && opts.allowZ) {
          return "Z";
        }
        if (!dt.isValid) {
          return "";
        }
        if (isDefaultSystemFormatOffset(dt.zone)) {
          return formatOffsetValue(dt.o, opts.format);
        }

        return dt.zone.formatOffset(dt.ts, opts.format);
      },
      formatOffsetName = (format) => {
        const locale = this.loc.offsetNameLocale();
        if (isDefaultSystemOffsetName(dt.zone)) {
          const target = getIntlDt();
          if (target !== dt) {
            return target.zone.offsetName(dt.ts, { format, locale });
          }
        }
        return dt.zone.offsetName(dt.ts, { format, locale });
      },
      meridiem = () =>
        knownEnglish
          ? English.meridiemForDateTime(dt)
          : string({ hour: "numeric", hourCycle: "h12" }, "dayperiod"),
      month = (length, standalone) =>
        knownEnglish
          ? English.monthForDateTime(dt, length)
          : isJapanese && (length === "short" || length === "long")
          ? this.loc.dtFormatter(getIntlDt(), { month: length }).format()
          : useDateTimeFormatter
          ? string(standalone ? { month: length } : { month: length, day: "numeric" }, "month")
          : this.loc.extractWithIntl(
              getIntlDt(),
              this.loc.gregorianIntl(),
              standalone ? { month: length } : { month: length, day: "numeric" },
              "month"
            ),
      weekday = (length, standalone) =>
        knownEnglish
          ? English.weekdayForDateTime(dt, length)
          : string(
              standalone
                ? { weekday: length }
                : { weekday: length, year: "numeric", month: "long", day: "numeric" },
              "weekday"
            ),
      maybeMacro = (token) => {
        const formatOpts = Formatter.macroTokenToFormatOpts(token);
        if (formatOpts) {
          return this.formatWithSystemDefault(getIntlDt(), formatOpts);
        } else {
          return token;
        }
      },
      era = (length) =>
        knownEnglish
          ? English.eraForDateTime(dt, length)
          : useDateTimeFormatter
          ? string({ era: length }, "era") || ""
          : this.loc.extractWithIntl(
              getIntlDt(),
              this.loc.gregorianIntl(),
              { era: length },
              "era"
            ) || "",
      localWeek = () => {
        if (localWeekData === null) {
          localWeekData = dt.isValid
            ? gregorianToWeek(dt.c, this.loc.getMinDaysInFirstWeek(), this.loc.getStartOfWeek())
            : { weekYear: NaN, weekNumber: NaN };
        }
        return localWeekData;
      },
      tokenToString = (token) => {
        // Where possible: https://cldr.unicode.org/translation/date-time/date-time-symbols
        switch (token) {
          // ms
          case "S":
            return this.num(dt.millisecond);
          case "u":
          // falls through
          case "SSS":
            return this.num(dt.millisecond, 3);
          // seconds
          case "s":
            return this.num(dt.second);
          case "ss":
            return this.num(dt.second, 2);
          // fractional seconds
          case "uu":
            return this.num(Math.floor(dt.millisecond / 10), 2);
          case "uuu":
            return this.num(Math.floor(dt.millisecond / 100));
          // minutes
          case "m":
            return this.num(dt.minute);
          case "mm":
            return this.num(dt.minute, 2);
          // hours
          case "h":
            return this.num(dt.hour % 12 === 0 ? 12 : dt.hour % 12);
          case "hh":
            return this.num(dt.hour % 12 === 0 ? 12 : dt.hour % 12, 2);
          case "H":
            return this.num(dt.hour);
          case "HH":
            return this.num(dt.hour, 2);
          // offset
          case "Z":
            // like +6
            return formatOffset({ format: "narrow", allowZ: this.opts.allowZ });
          case "ZZ":
            // like +06:00
            return formatOffset({ format: "short", allowZ: this.opts.allowZ });
          case "ZZZ":
            // like +0600
            return formatOffset({ format: "techie", allowZ: this.opts.allowZ });
          case "ZZZZ":
            // like EST
            return formatOffsetName("short");
          case "ZZZZZ":
            // like Eastern Standard Time
            return formatOffsetName("long");
          // zone
          case "z":
            // like America/New_York
            return isDefaultSystemZoneName(dt.zone) ? getIntlDt().zoneName : dt.zoneName;
          // meridiems
          case "a":
            return meridiem();
          // dates
          case "d":
            return useDateTimeFormatter ? string({ day: "numeric" }, "day") : this.num(dt.day);
          case "dd":
            return useDateTimeFormatter ? string({ day: "2-digit" }, "day") : this.num(dt.day, 2);
          // weekdays - standalone
          case "c":
            // like 1
            return this.num(dt.weekday);
          case "ccc":
            // like 'Tues'
            return weekday("short", true);
          case "cccc":
            // like 'Tuesday'
            return weekday("long", true);
          case "ccccc":
            // like 'T'
            return weekday("narrow", true);
          // weekdays - format
          case "E":
            // like 1
            return this.num(dt.weekday);
          case "EEE":
            // like 'Tues'
            return weekday("short", false);
          case "EEEE":
            // like 'Tuesday'
            return weekday("long", false);
          case "EEEEE":
            // like 'T'
            return weekday("narrow", false);
          // months - standalone
          case "L":
            // like 1
            return useDateTimeFormatter
              ? string({ month: "numeric" }, "month")
              : this.num(dt.month);
          case "LL":
            // like 01, doesn't seem to work
            return useDateTimeFormatter
              ? string({ month: "2-digit" }, "month")
              : this.num(dt.month, 2);
          case "LLL":
            // like Jan
            return month("short", true);
          case "LLLL":
            // like January
            return month("long", true);
          case "LLLLL":
            // like J
            return month("narrow", true);
          // months - format
          case "M":
            // like 1
            return useDateTimeFormatter
              ? string({ month: "numeric", day: "numeric" }, "month")
              : this.num(dt.month);
          case "MM":
            // like 01
            return useDateTimeFormatter
              ? string({ month: "2-digit", day: "numeric" }, "month")
              : this.num(dt.month, 2);
          case "MMM":
            // like Jan
            return month("short", false);
          case "MMMM":
            // like January
            return month("long", false);
          case "MMMMM":
            // like J
            return month("narrow", false);
          // years
          case "y":
            // like 2014
            return useDateTimeFormatter ? string({ year: "numeric" }, "year") : this.num(dt.year);
          case "yy":
            // like 14
            return useDateTimeFormatter
              ? string({ year: "2-digit" }, "year")
              : this.num(dt.year.toString().slice(-2), 2);
          case "yyyy":
            // like 0012
            return useDateTimeFormatter
              ? string({ year: "numeric" }, "year")
              : this.num(dt.year, 4);
          case "yyyyyy":
            // like 000012
            return useDateTimeFormatter
              ? string({ year: "numeric" }, "year")
              : this.num(dt.year, 6);
          // eras
          case "G":
            // like AD
            return era("short");
          case "GG":
            // like Anno Domini
            return era("long");
          case "GGGGG":
            return era("narrow");
          case "kk":
            return this.num(dt.weekYear.toString().slice(-2), 2);
          case "kkkk":
            return this.num(dt.weekYear, 4);
          case "W":
            return this.num(dt.weekNumber);
          case "WW":
            return this.num(dt.weekNumber, 2);
          case "n":
            return this.num(localWeek().weekNumber);
          case "nn":
            return this.num(localWeek().weekNumber, 2);
          case "ii":
            return this.num(localWeek().weekYear.toString().slice(-2), 2);
          case "iiii":
            return this.num(localWeek().weekYear, 4);
          case "o":
            return this.num(dt.ordinal);
          case "ooo":
            return this.num(dt.ordinal, 3);
          case "q":
            // like 1
            return this.num(dt.quarter);
          case "qq":
            // like 01
            return this.num(dt.quarter, 2);
          case "X":
            return this.num(Math.floor(dt.ts / 1000));
          case "x":
            return this.num(dt.ts);
          default:
            return maybeMacro(token);
        }
      };

    return stringifyTokens(Formatter.parseFormat(fmt), tokenToString);
  }

  formatDurationFromString(dur, fmt) {
    const invertLargest = this.opts.signMode === "negativeLargestOnly" ? -1 : 1;
    const tokenToField = (token) => {
        switch (token[0]) {
          case "S":
            return "milliseconds";
          case "s":
            return "seconds";
          case "m":
            return "minutes";
          case "h":
            return "hours";
          case "d":
            return "days";
          case "w":
            return "weeks";
          case "M":
            return "months";
          case "y":
            return "years";
          default:
            return null;
        }
      },
      tokenToString = (lildur, info) => (token) => {
        const mapped = tokenToField(token);
        if (mapped) {
          const inversionFactor =
            info.isNegativeDuration && mapped !== info.largestUnit ? invertLargest : 1;
          let signDisplay;
          if (this.opts.signMode === "negativeLargestOnly" && mapped !== info.largestUnit) {
            signDisplay = "never";
          } else if (this.opts.signMode === "all") {
            signDisplay = "always";
          } else {
            // "auto" and "negative" are the same, but "auto" has better support
            signDisplay = "auto";
          }
          let value = lildur.get(mapped) * inversionFactor;
          // Preserve the negative sign on zero-valued units of a negative duration:
          // - in "negativeLargestOnly", on the largest unit so the sign is not dropped;
          // - in "all", on every zero unit so signDisplay "always" emits "-" instead of "+".
          if (
            info.isNegativeDuration &&
            value === 0 &&
            (this.opts.signMode === "all" ||
              (this.opts.signMode === "negativeLargestOnly" && mapped === info.largestUnit))
          ) {
            value = -0;
          }
          return this.num(value, token.length, signDisplay);
        } else {
          return token;
        }
      },
      tokens = Formatter.parseFormat(fmt),
      realTokens = tokens.reduce(
        (found, { literal, val }) => (literal ? found : found.concat(val)),
        []
      ),
      fieldTokens = realTokens.map(tokenToField).filter((t) => t),
      rawCollapsed = dur.shiftTo(...fieldTokens),
      collapsed =
        fieldTokens.length > 1
          ? carryRoundedDuration(rawCollapsed, this.opts, invertLargest)
          : rawCollapsed,
      durationInfo = {
        isNegativeDuration: collapsed < 0,
        // this relies on "collapsed" being based on "shiftTo", which builds up the object
        // in order
        largestUnit: Object.keys(collapsed.values)[0],
      };
    return stringifyTokens(tokens, tokenToString(collapsed, durationInfo));
  }
}
