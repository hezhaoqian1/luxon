import { daysFromCivil, formatOffset, parseZoneInfo, isUndefined } from "../impl/util.js";
import { registerBuiltinIanaZone } from "../impl/subdayCount.js";
import Zone from "../zone.js";

const dtfCache = new Map();
function makeDTF(zoneName) {
  const cacheKey = typeof zoneName === "string" ? zoneName.toLowerCase() : zoneName;
  let dtf = dtfCache.get(cacheKey);
  if (dtf === undefined) {
    dtf = new Intl.DateTimeFormat("en-US", {
      hour12: false,
      timeZone: zoneName,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      era: "short",
    });
    dtfCache.set(cacheKey, dtf);
  }
  return dtf;
}

const typeToPos = {
  year: 0,
  month: 1,
  day: 2,
  era: 3,
  hour: 4,
  minute: 5,
  second: 6,
};

function hackyOffset(dtf, date) {
  const formatted = dtf.format(date).replace(/\u200E/g, ""),
    parsed = /(\d+)\/(\d+)\/(\d+) (AD|BC),? (\d+):(\d+):(\d+)/.exec(formatted),
    [, fMonth, fDay, fYear, fadOrBc, fHour, fMinute, fSecond] = parsed;
  return [
    parseInt(fYear, 10),
    parseInt(fMonth, 10),
    parseInt(fDay, 10),
    fadOrBc,
    parseInt(fHour, 10),
    parseInt(fMinute, 10),
    parseInt(fSecond, 10),
  ];
}

function partsOffset(dtf, date) {
  const formatted = dtf.formatToParts(date);
  const filled = [];
  for (let i = 0; i < formatted.length; i++) {
    const { type, value } = formatted[i];
    const pos = typeToPos[type];

    if (type === "era") {
      filled[pos] = value;
    } else if (!isUndefined(pos)) {
      filled[pos] = parseInt(value, 10);
    }
  }
  return filled;
}

const MAX_IANA_ZONE_CACHE_SIZE = 1024;
const MAX_INVALID_IANA_ZONE_CACHE_SIZE = 500;
const ianaZoneCache = new Map();
const invalidIanaZoneCache = new Map();
/**
 * A zone identified by an IANA identifier, like America/New_York
 * @implements {Zone}
 */
export default class IANAZone extends Zone {
  /**
   * @param {string} name - Zone name
   * @return {IANAZone}
   */
  static create(name) {
    let zone = ianaZoneCache.get(name);
    if (zone !== undefined) {
      return zone;
    }
    zone = invalidIanaZoneCache.get(name);
    if (zone !== undefined) {
      return zone;
    }
    zone = new IANAZone(name);
    if (zone.valid) {
      const hasCanonicalAlias = zone.zoneName !== name;
      let canonicalCached = false;
      if (hasCanonicalAlias) {
        const canonical = ianaZoneCache.get(zone.zoneName);
        if (canonical !== undefined) {
          zone = canonical;
          canonicalCached = true;
        }
      }
      const entriesToAdd = hasCanonicalAlias && !canonicalCached ? 2 : 1;
      if (ianaZoneCache.size + entriesToAdd > MAX_IANA_ZONE_CACHE_SIZE) {
        ianaZoneCache.clear();
        canonicalCached = false;
      }
      if (hasCanonicalAlias && !canonicalCached) {
        ianaZoneCache.set(zone.zoneName, zone);
      }
      ianaZoneCache.set(name, zone);
    } else {
      if (invalidIanaZoneCache.size >= MAX_INVALID_IANA_ZONE_CACHE_SIZE) {
        invalidIanaZoneCache.clear();
      }
      invalidIanaZoneCache.set(name, zone);
    }
    return zone;
  }

  /**
   * Reset local caches. Should only be necessary in testing scenarios.
   * @return {void}
   */
  static resetCache() {
    ianaZoneCache.clear();
    invalidIanaZoneCache.clear();
    dtfCache.clear();
  }

  /**
   * Returns whether the provided string is a valid specifier. This only checks the string's format, not that the specifier identifies a known zone; see isValidZone for that.
   * @param {string} s - The string to check validity on
   * @example IANAZone.isValidSpecifier("America/New_York") //=> true
   * @example IANAZone.isValidSpecifier("Sport~~blorp") //=> false
   * @deprecated For backward compatibility, this forwards to isValidZone, better use `isValidZone()` directly instead.
   * @return {boolean}
   */
  static isValidSpecifier(s) {
    return this.isValidZone(s);
  }

  /**
   * Returns whether the provided string identifies a real zone
   * @param {string} zone - The string to check
   * @example IANAZone.isValidZone("America/New_York") //=> true
   * @example IANAZone.isValidZone("Fantasia/Castle") //=> false
   * @example IANAZone.isValidZone("Sport~~blorp") //=> false
   * @return {boolean}
   */
  static isValidZone(zone) {
    return IANAZone.normalizeZone(zone) != null;
  }

  /**
   * Normalize the name of the provided IANA zone or return null
   * if it is not a valid IANA zone.
   * @param {string} zone - The string to normalize
   * @example IANAZone.normalizeZone("America/New_York") //=> "America/New_York"
   * @example IANAZone.normalizeZone("america/NEw_York") //=> "America/New_York"
   * @example IANAZone.normalizeZone("EST5EDT") //=> "America/New_York"
   * @example IANAZone.normalizeZone("Fantasia/Castle") //=> null
   * @example IANAZone.normalizeZone("Sport~~blorp") //=> null
   * @return {string|null}
   */
  static normalizeZone(zone) {
    if (typeof zone !== "string" || !/^[A-Za-z]/.test(zone)) {
      return null;
    }
    try {
      const resolved = new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions()
        .timeZone;
      return resolved && /^[A-Za-z]/.test(resolved) ? resolved : null;
    } catch (e) {
      return null;
    }
  }

  constructor(name) {
    super();
    const normalizedName = IANAZone.normalizeZone(name);
    /** @private **/
    this.valid = normalizedName != null;
    // For backwards compatibility we only normalize in casing, otherwise would also normalize something like
    // EST5EDT to America/New_York.
    /** @private **/
    this.zoneName =
      normalizedName && normalizedName.toLowerCase() === name.toLowerCase() ? normalizedName : name;
    registerBuiltinIanaZone(this, IANAZone.prototype);
  }

  /**
   * The type of zone. `iana` for all instances of `IANAZone`.
   * @override
   * @type {string}
   */
  get type() {
    return "iana";
  }

  /**
   * The name of this zone (i.e. the IANA zone name).
   * @override
   * @type {string}
   */
  get name() {
    return this.zoneName;
  }

  /**
   * Returns whether the offset is known to be fixed for the whole year:
   * Always returns false for all IANA zones.
   * @override
   * @type {boolean}
   */
  get isUniversal() {
    return false;
  }

  /**
   * Returns the offset's common name (such as EST) at the specified timestamp
   * @override
   * @param {number} ts - Epoch milliseconds for which to get the name
   * @param {Object} opts - Options to affect the format
   * @param {string} opts.format - What style of offset to return. Accepts 'long' or 'short'.
   * @param {string} opts.locale - What locale to return the offset name in.
   * @return {string}
   */
  offsetName(ts, { format, locale } = {}) {
    if (!this.valid) return null;
    return parseZoneInfo(ts, format, locale, this.name);
  }

  /**
   * Returns the offset's value as a string
   * @override
   * @param {number} ts - Epoch milliseconds for which to get the offset
   * @param {string} format - What style of offset to return.
   *                          Accepts 'narrow', 'short', or 'techie'. Returning '+6', '+06:00', or '+0600' respectively
   * @return {string}
   */
  formatOffset(ts, format) {
    if (!this.valid) return "";
    return formatOffset(this.offset(ts), format);
  }

  /**
   * Return the offset in minutes for this zone at the specified timestamp.
   * @override
   * @param {number} ts - Epoch milliseconds for which to compute the offset
   * @return {number}
   */
  offset(ts) {
    if (!this.valid) return NaN;
    const date = new Date(ts);

    if (isNaN(date)) return NaN;

    const dtf = makeDTF(this.name);
    let [year, month, day, adOrBc, hour, minute, second] = dtf.formatToParts
      ? partsOffset(dtf, date)
      : hackyOffset(dtf, date);

    if (adOrBc === "BC") {
      year = -Math.abs(year) + 1;
    }

    // because we're using hour12 and https://bugs.chromium.org/p/chromium/issues/detail?id=1025564&can=2&q=%2224%3A00%22%20datetimeformat
    const adjustedHour = hour === 24 ? 0 : hour;

    const asUTC =
      daysFromCivil(year, month, day) * 86400000 +
      ((adjustedHour * 60 + minute) * 60 + second) * 1000;

    let asTS = +date;
    const over = asTS % 1000;
    asTS -= over >= 0 ? over : 1000 + over;
    const offset = (asUTC - asTS) / (60 * 1000);
    return offset === 0 ? 0 : offset;
  }

  /**
   * Return whether this Zone is equal to another zone
   * @override
   * @param {Zone} otherZone - the zone to compare
   * @return {boolean}
   */
  equals(otherZone) {
    if (otherZone.type !== "iana") {
      return false;
    }
    if (otherZone.name === this.name) {
      return true;
    }
    return (
      this.valid &&
      otherZone.isValid &&
      typeof this.name === "string" &&
      typeof otherZone.name === "string" &&
      otherZone.name.toLowerCase() === this.name.toLowerCase()
    );
  }

  /**
   * Return whether this Zone is valid.
   * @override
   * @type {boolean}
   */
  get isValid() {
    return this.valid;
  }
}
