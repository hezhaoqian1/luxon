import {
  hasLocaleWeekInfo,
  hasOwnProperty,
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
const STANDARD_OBJECT_PROTO_NAMES = new Set([
  "constructor",
  "__defineGetter__",
  "__defineSetter__",
  "hasOwnProperty",
  "__lookupGetter__",
  "__lookupSetter__",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toString",
  "valueOf",
  "__proto__",
  "toLocaleString",
]);

function hasNonStandardObjectProtoProps() {
  const protoNames = Object.getOwnPropertyNames(Object.prototype);
  for (let i = 0; i < protoNames.length; i++) {
    if (!STANDARD_OBJECT_PROTO_NAMES.has(protoNames[i])) {
      return true;
    }
  }
  return false;
}

function extractCacheableIntlOpts(locString, opts) {
  if (typeof locString !== "string") {
    return null;
  }
  if ("toJSON" in Object.prototype || "toJSON" in Array.prototype) {
    return null;
  }
  if (opts === undefined) {
    return hasNonStandardObjectProtoProps() ? null : Object.create(null);
  }
  if (opts === null || typeof opts !== "object") {
    return null;
  }
  const proto = Object.getPrototypeOf(opts);
  if (proto !== Object.prototype && proto !== null) {
    return null;
  }
  if (proto === Object.prototype && hasNonStandardObjectProtoProps()) {
    return null;
  }
  for (const k in opts) {
    if (!hasOwnProperty(opts, k)) {
      return null;
    }
  }
  const names = Object.getOwnPropertyNames(opts);
  const plainOpts = Object.create(null);
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (name === "__proto__") {
      return null;
    }
    const desc = Object.getOwnPropertyDescriptor(opts, name);
    if (!desc || !desc.enumerable || !hasOwnProperty(desc, "value")) {
      return null;
    }
    const v = opts[name];
    if (!Object.is(v, desc.value)) {
      return null;
    }
    const t = typeof v;
    if (
      v !== null &&
      t !== "undefined" &&
      t !== "string" &&
      t !== "boolean" &&
      !(t === "number" && Number.isFinite(v))
    ) {
      return null;
    }
    plainOpts[name] = v;
  }
  return plainOpts;
}

const intlLFCache = new Map();
function getCachedLF(locString, opts = {}) {
  if (opts === null || (typeof opts !== "object" && typeof opts !== "function")) {
    return new Intl.ListFormat(locString, opts);
  }
  const lfOpts = Object.create(null);
  const { localeMatcher, type, style } = opts;
  if (localeMatcher !== undefined) lfOpts.localeMatcher = localeMatcher;
  if (type !== undefined) lfOpts.type = type;
  if (style !== undefined) lfOpts.style = style;
  const plainOpts = extractCacheableIntlOpts(locString, lfOpts);
  if (plainOpts === null) {
    return new Intl.ListFormat(locString, lfOpts);
  }
  const key = JSON.stringify([locString, plainOpts]);
  let lf = intlLFCache.get(key);
  if (lf === undefined) {
    lf = new Intl.ListFormat(locString, plainOpts);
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
  const janTimeString = JAN_REF_DATE.toTimeString();
  const julTimeString = JUL_REF_DATE.toTimeString();
  if (
    cachedSystemTZ === null ||
    envTZ !== cachedEnvTZ ||
    janOffset !== cachedJanOffset ||
    julOffset !== cachedJulOffset ||
    janTimeString !== cachedJanTimeString ||
    julTimeString !== cachedJulTimeString
  ) {
    const resolved = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    cachedSystemTZ =
      resolved && resolved !== "Etc/Unknown"
        ? JSON.stringify([resolved, janOffset, julOffset, janTimeString, julTimeString])
        : JSON.stringify([
            resolved || "",
            envTZ === undefined ? null : envTZ,
            janOffset,
            julOffset,
            janTimeString,
            julTimeString,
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
function getCachedDTF(locString, opts) {
  const plainOpts = extractCacheableIntlOpts(locString, opts);
  if (plainOpts === null) {
    return new Intl.DateTimeFormat(locString, opts);
  }
  const key =
    plainOpts.timeZone !== undefined
      ? JSON.stringify([locString, plainOpts])
      : JSON.stringify([locString, plainOpts, getSystemTimeZoneKey()]);
  let dtf = intlDTCache.get(key);
  if (dtf === undefined) {
    dtf = new Intl.DateTimeFormat(locString, plainOpts);
    if (intlDTCache.size >= MAX_INTL_CACHE_SIZE) {
      intlDTCache.clear();
    }
    intlDTCache.set(key, dtf);
  }
  return dtf;
}

const intlNumCache = new Map();
function getCachedINF(locString, opts = {}) {
  const plainOpts = extractCacheableIntlOpts(locString, opts);
  if (plainOpts === null) {
    return new Intl.NumberFormat(locString, opts);
  }
  const key = JSON.stringify([locString, plainOpts]);
  let inf = intlNumCache.get(key);
  if (inf === undefined) {
    inf = new Intl.NumberFormat(locString, plainOpts);
    if (intlNumCache.size >= MAX_INTL_CACHE_SIZE) {
      intlNumCache.clear();
    }
    intlNumCache.set(key, inf);
  }
  return inf;
}

const intlRelCache = new Map();
function getCachedRTF(locString, opts = {}) {
  if (opts === null || (typeof opts !== "object" && typeof opts !== "function")) {
    return new Intl.RelativeTimeFormat(locString, opts);
  }
  const rtfOpts = Object.create(null);
  const { localeMatcher, numeric, style } = opts;
  if (localeMatcher !== undefined) rtfOpts.localeMatcher = localeMatcher;
  if (numeric !== undefined) rtfOpts.numeric = numeric;
  if (style !== undefined) rtfOpts.style = style;
  const plainOpts = extractCacheableIntlOpts(locString, rtfOpts);
  if (plainOpts === null) {
    return new Intl.RelativeTimeFormat(locString, rtfOpts);
  }
  const key = JSON.stringify([locString, plainOpts]);
  let inf = intlRelCache.get(key);
  if (inf === undefined) {
    inf = new Intl.RelativeTimeFormat(locString, plainOpts);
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
    opts = new Intl.DateTimeFormat(locString).resolvedOptions();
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
    data = hasOwnProperty(Intl.Locale.prototype, "getWeekInfo")
      ? locale.getWeekInfo()
      : locale.weekInfo;
    // minimalDays was removed from WeekInfo: https://github.com/tc39/proposal-intl-locale-info/issues/86
    if (!hasOwnProperty(data, "minimalDays")) {
      data = { ...fallbackWeekSettings, ...data };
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
      options = getCachedDTF(localeStr).resolvedOptions();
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
  if (!localeStr) {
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

function mapMonths(f) {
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
      if (opts.padTo > 0) intlOpts.minimumIntegerDigits = opts.padTo;
      this.inf = getCachedINF(intl, intlOpts);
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

    const intlOpts =
      this.opts && Object.getPrototypeOf(this.opts) === null
        ? Object.assign(Object.create(null), this.opts)
        : { ...this.opts };
    intlOpts.timeZone = intlOpts.timeZone || z;
    this.dtf = getCachedDTF(intl, intlOpts);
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
            locale: this.locale,
            format,
          });
          return {
            ...part,
            value: offsetName,
          };
        } else {
          return part;
        }
      });
    }
    return parts;
  }

  resolvedOptions() {
    return this.dtf.resolvedOptions();
  }
}

/**
 * @private
 */
class PolyRelFormatter {
  constructor(intl, isEnglish, opts = {}) {
    const { localeMatcher, numeric, style } = opts;
    const rtfOpts = Object.create(null);
    if (localeMatcher !== undefined) rtfOpts.localeMatcher = localeMatcher;
    if (numeric !== undefined) rtfOpts.numeric = numeric;
    if (style !== undefined) rtfOpts.style = style;
    this.opts = { style: "long", ...rtfOpts };
    if (!isEnglish && hasRelative()) {
      this.rtf = getCachedRTF(intl, rtfOpts);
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
    const numberingSystemR = numberingSystem || Settings.defaultNumberingSystem;
    const outputCalendarR = outputCalendar || Settings.defaultOutputCalendar;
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
    this.weekSettings = weekSettings;
    this.intl = intlConfigString(this.locale, this.numberingSystem, this.outputCalendar);

    this.weekdaysCache = { format: Object.create(null), standalone: Object.create(null) };
    this.monthsCache = { format: Object.create(null), standalone: Object.create(null) };
    this.meridiemCache = null;
    this.eraCache = Object.create(null);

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
    if (!alts || Object.getOwnPropertyNames(alts).length === 0) {
      return this;
    } else {
      const localeChanging = Boolean(alts.locale || (alts.defaultToEN && !this.specifiedLocale));
      const keepNs = !localeChanging || this.explicitNumberingSystem;
      const numberingSystem = alts.numberingSystem || (keepNs ? this.numberingSystem : null);
      const explicitNs = alts.numberingSystem
        ? true
        : keepNs && this.numberingSystem
        ? this.explicitNumberingSystem
        : undefined;
      const keepCal = !localeChanging || this.explicitOutputCalendar;
      const outputCalendar = alts.outputCalendar || (keepCal ? this.outputCalendar : null);
      const explicitCal = alts.outputCalendar
        ? true
        : keepCal && this.outputCalendar
        ? this.explicitOutputCalendar
        : undefined;
      return Locale.create(
        alts.locale || this.specifiedLocale,
        numberingSystem,
        outputCalendar,
        validateWeekSettings(alts.weekSettings) || this.weekSettings,
        alts.defaultToEN || false,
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

  months(length, format = false) {
    return listStuff(this, length, English.months, () => {
      // Workaround for "ja" locale: formatToParts does not label all parts of the month
      // as "month" and for this locale there is no difference between "format" and "non-format".
      // As such, just use format() instead of formatToParts() and take the whole string
      const intlLower = this.intl.toLowerCase();
      const monthSpecialCase = intlLower === "ja" || intlLower.startsWith("ja-");
      format &= !monthSpecialCase;
      const intl = Object.assign(
          Object.create(null),
          format ? { month: length, day: "numeric" } : { month: length }
        ),
        formatStr = format ? "format" : "standalone";
      if (!this.monthsCache[formatStr][length]) {
        const mapper = !monthSpecialCase
          ? (dt) => this.extract(dt, intl, "month")
          : (dt) => this.dtFormatter(dt, intl).format();
        this.monthsCache[formatStr][length] = mapMonths(mapper);
      }
      return this.monthsCache[formatStr][length];
    });
  }

  weekdays(length, format = false) {
    return listStuff(this, length, English.weekdays, () => {
      const intl = Object.assign(
          Object.create(null),
          format
            ? { weekday: length, year: "numeric", month: "long", day: "numeric" }
            : { weekday: length }
        ),
        formatStr = format ? "format" : "standalone";
      if (!this.weekdaysCache[formatStr][length]) {
        this.weekdaysCache[formatStr][length] = mapWeekdays((dt) =>
          this.extract(dt, intl, "weekday")
        );
      }
      return this.weekdaysCache[formatStr][length];
    });
  }

  meridiems() {
    return listStuff(
      this,
      undefined,
      () => English.meridiems,
      () => {
        // In theory there could be aribitrary day periods. We're gonna assume there are exactly two
        // for AM and PM. This is probably wrong, but it's makes parsing way easier.
        if (!this.meridiemCache) {
          const intl = Object.assign(Object.create(null), { hour: "numeric", hourCycle: "h12" });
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
      const intl = Object.assign(Object.create(null), { era: length });

      // This is problematic. Different calendars are going to define eras totally differently. What I need is the minimum set of dates
      // to definitely enumerate them.
      if (!this.eraCache[length]) {
        this.eraCache[length] = [DateTime.utc(-40, 1, 1), DateTime.utc(2017, 1, 1)].map((dt) =>
          this.extract(dt, intl, "era")
        );
      }

      return this.eraCache[length];
    });
  }

  extract(dt, intlOpts, field) {
    const df = this.dtFormatter(dt, intlOpts),
      results = df.formatToParts(),
      matching = results.find((m) => m.type.toLowerCase() === field);
    return matching ? matching.value : null;
  }

  numberFormatter(opts = {}) {
    // this forcesimple option is never used (the only caller short-circuits on it, but it seems safer to leave)
    // (in contrast, the rest of the condition is used heavily)
    return new PolyNumberFormatter(this.intl, opts.forceSimple || this.fastNumbers, opts);
  }

  dtFormatter(dt, intlOpts = {}) {
    return new PolyDateFormatter(dt, this.intl, intlOpts, this.locale);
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
      this.outputCalendar === other.outputCalendar
    );
  }

  toString() {
    return `Locale(${this.locale}, ${this.numberingSystem}, ${this.outputCalendar})`;
  }
}
