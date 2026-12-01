import Settings from "./settings.js";
import Locale, { extractUnicodeCalendar } from "./impl/locale.js";
import IANAZone from "./zones/IANAZone.js";
import { normalizeZone } from "./impl/zoneUtil.js";

import { daysFromCivil, hasLocaleWeekInfo, hasRelative } from "./impl/util.js";

const MAX_DATE = 8640000000000000;
const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const HALF_DAY_MS = 43200000;
const SAFE_MAX_DATE = MAX_DATE - DAY_MS;
const DST_PROBE_STEP_MS = 5 * DAY_MS;

// Howard Hinnant's proleptic Gregorian civil_from_days (year only):
// avoids Date.UTC 0..99 remapping and +-MAX_DATE Invalid Date overflow.
function yearFromLocalTS(localTs) {
  const z = Math.floor(localTs / DAY_MS) + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365
  );
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const m = mp + (mp < 10 ? 3 : -9);
  return y + (m <= 2 ? 1 : 0);
}

/**
 * The Info class contains static methods for retrieving general time and date related data. For example, it has methods for finding out if a time zone has a DST, for listing the months in any supported locale, and for discovering which of Luxon features are available in the current environment.
 */
export default class Info {
  /**
   * Return whether the specified zone contains a DST.
   * @param {string|Zone} [zone='local'] - Zone to check. Defaults to the environment's local zone.
   * @return {boolean}
   */
  static hasDST(zone = Settings.defaultZone) {
    const resolvedZone = normalizeZone(zone, Settings.defaultZone);
    if (resolvedZone.isUniversal) {
      return false;
    }
    if (resolvedZone.isValid === false) {
      return true;
    }

    const nowTs = Settings.now();
    if (!Number.isFinite(nowTs) || Math.abs(nowTs) > MAX_DATE) {
      return true;
    }

    let nowOffset = resolvedZone.offset(nowTs);
    if (!Number.isFinite(nowOffset)) {
      if (nowTs > SAFE_MAX_DATE) {
        nowOffset = resolvedZone.offset(nowTs - DAY_MS);
      } else if (nowTs < -SAFE_MAX_DATE) {
        nowOffset = resolvedZone.offset(nowTs + DAY_MS);
      }
    }
    if (!Number.isFinite(nowOffset)) {
      return true;
    }

    const approxOffsetMs = Math.round(nowOffset * 60000);
    const year = yearFromLocalTS(nowTs + approxOffsetMs);
    if (!Number.isFinite(year)) {
      return true;
    }

    const jan1LocalTS = daysFromCivil(year, 1, 1) * DAY_MS;
    const nextJan1LocalTS = daysFromCivil(year + 1, 1, 1) * DAY_MS;
    const baseOffset = nowOffset;

    const differsAtTs = (sampleTs) => {
      if (!(Math.abs(sampleTs) <= SAFE_MAX_DATE)) {
        return false;
      }
      const off = resolvedZone.offset(sampleTs);
      if (!Number.isFinite(off) || off === baseOffset) {
        return false;
      }
      const sampleLocalTs = sampleTs + Math.round(off * 60000);
      return sampleLocalTs >= jan1LocalTS && sampleLocalTs < nextJan1LocalTS;
    };

    if (
      differsAtTs(jan1LocalTS + HALF_DAY_MS - approxOffsetMs) ||
      differsAtTs(daysFromCivil(year, 7, 1) * DAY_MS + HALF_DAY_MS - approxOffsetMs)
    ) {
      return true;
    }

    const jan1Approx = jan1LocalTS - approxOffsetMs;
    if (Math.abs(jan1Approx) <= SAFE_MAX_DATE) {
      const oStart = resolvedZone.offset(jan1Approx);
      if (Number.isFinite(oStart) && oStart !== baseOffset) {
        const localStart = jan1Approx + Math.round(oStart * 60000);
        if (
          (localStart >= jan1LocalTS && localStart < nextJan1LocalTS) ||
          differsAtTs(jan1LocalTS - Math.round(oStart * 60000))
        ) {
          return true;
        }
      }
    }
    if (differsAtTs(jan1Approx - 1) || differsAtTs(jan1Approx - HOUR_MS)) {
      return true;
    }

    const dec31EndApprox = nextJan1LocalTS - approxOffsetMs - 1;
    if (Math.abs(dec31EndApprox) <= SAFE_MAX_DATE) {
      const oEnd = resolvedZone.offset(dec31EndApprox);
      if (Number.isFinite(oEnd) && oEnd !== baseOffset) {
        const localEnd = dec31EndApprox + Math.round(oEnd * 60000);
        if (
          (localEnd >= jan1LocalTS && localEnd < nextJan1LocalTS) ||
          differsAtTs(nextJan1LocalTS - Math.round(oEnd * 60000) - 1)
        ) {
          return true;
        }
      }
    }
    if (differsAtTs(dec31EndApprox + 1) || differsAtTs(dec31EndApprox + HOUR_MS)) {
      return true;
    }

    for (let t = jan1Approx + DST_PROBE_STEP_MS; t < dec31EndApprox; t += DST_PROBE_STEP_MS) {
      if (differsAtTs(t)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Return whether the specified zone is a valid IANA specifier.
   * @param {string} zone - Zone to check
   * @return {boolean}
   */
  static isValidIANAZone(zone) {
    return IANAZone.isValidZone(zone);
  }

  /**
   * Converts the input into a {@link Zone} instance.
   *
   * * If `input` is already a Zone instance, it is returned unchanged.
   * * If `input` is a string containing a valid time zone name, a Zone instance
   *   with that name is returned.
   * * If `input` is a string that doesn't refer to a known time zone, a Zone
   *   instance with {@link Zone#isValid} == false is returned.
   * * If `input is a number, a Zone instance with the specified fixed offset
   *   in minutes is returned.
   * * If `input` is `null` or `undefined`, the default zone is returned.
   * @param {string|Zone|number} [input] - the value to be converted
   * @return {Zone}
   */
  static normalizeZone(input) {
    return normalizeZone(input, Settings.defaultZone);
  }

  /**
   * Get the weekday on which the week starts according to the given locale.
   * @param {Object} opts - options
   * @param {string} [opts.locale] - the locale code
   * @param {string} [opts.locObj=null] - an existing locale object to use
   * @returns {number} the start of the week, 1 for Monday through 7 for Sunday
   */
  static getStartOfWeek({ locale = null, locObj = null } = {}) {
    return (locObj || Locale.create(locale)).getStartOfWeek();
  }

  /**
   * Get the minimum number of days necessary in a week before it is considered part of the next year according
   * to the given locale.
   * @param {Object} opts - options
   * @param {string} [opts.locale] - the locale code
   * @param {string} [opts.locObj=null] - an existing locale object to use
   * @returns {number}
   */
  static getMinimumDaysInFirstWeek({ locale = null, locObj = null } = {}) {
    return (locObj || Locale.create(locale)).getMinDaysInFirstWeek();
  }

  /**
   * Get the weekdays, which are considered the weekend according to the given locale
   * @param {Object} opts - options
   * @param {string} [opts.locale] - the locale code
   * @param {string} [opts.locObj=null] - an existing locale object to use
   * @returns {number[]} an array of weekdays, 1 for Monday through 7 for Sunday
   */
  static getWeekendWeekdays({ locale = null, locObj = null } = {}) {
    // copy the array, because we cache it internally
    return (locObj || Locale.create(locale)).getWeekendDays().slice();
  }

  /**
   * Return an array of standalone month names.
   * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DateTimeFormat
   * @param {string} [length='long'] - the length of the month representation, such as "numeric", "2-digit", "narrow", "short", "long"
   * @param {Object} opts - options
   * @param {string} [opts.locale] - the locale code
   * @param {string} [opts.numberingSystem=null] - the numbering system
   * @param {string} [opts.locObj=null] - an existing locale object to use
   * @param {string} [opts.outputCalendar='gregory'] - the calendar
   * @example Info.months()[0] //=> 'January'
   * @example Info.months('short')[0] //=> 'Jan'
   * @example Info.months('numeric')[0] //=> '1'
   * @example Info.months('short', { locale: 'fr-CA' } )[0] //=> 'janv.'
   * @example Info.months('numeric', { locale: 'ar' })[0] //=> '١'
   * @example Info.months('long', { outputCalendar: 'islamic' })[0] //=> 'Rabiʻ I'
   * @return {Array}
   */
  static months(
    length = "long",
    { locale = null, numberingSystem = null, locObj = null, outputCalendar } = {}
  ) {
    if (locObj) {
      return locObj.months(length);
    }
    const tagSource = locale || (!Settings.defaultOutputCalendar ? Settings.defaultLocale : null);
    const resolvedCalendar =
      outputCalendar !== undefined
        ? outputCalendar
        : extractUnicodeCalendar(tagSource) || "gregory";
    return Locale.create(locale, numberingSystem, resolvedCalendar).months(length);
  }

  /**
   * Return an array of format month names.
   * Format months differ from standalone months in that they're meant to appear next to the day of the month. In some languages, that
   * changes the string.
   * See {@link Info#months}
   * @param {string} [length='long'] - the length of the month representation, such as "numeric", "2-digit", "narrow", "short", "long"
   * @param {Object} opts - options
   * @param {string} [opts.locale] - the locale code
   * @param {string} [opts.numberingSystem=null] - the numbering system
   * @param {string} [opts.locObj=null] - an existing locale object to use
   * @param {string} [opts.outputCalendar='gregory'] - the calendar
   * @return {Array}
   */
  static monthsFormat(
    length = "long",
    { locale = null, numberingSystem = null, locObj = null, outputCalendar } = {}
  ) {
    if (locObj) {
      return locObj.months(length, true);
    }
    const tagSource = locale || (!Settings.defaultOutputCalendar ? Settings.defaultLocale : null);
    const resolvedCalendar =
      outputCalendar !== undefined
        ? outputCalendar
        : extractUnicodeCalendar(tagSource) || "gregory";
    return Locale.create(locale, numberingSystem, resolvedCalendar).months(length, true);
  }

  /**
   * Return an array of standalone week names.
   * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DateTimeFormat
   * @param {string} [length='long'] - the length of the weekday representation, such as "narrow", "short", "long".
   * @param {Object} opts - options
   * @param {string} [opts.locale] - the locale code
   * @param {string} [opts.numberingSystem=null] - the numbering system
   * @param {string} [opts.locObj=null] - an existing locale object to use
   * @example Info.weekdays()[0] //=> 'Monday'
   * @example Info.weekdays('short')[0] //=> 'Mon'
   * @example Info.weekdays('short', { locale: 'fr-CA' })[0] //=> 'lun.'
   * @example Info.weekdays('short', { locale: 'ar' })[0] //=> 'الاثنين'
   * @return {Array}
   */
  static weekdays(length = "long", { locale = null, numberingSystem = null, locObj = null } = {}) {
    return (locObj || Locale.create(locale, numberingSystem, null)).weekdays(length);
  }

  /**
   * Return an array of format week names.
   * Format weekdays differ from standalone weekdays in that they're meant to appear next to more date information. In some languages, that
   * changes the string.
   * See {@link Info#weekdays}
   * @param {string} [length='long'] - the length of the month representation, such as "narrow", "short", "long".
   * @param {Object} opts - options
   * @param {string} [opts.locale=null] - the locale code
   * @param {string} [opts.numberingSystem=null] - the numbering system
   * @param {string} [opts.locObj=null] - an existing locale object to use
   * @return {Array}
   */
  static weekdaysFormat(
    length = "long",
    { locale = null, numberingSystem = null, locObj = null } = {}
  ) {
    return (locObj || Locale.create(locale, numberingSystem, null)).weekdays(length, true);
  }

  /**
   * Return an array of meridiems.
   * @param {Object} opts - options
   * @param {string} [opts.locale] - the locale code
   * @example Info.meridiems() //=> [ 'AM', 'PM' ]
   * @example Info.meridiems({ locale: 'my' }) //=> [ 'နံနက်', 'ညနေ' ]
   * @return {Array}
   */
  static meridiems({ locale = null } = {}) {
    return Locale.create(locale).meridiems();
  }

  /**
   * Return an array of eras, such as ['BC', 'AD']. The locale can be specified, but the calendar system is always Gregorian.
   * @param {string} [length='short'] - the length of the era representation, such as "short" or "long".
   * @param {Object} opts - options
   * @param {string} [opts.locale] - the locale code
   * @example Info.eras() //=> [ 'BC', 'AD' ]
   * @example Info.eras('long') //=> [ 'Before Christ', 'Anno Domini' ]
   * @example Info.eras('long', { locale: 'fr' }) //=> [ 'avant Jésus-Christ', 'après Jésus-Christ' ]
   * @return {Array}
   */
  static eras(length = "short", { locale = null } = {}) {
    return Locale.create(locale, null, "gregory").eras(length);
  }

  /**
   * Return the set of available features in this environment.
   * Some features of Luxon are not available in all environments. For example, on older browsers, relative time formatting support is not available. Use this function to figure out if that's the case.
   * Keys:
   * * `relative`: whether this environment supports relative time formatting
   * * `localeWeek`: whether this environment supports different weekdays for the start of the week based on the locale
   * @example Info.features() //=> { relative: false, localeWeek: true }
   * @return {Object}
   */
  static features() {
    return { relative: hasRelative(), localeWeek: hasLocaleWeekInfo() };
  }
}
