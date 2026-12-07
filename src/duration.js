import { InvalidArgumentError, InvalidDurationError, InvalidUnitError } from "./errors.js";
import Formatter from "./impl/formatter.js";
import Invalid from "./impl/invalid.js";
import Locale from "./impl/locale.js";
import { parseISODuration, parseISOTimeOnly } from "./impl/regexParser.js";
import {
  asNumber,
  hasOwnProperty,
  isNumber,
  isUndefined,
  normalizeObject,
  roundTo,
  snapFloatingPoint,
} from "./impl/util.js";
import Settings from "./settings.js";
import DateTime from "./datetime.js";

const INVALID = "Invalid Duration";

// unit conversion constants
export const lowOrderMatrix = {
    weeks: {
      days: 7,
      hours: 7 * 24,
      minutes: 7 * 24 * 60,
      seconds: 7 * 24 * 60 * 60,
      milliseconds: 7 * 24 * 60 * 60 * 1000,
    },
    days: {
      hours: 24,
      minutes: 24 * 60,
      seconds: 24 * 60 * 60,
      milliseconds: 24 * 60 * 60 * 1000,
    },
    hours: { minutes: 60, seconds: 60 * 60, milliseconds: 60 * 60 * 1000 },
    minutes: { seconds: 60, milliseconds: 60 * 1000 },
    seconds: { milliseconds: 1000 },
  },
  casualMatrix = {
    years: {
      quarters: 4,
      months: 12,
      weeks: 52,
      days: 365,
      hours: 365 * 24,
      minutes: 365 * 24 * 60,
      seconds: 365 * 24 * 60 * 60,
      milliseconds: 365 * 24 * 60 * 60 * 1000,
    },
    quarters: {
      months: 3,
      weeks: 13,
      days: 91,
      hours: 91 * 24,
      minutes: 91 * 24 * 60,
      seconds: 91 * 24 * 60 * 60,
      milliseconds: 91 * 24 * 60 * 60 * 1000,
    },
    months: {
      weeks: 4,
      days: 30,
      hours: 30 * 24,
      minutes: 30 * 24 * 60,
      seconds: 30 * 24 * 60 * 60,
      milliseconds: 30 * 24 * 60 * 60 * 1000,
    },

    ...lowOrderMatrix,
  },
  daysInYearAccurate = 146097.0 / 400,
  daysInMonthAccurate = 146097.0 / 4800,
  secondsInYearAccurate = (146097 * 24 * 60 * 60) / 400,
  secondsInQuarterAccurate = secondsInYearAccurate / 4,
  secondsInMonthAccurate = secondsInYearAccurate / 12,
  accurateMatrix = {
    years: {
      quarters: 4,
      months: 12,
      weeks: daysInYearAccurate / 7,
      days: daysInYearAccurate,
      hours: daysInYearAccurate * 24,
      minutes: daysInYearAccurate * 24 * 60,
      seconds: secondsInYearAccurate,
      milliseconds: secondsInYearAccurate * 1000,
    },
    quarters: {
      months: 3,
      weeks: daysInYearAccurate / 28,
      days: daysInYearAccurate / 4,
      hours: (daysInYearAccurate * 24) / 4,
      minutes: (daysInYearAccurate * 24 * 60) / 4,
      seconds: secondsInQuarterAccurate,
      milliseconds: secondsInQuarterAccurate * 1000,
    },
    months: {
      weeks: 146097.0 / (4800 * 7),
      days: daysInMonthAccurate,
      hours: daysInMonthAccurate * 24,
      minutes: daysInMonthAccurate * 24 * 60,
      seconds: secondsInMonthAccurate,
      milliseconds: secondsInMonthAccurate * 1000,
    },
    ...lowOrderMatrix,
  };

// units ordered by size
const orderedUnits = [
  "years",
  "quarters",
  "months",
  "weeks",
  "days",
  "hours",
  "minutes",
  "seconds",
  "milliseconds",
];

const reverseUnits = orderedUnits.slice(0).reverse();

// This is a map of which units to convert
// for toHuman due to missing support from Intl.
// if value is set, then key is what to convert to and value is what to convert
// if value is null, then key is a unit to be ignored
const humanizeUnitConversion = {
  months: "quarters",
  quarters: null,
};

// clone really means "create another instance just like this one, but with these changes"
function clone(dur, alts, clear = false) {
  // deep merge for vals
  const conf = {
    values: clear ? alts.values : { ...dur.values, ...(alts.values || {}) },
    loc: alts.loc || dur.loc,
    conversionAccuracy: alts.conversionAccuracy || dur.conversionAccuracy,
    matrix: alts.matrix || (alts.conversionAccuracy ? undefined : dur.matrix),
  };
  return new Duration(conf);
}

function durationToMillis(matrix, vals) {
  let sum = vals.milliseconds ?? 0;
  for (const unit of reverseUnits.slice(1)) {
    if (vals[unit]) {
      sum += vals[unit] * matrix[unit]["milliseconds"];
    }
  }
  return sum;
}

const DEKKER_SPLIT = 134217729; // 2^27 + 1

// Exact reduced rationals (P / Q, Q > 1) for non-integer entries of accurateMatrix,
// indexed by hiIdx * 9 + loIdx (hiIdx in 0..2, loIdx in 3..6).
const ACCURATE_RAT_NUM = new Int32Array(81);
const ACCURATE_RAT_DEN = new Int32Array(81);
ACCURATE_RAT_NUM[3] = 20871;
ACCURATE_RAT_DEN[3] = 400;
ACCURATE_RAT_NUM[4] = 146097;
ACCURATE_RAT_DEN[4] = 400;
ACCURATE_RAT_NUM[5] = 438291;
ACCURATE_RAT_DEN[5] = 50;
ACCURATE_RAT_NUM[6] = 2629746;
ACCURATE_RAT_DEN[6] = 5;
ACCURATE_RAT_NUM[12] = 20871;
ACCURATE_RAT_DEN[12] = 1600;
ACCURATE_RAT_NUM[13] = 146097;
ACCURATE_RAT_DEN[13] = 1600;
ACCURATE_RAT_NUM[14] = 438291;
ACCURATE_RAT_DEN[14] = 200;
ACCURATE_RAT_NUM[15] = 1314873;
ACCURATE_RAT_DEN[15] = 10;
ACCURATE_RAT_NUM[21] = 6957;
ACCURATE_RAT_DEN[21] = 1600;
ACCURATE_RAT_NUM[22] = 48699;
ACCURATE_RAT_DEN[22] = 1600;
ACCURATE_RAT_NUM[23] = 146097;
ACCURATE_RAT_DEN[23] = 200;
ACCURATE_RAT_NUM[24] = 438291;
ACCURATE_RAT_DEN[24] = 10;

function isValidConversionFactor(conv) {
  return Number.isFinite(conv) && conv > 0;
}

function twoSumInexact(a, b, sum) {
  const v = sum - a;
  return a - (sum - v) + (b - v) !== 0;
}

// Pure ES2019 exact ULP of a finite number v: 2^(floor(log2(|v|)) - 52), or Number.MIN_VALUE for subnormals.
function ulpOf(v) {
  const a = Math.abs(v);
  if (a === 0 || !Number.isFinite(a)) {
    return 0;
  }
  let p = Math.pow(2, Math.min(1023, Math.floor(Math.log2(a))));
  if (p > a) {
    p *= 0.5;
  } else if (p * 2 <= a) {
    p *= 2;
  }
  const u = p * Number.EPSILON;
  return u > 0 ? u : Number.MIN_VALUE;
}

function halfUlpOf(v) {
  const h = ulpOf(v) * 0.5;
  return h + h * 16 * Number.EPSILON;
}

// Exact safe integer, or finite value whose fractional part leaves >= 8 zero guard bits above ulp(v)
// so IEEE-754 rounded non-dyadic decimals are never misclassified as exact inputs.
function isExactInputValue(v) {
  if (Number.isSafeInteger(v)) {
    return true;
  }
  const intPart = Math.trunc(v);
  if (!Number.isSafeInteger(intPart)) {
    return false;
  }
  const frac = v - intPart;
  const step = Math.max(1 / 1024, ulpOf(v) * 256);
  return step < 1 && Number.isInteger(frac / step);
}

// Exact IEEE-754 binary64 product test via Veltkamp-Dekker TwoProduct:
// returns true iff av * factor === converted in exact real arithmetic with safe-integer converted.
function isExactScaledInteger(av, factor, converted) {
  if (!Number.isSafeInteger(converted) || !Number.isFinite(factor) || factor <= 0) {
    return false;
  }
  if (Number.isSafeInteger(av) && Number.isSafeInteger(factor)) {
    return true;
  }
  const aa = Math.abs(av);
  if (aa === 0) {
    return converted === 0;
  }
  if (converted === 0) {
    return false;
  }
  if (!(aa < 1e290 && factor < 1e290 && aa > 1e-290 && factor > 1e-290)) {
    return false;
  }
  const ca = DEKKER_SPLIT * av;
  const aHi = ca - (ca - av);
  const aLo = av - aHi;
  const cf = DEKKER_SPLIT * factor;
  const fHi = cf - (cf - factor);
  const fLo = factor - fHi;
  return aHi * fHi - converted + aHi * fLo + aLo * fHi + aLo * fLo === 0;
}

// Exact integer millisecond length of every unit in accurateMatrix.
const ACCURATE_UNIT_MS = {
  years: 31556952000,
  quarters: 7889238000,
  months: 2629746000,
  weeks: 604800000,
  days: 86400000,
  hours: 3600000,
  minutes: 60000,
  seconds: 1000,
  milliseconds: 1,
};

function exactAccurateProduct(hiIdx, loIdx, av) {
  const slot = hiIdx * 9 + loIdx;
  const den = ACCURATE_RAT_DEN[slot];
  if (den > 1) {
    const num = ACCURATE_RAT_NUM[slot];
    if (Number.isSafeInteger(av) && av % den === 0) {
      const prod = (av / den) * num;
      if (Number.isSafeInteger(prod)) {
        return prod;
      }
    } else if (num % 2 === 0 && Number.isSafeInteger(av * 2)) {
      const av2 = av * 2;
      if (av2 % den === 0) {
        const prod = (av2 / den) * (num / 2);
        if (Number.isSafeInteger(prod)) {
          return prod;
        }
      }
    }
  }
  return undefined;
}

function scaleMatrixValue(isAccurate, hiIdx, loIdx, av, factor) {
  if (isAccurate) {
    const exact = exactAccurateProduct(hiIdx, loIdx, av);
    if (exact !== undefined) {
      return exact;
    }
  }
  return av * factor;
}

// Exact product test covering both exact IEEE-754 binary64 products (integers & dyadics like 365.25)
// and exact rational integer multiples in accurateMatrix (e.g. 400y * 365.2425 = 146097d).
function isExactMatrixProduct(isAccurate, hiIdx, loIdx, av, factor, converted) {
  if (isExactScaledInteger(av, factor, converted)) {
    return true;
  }
  if (isAccurate && Number.isSafeInteger(converted)) {
    return exactAccurateProduct(hiIdx, loIdx, av) === converted;
  }
  return false;
}

function divideAccurateMs(totalIntMs, fracMs, targetUnits) {
  const built = {};
  let remInt = totalIntMs;
  const lastIdx = targetUnits.length - 1;
  for (let p = 0; p < lastIdx; p++) {
    const unit = targetUnits[p];
    const unitMs = ACCURATE_UNIT_MS[unit];
    const nextRem = remInt % unitMs;
    const q = (remInt - nextRem) / unitMs;
    built[unit] = q === 0 ? 0 : q;
    remInt = nextRem;
  }
  const lastUnit = targetUnits[lastIdx];
  const lastUnitMs = ACCURATE_UNIT_MS[lastUnit];
  const lastMs = remInt + fracMs;
  const lastVal = lastMs / lastUnitMs;
  if (fracMs !== 0) {
    const fracSign = Math.sign(fracMs);
    const bumpedLastMs = remInt + fracSign;
    if (lastMs === bumpedLastMs || (lastUnitMs > 1 && lastVal === bumpedLastMs / lastUnitMs)) {
      const bumpedTotal = totalIntMs + fracSign;
      if (Number.isSafeInteger(bumpedTotal)) {
        return divideAccurateMs(bumpedTotal, 0, targetUnits);
      }
    }
  }
  built[lastUnit] = lastVal === 0 ? 0 : lastVal;
  return built;
}

function tryShiftAccurateExact(accumulated, targetUnits) {
  let totalIntMs = 0;
  let fracMs = 0;
  for (const k in accumulated) {
    const av = accumulated[k];
    if (av === 0) continue;
    if (!Number.isFinite(av)) {
      return null;
    }
    const unitMs = ACCURATE_UNIT_MS[k];
    if (!unitMs) {
      return null;
    }
    let term;
    if (k === "milliseconds") {
      const intPart = Math.trunc(av);
      if (!Number.isSafeInteger(intPart)) {
        return null;
      }
      term = intPart;
      fracMs = av - intPart;
    } else {
      term = av * unitMs;
      if (!isExactScaledInteger(av, unitMs, term)) {
        return null;
      }
    }
    const nextTotal = totalIntMs + term;
    if (!Number.isSafeInteger(nextTotal)) {
      return null;
    }
    totalIntMs = nextTotal;
  }

  if (totalIntMs > 0 && fracMs < 0) {
    const adj = 1 + fracMs;
    if (adj === 1) {
      fracMs = 0;
    } else {
      totalIntMs -= 1;
      fracMs = adj;
    }
  } else if (totalIntMs < 0 && fracMs > 0) {
    const adj = fracMs - 1;
    if (adj === -1) {
      fracMs = 0;
    } else {
      totalIntMs += 1;
      fracMs = adj;
    }
  }

  return divideAccurateMs(totalIntMs, fracMs, targetUnits);
}

function snapFloatingPointWithScale(val, scale) {
  if (!(Number.isFinite(scale) && scale > 0)) {
    return snapFloatingPoint(val);
  }
  const r = Math.round(val);
  const baseTol = 4 * Number.EPSILON * Math.max(1, Math.abs(r));
  const scaledTol = Math.min(1e-6, 4 * Number.EPSILON * scale);
  return Math.abs(val - r) < Math.max(baseTol, scaledTol) ? r : val;
}

// Remove all properties with a value of 0 from an object
function removeZeroes(vals) {
  const newVals = {};
  for (const [key, value] of Object.entries(vals)) {
    if (value !== 0) {
      newVals[key] = value;
    }
  }
  return newVals;
}

// Render a finite number for toISO() as a plain decimal without exponential notation
// or "-0" emission, expanding both tiny (< 1e-6) and huge (>= 1e21) JS numbers via
// pure string digit shifting.
function toISONumber(value) {
  if (value === 0) return "0";
  const str = `${value}`;
  const eIdx = str.indexOf("e");
  if (eIdx === -1) return str;
  const neg = str[0] === "-";
  const mantissa = str.slice(neg ? 1 : 0, eIdx);
  const exp = parseInt(str.slice(eIdx + 1), 10);
  const dotIdx = mantissa.indexOf(".");
  const digits = dotIdx === -1 ? mantissa : mantissa.slice(0, dotIdx) + mantissa.slice(dotIdx + 1);
  const intDigits = (dotIdx === -1 ? mantissa.length : dotIdx) + exp;
  let out;
  if (intDigits <= 0) {
    out = "0." + "0".repeat(-intDigits) + digits;
  } else if (intDigits >= digits.length) {
    out = digits + "0".repeat(intDigits - digits.length);
  } else {
    out = digits.slice(0, intDigits) + "." + digits.slice(intDigits);
  }
  return neg ? "-" + out : out;
}

// Multiply a plain integer decimal string by a small positive integer (2..9) without float overflow.
function multiplyIntString(str, factor) {
  const neg = str[0] === "-";
  const digits = neg ? str.slice(1) : str;
  let carry = 0;
  let out = "";
  for (let i = digits.length - 1; i >= 0; i--) {
    const prod = (digits.charCodeAt(i) - 48) * factor + carry;
    out = (prod % 10) + out;
    carry = Math.floor(prod / 10);
  }
  if (carry > 0) {
    out = carry + out;
  }
  return neg ? "-" + out : out;
}

/**
 * A Duration object represents a period of time, like "2 months" or "1 day, 1 hour". Conceptually, it's just a map of units to their quantities, accompanied by some additional configuration and methods for creating, parsing, interrogating, transforming, and formatting them. They can be used on their own or in conjunction with other Luxon types; for example, you can use {@link DateTime#plus} to add a Duration object to a DateTime, producing another DateTime.
 *
 * Here is a brief overview of commonly used methods and getters in Duration:
 *
 * * **Creation** To create a Duration, use {@link Duration.fromMillis}, {@link Duration.fromObject}, or {@link Duration.fromISO}.
 * * **Unit values** See the {@link Duration#years}, {@link Duration#months}, {@link Duration#weeks}, {@link Duration#days}, {@link Duration#hours}, {@link Duration#minutes}, {@link Duration#seconds}, {@link Duration#milliseconds} accessors.
 * * **Configuration** See  {@link Duration#locale} and {@link Duration#numberingSystem} accessors.
 * * **Transformation** To create new Durations out of old ones use {@link Duration#plus}, {@link Duration#minus}, {@link Duration#normalize}, {@link Duration#set}, {@link Duration#reconfigure}, {@link Duration#shiftTo}, and {@link Duration#negate}.
 * * **Output** To convert the Duration into other representations, see {@link Duration#as}, {@link Duration#toISO}, {@link Duration#toFormat}, and {@link Duration#toJSON}
 *
 * There's are more methods documented below. In addition, for more information on subtler topics like internationalization and validity, see the external documentation.
 */
export default class Duration {
  /**
   * @private
   */
  constructor(config) {
    const accurate = config.conversionAccuracy === "longterm" || false;
    let matrix = accurate ? accurateMatrix : casualMatrix;

    if (config.matrix) {
      matrix = config.matrix;
    }

    /**
     * @access private
     */
    this.values = config.values;
    /**
     * @access private
     */
    this.loc = config.loc || Locale.create();
    /**
     * @access private
     */
    this.conversionAccuracy = accurate ? "longterm" : "casual";
    /**
     * @access private
     */
    this.invalid = config.invalid || null;
    /**
     * @access private
     */
    this.matrix = matrix;
    /**
     * @access private
     */
    this.isLuxonDuration = true;
  }

  /**
   * Create Duration from a number of milliseconds.
   * @param {number} count of milliseconds
   * @param {Object} opts - options for parsing
   * @param {string} [opts.locale='en-US'] - the locale to use
   * @param {string} opts.numberingSystem - the numbering system to use
   * @param {string} [opts.conversionAccuracy='casual'] - the conversion system to use
   * @return {Duration}
   */
  static fromMillis(count, opts) {
    return Duration.fromObject({ milliseconds: count }, opts);
  }

  /**
   * Create a Duration from a JavaScript object with keys like 'years' and 'hours'.
   * If this object is empty then a zero milliseconds duration is returned.
   * @param {Object} obj - the object to create the DateTime from
   * @param {number} obj.years
   * @param {number} obj.quarters
   * @param {number} obj.months
   * @param {number} obj.weeks
   * @param {number} obj.days
   * @param {number} obj.hours
   * @param {number} obj.minutes
   * @param {number} obj.seconds
   * @param {number} obj.milliseconds
   * @param {Object} [opts=[]] - options for creating this Duration
   * @param {string} [opts.locale='en-US'] - the locale to use
   * @param {string} opts.numberingSystem - the numbering system to use
   * @param {string} [opts.conversionAccuracy='casual'] - the preset conversion system to use
   * @param {string} [opts.matrix=Object] - the custom conversion system to use
   * @return {Duration}
   */
  static fromObject(obj, opts = {}) {
    if (obj == null || typeof obj !== "object") {
      throw new InvalidArgumentError(
        `Duration.fromObject: argument expected to be an object, got ${
          obj === null ? "null" : typeof obj
        }`
      );
    }

    return new Duration({
      values: normalizeObject(obj, Duration.normalizeUnit),
      loc: Locale.fromObject(opts),
      conversionAccuracy: opts.conversionAccuracy,
      matrix: opts.matrix,
    });
  }

  /**
   * Create a Duration from DurationLike.
   *
   * @param {Object | number | Duration} durationLike
   * One of:
   * - object with keys like 'years' and 'hours'.
   * - number representing milliseconds
   * - Duration instance
   * @return {Duration}
   */
  static fromDurationLike(durationLike) {
    if (isNumber(durationLike)) {
      return Duration.fromMillis(durationLike);
    } else if (Duration.isDuration(durationLike)) {
      return durationLike;
    } else if (typeof durationLike === "object") {
      return Duration.fromObject(durationLike);
    } else {
      throw new InvalidArgumentError(
        `Unknown duration argument ${durationLike} of type ${typeof durationLike}`
      );
    }
  }

  /**
   * Create a Duration from an ISO 8601 duration string.
   * @param {string} text - text to parse
   * @param {Object} opts - options for parsing
   * @param {string} [opts.locale='en-US'] - the locale to use
   * @param {string} opts.numberingSystem - the numbering system to use
   * @param {string} [opts.conversionAccuracy='casual'] - the preset conversion system to use
   * @param {string} [opts.matrix=Object] - the preset conversion system to use
   * @see https://en.wikipedia.org/wiki/ISO_8601#Durations
   * @example Duration.fromISO('P3Y6M1W4DT12H30M5S').toObject() //=> { years: 3, months: 6, weeks: 1, days: 4, hours: 12, minutes: 30, seconds: 5 }
   * @example Duration.fromISO('PT23H').toObject() //=> { hours: 23 }
   * @example Duration.fromISO('P5Y3M').toObject() //=> { years: 5, months: 3 }
   * @return {Duration}
   */
  static fromISO(text, opts) {
    const [parsed] = parseISODuration(text);
    if (parsed) {
      return Duration.fromObject(parsed, opts);
    } else {
      return Duration.invalid("unparsable", `the input "${text}" can't be parsed as ISO 8601`);
    }
  }

  /**
   * Create a Duration from an ISO 8601 time string.
   * @param {string} text - text to parse
   * @param {Object} opts - options for parsing
   * @param {string} [opts.locale='en-US'] - the locale to use
   * @param {string} opts.numberingSystem - the numbering system to use
   * @param {string} [opts.conversionAccuracy='casual'] - the preset conversion system to use
   * @param {string} [opts.matrix=Object] - the conversion system to use
   * @see https://en.wikipedia.org/wiki/ISO_8601#Times
   * @example Duration.fromISOTime('11:22:33.444').toObject() //=> { hours: 11, minutes: 22, seconds: 33, milliseconds: 444 }
   * @example Duration.fromISOTime('11:00').toObject() //=> { hours: 11, minutes: 0, seconds: 0 }
   * @example Duration.fromISOTime('T11:00').toObject() //=> { hours: 11, minutes: 0, seconds: 0 }
   * @example Duration.fromISOTime('1100').toObject() //=> { hours: 11, minutes: 0, seconds: 0 }
   * @example Duration.fromISOTime('T1100').toObject() //=> { hours: 11, minutes: 0, seconds: 0 }
   * @return {Duration}
   */
  static fromISOTime(text, opts) {
    const [parsed] = parseISOTimeOnly(text);
    if (parsed) {
      return Duration.fromObject(parsed, opts);
    } else {
      return Duration.invalid("unparsable", `the input "${text}" can't be parsed as ISO 8601`);
    }
  }

  /**
   * Create an invalid Duration.
   * @param {string} reason - simple string of why this datetime is invalid. Should not contain parameters or anything else data-dependent
   * @param {string} [explanation=null] - longer explanation, may include parameters and other useful debugging information
   * @return {Duration}
   */
  static invalid(reason, explanation = null) {
    if (!reason) {
      throw new InvalidArgumentError("need to specify a reason the Duration is invalid");
    }

    const invalid = reason instanceof Invalid ? reason : new Invalid(reason, explanation);

    if (Settings.throwOnInvalid) {
      throw new InvalidDurationError(invalid);
    } else {
      return new Duration({ invalid });
    }
  }

  /**
   * @private
   */
  static normalizeUnit(unit) {
    const normalized = {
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
      millisecond: "milliseconds",
      milliseconds: "milliseconds",
    }[unit ? unit.toLowerCase() : unit];

    if (!normalized) throw new InvalidUnitError(unit);

    return normalized;
  }

  /**
   * Check if an object is a Duration. Works across context boundaries
   * @param {object} o
   * @return {boolean}
   */
  static isDuration(o) {
    return (o && o.isLuxonDuration) || false;
  }

  /**
   * Get  the locale of a Duration, such 'en-GB'
   * @type {string}
   */
  get locale() {
    return this.isValid ? this.loc.locale : null;
  }

  /**
   * Get the numbering system of a Duration, such 'beng'. The numbering system is used when formatting the Duration
   *
   * @type {string}
   */
  get numberingSystem() {
    return this.isValid ? this.loc.numberingSystem : null;
  }

  /**
   * Returns a string representation of this Duration formatted according to the specified format string. You may use these tokens:
   * * `S` for milliseconds
   * * `s` for seconds
   * * `m` for minutes
   * * `h` for hours
   * * `d` for days
   * * `w` for weeks
   * * `M` for months
   * * `y` for years
   * Notes:
   * * Add padding by repeating the token, e.g. "yy" pads the years to two digits, "hhhh" pads the hours out to four digits
   * * Tokens can be escaped by wrapping with single quotes.
   * * The duration will be converted to the set of units in the format string using {@link Duration#shiftTo} and the Durations's conversion accuracy setting.
   * @param {string} fmt - the format string
   * @param {Object} opts - options
   * @param {boolean} [opts.floor=true] - floor numerical values
   * @param {'negative'|'all'|'negativeLargestOnly'} [opts.signMode=negative] - How to handle signs
   * @example Duration.fromObject({ years: 1, days: 6, seconds: 2 }).toFormat("y d s") //=> "1 6 2"
   * @example Duration.fromObject({ years: 1, days: 6, seconds: 2 }).toFormat("yy dd sss") //=> "01 06 002"
   * @example Duration.fromObject({ years: 1, days: 6, seconds: 2 }).toFormat("M S") //=> "12 518402000"
   * @example Duration.fromObject({ days: 6, seconds: 2 }).toFormat("d s", { signMode: "all" }) //=> "+6 +2"
   * @example Duration.fromObject({ days: -6, seconds: -2 }).toFormat("d s", { signMode: "all" }) //=> "-6 -2"
   * @example Duration.fromObject({ days: -6, seconds: -2 }).toFormat("d s", { signMode: "negativeLargestOnly" }) //=> "-6 2"
   * @return {string}
   */
  toFormat(fmt, opts = {}) {
    // reverse-compat since 1.2; we always round down now, never up, and we do it by default
    const fmtOpts = {
      ...opts,
      floor: opts.round !== false && opts.floor !== false,
    };
    return this.isValid
      ? Formatter.create(this.loc, fmtOpts).formatDurationFromString(this, fmt)
      : INVALID;
  }

  /**
   * Returns a string representation of a Duration with all units included.
   * To modify its behavior, use `listStyle` and any Intl.NumberFormat option, though `unitDisplay` is especially relevant.
   * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat/NumberFormat#options
   * @param {Object} opts - Formatting options. Accepts the same keys as the options parameter of the native `Intl.NumberFormat` constructor, as well as `listStyle`.
   * @param {string} [opts.listStyle='narrow'] - How to format the merged list. Corresponds to the `style` property of the options parameter of the native `Intl.ListFormat` constructor.
   * @param {boolean} [opts.showZeros=true] - Show all units previously used by the duration even if they are zero
   * @example
   * ```js
   * var dur = Duration.fromObject({ months: 1, weeks: 0, hours: 5, minutes: 6 })
   * dur.toHuman() //=> '1 month, 0 weeks, 5 hours, 6 minutes'
   * dur.toHuman({ listStyle: "long" }) //=> '1 month, 0 weeks, 5 hours, and 6 minutes'
   * dur.toHuman({ unitDisplay: "short" }) //=> '1 mth, 0 wks, 5 hr, 6 min'
   * dur.toHuman({ showZeros: false }) //=> '1 month, 5 hours, 6 minutes'
   * ```
   */
  toHuman(opts = {}) {
    if (!this.isValid) return INVALID;

    const showZeros = opts.showZeros !== false;

    const l = orderedUnits
      .map((unit) => {
        const convertUnit = humanizeUnitConversion[unit];
        if (convertUnit === null) return null;
        let val = this.values[unit];
        if (convertUnit) {
          const val2 = this.values[convertUnit];
          if (!isUndefined(val2)) {
            const conv =
              this.matrix && this.matrix[convertUnit] && isNumber(this.matrix[convertUnit][unit])
                ? this.matrix[convertUnit][unit]
                : casualMatrix[convertUnit][unit];
            val = (isUndefined(val) ? 0 : val) + val2 * conv;
          }
        }
        if (isUndefined(val) || (val === 0 && !showZeros)) {
          return null;
        }
        const nfOpts = { unitDisplay: "long", ...opts, style: "unit", unit: unit.slice(0, -1) };
        if (nfOpts.unitDisplay === undefined) nfOpts.unitDisplay = "long";
        return this.loc.numberFormatter(nfOpts).format(val === 0 ? 0 : val);
      })
      .filter((n) => n);

    return this.loc
      .listFormatter({ type: "conjunction", ...opts, style: opts.listStyle || "narrow" })
      .format(l);
  }

  /**
   * Returns a JavaScript object with this Duration's values.
   * @example Duration.fromObject({ years: 1, days: 6, seconds: 2 }).toObject() //=> { years: 1, days: 6, seconds: 2 }
   * @return {Object}
   */
  toObject() {
    if (!this.isValid) return {};
    return { ...this.values };
  }

  /**
   * Returns an ISO 8601-compliant string representation of this Duration.
   * @see https://en.wikipedia.org/wiki/ISO_8601#Durations
   * @example Duration.fromObject({ years: 3, seconds: 45 }).toISO() //=> 'P3YT45S'
   * @example Duration.fromObject({ months: 4, seconds: 45 }).toISO() //=> 'P4MT45S'
   * @example Duration.fromObject({ months: 5 }).toISO() //=> 'P5M'
   * @example Duration.fromObject({ minutes: 5 }).toISO() //=> 'PT5M'
   * @example Duration.fromObject({ milliseconds: 6 }).toISO() //=> 'PT0.006S'
   * @return {string}
   */
  toISO() {
    // we could use the formatter, but this is an easier way to get the minimum string
    if (!this.isValid) return null;

    let s = "P";
    if (this.years !== 0) s += toISONumber(this.years) + "Y";
    if (this.months !== 0 || this.quarters !== 0) {
      let months = this.months + this.quarters * 3;
      let monthStr;
      if (!Number.isFinite(months)) {
        const scaledMonths = this.months / 8 + (this.quarters / 8) * 3;
        if (Number.isFinite(scaledMonths)) {
          months = scaledMonths * 8;
          monthStr = Number.isFinite(months)
            ? toISONumber(months)
            : multiplyIntString(toISONumber(scaledMonths), 8);
        } else {
          monthStr = toISONumber(scaledMonths);
        }
      } else {
        monthStr = toISONumber(months);
      }
      s += monthStr + "M";
    }
    if (this.weeks !== 0) s += toISONumber(this.weeks) + "W";
    if (this.days !== 0) s += toISONumber(this.days) + "D";
    if (this.hours !== 0 || this.minutes !== 0 || this.seconds !== 0 || this.milliseconds !== 0)
      s += "T";
    if (this.hours !== 0) s += toISONumber(this.hours) + "H";
    if (this.minutes !== 0) s += toISONumber(this.minutes) + "M";
    if (this.seconds !== 0 || this.milliseconds !== 0) {
      // this will handle "floating point madness" by removing extra decimal places
      // https://stackoverflow.com/questions/588004/is-floating-point-math-broken
      let secs = this.seconds + this.milliseconds / 1000;
      let secStr;
      if (!Number.isFinite(secs)) {
        const scaledSecs = this.seconds / 2 + this.milliseconds / 2000;
        if (Number.isFinite(scaledSecs)) {
          secs = scaledSecs * 2;
          secStr = Number.isFinite(secs)
            ? toISONumber(secs)
            : multiplyIntString(toISONumber(scaledSecs), 2);
        } else {
          secStr = toISONumber(scaledSecs);
        }
      } else {
        secStr = toISONumber(Number.isInteger(secs) ? secs : roundTo(secs, 3));
      }
      s += secStr + "S";
    }
    if (s === "P") s += "T0S";
    return s;
  }

  /**
   * Returns an ISO 8601-compliant string representation of this Duration, formatted as a time of day.
   * Note that this will return null if the duration is invalid, negative, or equal to or greater than 24 hours.
   * @see https://en.wikipedia.org/wiki/ISO_8601#Times
   * @param {Object} opts - options
   * @param {boolean} [opts.suppressMilliseconds=false] - exclude milliseconds from the format if they're 0
   * @param {boolean} [opts.suppressSeconds=false] - exclude seconds from the format if they're 0
   * @param {boolean} [opts.includePrefix=false] - include the `T` prefix
   * @param {string} [opts.format='extended'] - choose between the basic and extended format
   * @example Duration.fromObject({ hours: 11 }).toISOTime() //=> '11:00:00.000'
   * @example Duration.fromObject({ hours: 11 }).toISOTime({ suppressMilliseconds: true }) //=> '11:00:00'
   * @example Duration.fromObject({ hours: 11 }).toISOTime({ suppressSeconds: true }) //=> '11:00'
   * @example Duration.fromObject({ hours: 11 }).toISOTime({ includePrefix: true }) //=> 'T11:00:00.000'
   * @example Duration.fromObject({ hours: 11 }).toISOTime({ format: 'basic' }) //=> '110000.000'
   * @return {string}
   */
  toISOTime(opts = {}) {
    if (!this.isValid) return null;

    const millis = this.toMillis();
    if (!(millis >= 0 && millis < 86400000)) return null;

    opts = {
      suppressMilliseconds: false,
      suppressSeconds: false,
      includePrefix: false,
      format: "extended",
      ...opts,
      includeOffset: false,
    };

    const dateTime = DateTime.fromMillis(millis, { zone: "UTC" });
    return dateTime.toISOTime(opts);
  }

  /**
   * Returns an ISO 8601 representation of this Duration appropriate for use in JSON.
   * @return {string}
   */
  toJSON() {
    return this.toISO();
  }

  /**
   * Returns an ISO 8601 representation of this Duration appropriate for use in debugging.
   * @return {string}
   */
  toString() {
    return this.toISO();
  }

  /**
   * Returns a string representation of this Duration appropriate for the REPL.
   * @return {string}
   */
  [Symbol.for("nodejs.util.inspect.custom")]() {
    if (this.isValid) {
      return `Duration { values: ${JSON.stringify(this.values)} }`;
    } else {
      return `Duration { Invalid, reason: ${this.invalidReason} }`;
    }
  }

  /**
   * Returns an milliseconds value of this Duration.
   * @return {number}
   */
  toMillis() {
    if (!this.isValid) return NaN;

    return durationToMillis(this.matrix, this.values);
  }

  /**
   * Returns an milliseconds value of this Duration. Alias of {@link toMillis}
   * @return {number}
   */
  valueOf() {
    return this.toMillis();
  }

  /**
   * Make this Duration longer by the specified amount. Return a newly-constructed Duration.
   * @param {Duration|Object|number} duration - The amount to add. Either a Luxon Duration, a number of milliseconds, the object argument to Duration.fromObject()
   * @return {Duration}
   */
  plus(duration) {
    if (!this.isValid) return this;

    const dur = Duration.fromDurationLike(duration);
    if (!dur.isValid) {
      return dur.invalid instanceof Invalid
        ? Duration.invalid(dur.invalid)
        : Duration.invalid(dur.invalidReason || "invalid duration", dur.invalidExplanation);
    }

    const result = {};

    for (const k of orderedUnits) {
      if (hasOwnProperty(dur.values, k) || hasOwnProperty(this.values, k)) {
        result[k] = dur.get(k) + this.get(k);
      }
    }

    return clone(this, { values: result }, true);
  }

  /**
   * Make this Duration shorter by the specified amount. Return a newly-constructed Duration.
   * @param {Duration|Object|number} duration - The amount to subtract. Either a Luxon Duration, a number of milliseconds, the object argument to Duration.fromObject()
   * @return {Duration}
   */
  minus(duration) {
    if (!this.isValid) return this;

    const dur = Duration.fromDurationLike(duration);
    if (!dur.isValid) {
      return dur.invalid instanceof Invalid
        ? Duration.invalid(dur.invalid)
        : Duration.invalid(dur.invalidReason || "invalid duration", dur.invalidExplanation);
    }
    return this.plus(dur.negate());
  }

  /**
   * Scale this Duration by the specified amount. Return a newly-constructed Duration.
   * @param {function} fn - The function to apply to each unit. Arity is 1 or 2: the value of the unit and, optionally, the unit name. Must return a number.
   * @example Duration.fromObject({ hours: 1, minutes: 30 }).mapUnits(x => x * 2) //=> { hours: 2, minutes: 60 }
   * @example Duration.fromObject({ hours: 1, minutes: 30 }).mapUnits((x, u) => u === "hours" ? x * 2 : x) //=> { hours: 2, minutes: 30 }
   * @return {Duration}
   */
  mapUnits(fn) {
    if (!this.isValid) return this;
    const result = {};
    for (const k of Object.keys(this.values)) {
      result[k] = asNumber(fn(this.values[k], k));
    }
    return clone(this, { values: result }, true);
  }

  /**
   * Get the value of unit.
   * @param {string} unit - a unit such as 'minute' or 'day'
   * @example Duration.fromObject({years: 2, days: 3}).get('years') //=> 2
   * @example Duration.fromObject({years: 2, days: 3}).get('months') //=> 0
   * @example Duration.fromObject({years: 2, days: 3}).get('days') //=> 3
   * @return {number}
   */
  get(unit) {
    return this[Duration.normalizeUnit(unit)];
  }

  /**
   * "Set" the values of specified units. Return a newly-constructed Duration.
   * @param {Object} values - a mapping of units to numbers
   * @example dur.set({ years: 2017 })
   * @example dur.set({ hours: 8, minutes: 30 })
   * @return {Duration}
   */
  set(values) {
    if (!this.isValid) return this;

    const mixed = { ...this.values, ...normalizeObject(values, Duration.normalizeUnit) };
    return clone(this, { values: mixed });
  }

  /**
   * "Set" the locale and/or numberingSystem.  Returns a newly-constructed Duration.
   * @example dur.reconfigure({ locale: 'en-GB' })
   * @return {Duration}
   */
  reconfigure({ locale, numberingSystem, conversionAccuracy, matrix } = {}) {
    if (!this.isValid) return this;
    const loc = this.loc.clone({ locale, numberingSystem });
    const opts = { loc, matrix, conversionAccuracy };
    return clone(this, opts);
  }

  /**
   * Return the length of the duration in the specified unit.
   * @param {string} unit - a unit such as 'minutes' or 'days'
   * @example Duration.fromObject({years: 1}).as('days') //=> 365
   * @example Duration.fromObject({years: 1}).as('months') //=> 12
   * @example Duration.fromObject({hours: 60}).as('days') //=> 2.5
   * @return {number}
   */
  as(unit) {
    return this.isValid ? this.shiftTo(unit).get(unit) : NaN;
  }

  /**
   * Reduce this Duration to its canonical representation in its current units.
   * This is equivalent to `this.shiftTo()`.
   * @example Duration.fromObject({ years: 2, days: 5000 }).normalize().toObject() //=> { years: 15, days: 255 }
   * @example Duration.fromObject({ days: 5000 }).normalize().toObject() //=> { days: 5000 }
   * @example Duration.fromObject({ hours: 12, minutes: -45 }).normalize().toObject() //=> { hours: 11, minutes: 15 }
   * @example Duration.fromObject({ years: 2.5, days: 0, hours: 0 }).normalize().toObject() //=> { years: 2, days: 182, hours: 12 }
   * @return {Duration}
   */
  normalize() {
    if (!this.isValid) return this;
    return this.shiftTo();
  }

  /**
   * Rescale units to its largest representation
   * @example Duration.fromObject({ milliseconds: 90000 }).rescale().toObject() //=> { minutes: 1, seconds: 30 }
   * @return {Duration}
   */
  rescale() {
    if (!this.isValid) return this;
    const vals = removeZeroes(this.shiftToAll().toObject());
    return clone(this, { values: vals }, true);
  }

  /**
   * Convert this Duration into its representation in a different set of units.
   * This is done by converting as much as possible into the largest possible units. At the end, the Duration will
   * have a consistent sign (either all positive or all negative) and only have fractions in the smallest unit.
   * Passing no units is equivalent to passing the Duration's current units, effectively normalizing the Duration.
   * @example Duration.fromObject({ hours: 1, seconds: 30 }).shiftTo('minutes', 'milliseconds').toObject() //=> { minutes: 60, milliseconds: 30000 }
   * @example Duration.fromObject({ days: 396 }).shiftTo('years', 'months', 'hours').toObject() //=> { years: 1, months: 1, hours: 24 }
   * @example Duration.fromObject({ years: 1, days: -1 }).shiftTo('months', 'days').toObject() //=> { months: 11, days: 29 }
   * @return {Duration}
   */
  shiftTo(...units) {
    if (!this.isValid) return this;

    if (units.length === 0) {
      units = Object.keys(this.values);
    } else {
      units = units.map((u) => Duration.normalizeUnit(u));
    }

    const targetUnits = orderedUnits.filter((u) => units.includes(u));
    if (targetUnits.length === 0) {
      return clone(this, { values: {} }, true);
    }

    const matrix = this.matrix;
    const isAccurate = matrix === accurateMatrix;
    const built = {};
    const accumulated = this.toObject();
    const lastUnit = targetUnits[targetUnits.length - 1];
    const lastOrderIdx = orderedUnits.indexOf(lastUnit);

    if (isAccurate) {
      const exactBuilt = tryShiftAccurateExact(accumulated, targetUnits);
      if (exactBuilt) {
        return clone(this, { values: exactBuilt }, true);
      }
    }

    // Pass 1: Build up the target units largest to smallest.
    let prevUnit;
    let prevOrderIdx = -1;
    let lastUnitTotal = 0;
    let lastUnitTotalErrScale = 0;
    let ownFracErrScale = 0;
    let inputRepErr = 0;
    let convertedAbsInLastUnit = 0;
    let lastUnitTouchedByConversion = false;
    const touchedByConversion = Object.create(null);

    for (let p = 0; p < targetUnits.length; p++) {
      const k = targetUnits[p];
      const kOrderIdx = orderedUnits.indexOf(k);
      if (prevUnit) {
        const factor = matrix[prevUnit] && matrix[prevUnit][k];
        if (isValidConversionFactor(factor)) {
          const nextTotal = scaleMatrixValue(
            isAccurate,
            prevOrderIdx,
            kOrderIdx,
            lastUnitTotal,
            factor
          );
          if (
            lastUnitTotalErrScale === 0 &&
            isExactMatrixProduct(
              isAccurate,
              prevOrderIdx,
              kOrderIdx,
              lastUnitTotal,
              factor,
              nextTotal
            )
          ) {
            lastUnitTotal = nextTotal;
          } else {
            lastUnitTotalErrScale =
              lastUnitTotalErrScale === 0
                ? Math.abs(nextTotal)
                : lastUnitTotalErrScale * Math.abs(factor);
            lastUnitTotal = nextTotal;
          }
          ownFracErrScale *= factor;
          inputRepErr *= factor;
          convertedAbsInLastUnit *= factor;
        }
      }
      prevUnit = k;
      prevOrderIdx = kOrderIdx;

      let own = 0;
      let didConvert = false;
      for (const ak in accumulated) {
        const av = accumulated[ak];
        if (av === 0) continue;
        if (ak === k) {
          if (Number.isFinite(av) && !isExactInputValue(av)) {
            inputRepErr += halfUlpOf(av);
          }
          const nextOwn = own + av;
          if (Number.isFinite(nextOwn) && twoSumInexact(own, av, nextOwn)) {
            ownFracErrScale += Math.abs(own) + Math.abs(av);
          }
          own = nextOwn;
          if (touchedByConversion[k]) {
            didConvert = true;
          }
        } else {
          const akOrderIdx = orderedUnits.indexOf(ak);
          if (kOrderIdx > akOrderIdx) {
            const factor = matrix[ak] && matrix[ak][k];
            if (isValidConversionFactor(factor) && Number.isFinite(av)) {
              const converted = scaleMatrixValue(isAccurate, akOrderIdx, kOrderIdx, av, factor);
              const nextOwn = own + converted;
              if (Number.isFinite(nextOwn) && twoSumInexact(own, converted, nextOwn)) {
                ownFracErrScale += Math.abs(own) + Math.abs(converted);
              }
              own = nextOwn;
              accumulated[ak] = 0;
              didConvert = true;
              if (!isExactMatrixProduct(isAccurate, akOrderIdx, kOrderIdx, av, factor, converted)) {
                convertedAbsInLastUnit += Math.abs(converted);
              }
            }
          } else {
            const conv = matrix[k] && matrix[k][ak];
            if (isValidConversionFactor(conv) && Number.isFinite(av)) {
              const toConvert = Math.trunc(av / conv);
              const sub =
                toConvert !== 0 && Number.isFinite(toConvert)
                  ? scaleMatrixValue(isAccurate, kOrderIdx, akOrderIdx, toConvert, conv)
                  : NaN;
              if (toConvert !== 0 && Number.isFinite(toConvert) && Number.isFinite(sub)) {
                accumulated[ak] -= sub;
                const nextOwn = own + toConvert;
                if (Number.isFinite(nextOwn) && twoSumInexact(own, toConvert, nextOwn)) {
                  ownFracErrScale += Math.abs(own) + Math.abs(toConvert);
                }
                own = nextOwn;
                didConvert = true;
                if (
                  !isExactMatrixProduct(isAccurate, kOrderIdx, akOrderIdx, toConvert, conv, sub)
                ) {
                  convertedAbsInLastUnit += Math.abs(toConvert);
                  touchedByConversion[ak] = true;
                } else if (!isExactInputValue(av)) {
                  inputRepErr += halfUlpOf(av) / conv;
                }
              }
            }
          }
        }
      }

      if (k !== lastUnit || didConvert) {
        own = snapFloatingPointWithScale(own, didConvert ? convertedAbsInLastUnit : 0);
      }
      if (k === lastUnit && didConvert) {
        lastUnitTouchedByConversion = true;
      }

      if (Number.isFinite(own)) {
        accumulated[k] = own % 1;
        const truncOwn = Math.trunc(own);
        built[k] = truncOwn;
        const nextTotal = lastUnitTotal + truncOwn;
        if (
          lastUnitTotalErrScale === 0 &&
          Number.isSafeInteger(truncOwn) &&
          Number.isSafeInteger(nextTotal)
        ) {
          lastUnitTotal = nextTotal;
        } else {
          lastUnitTotalErrScale =
            lastUnitTotalErrScale === 0
              ? Math.abs(lastUnitTotal) + Math.abs(truncOwn)
              : lastUnitTotalErrScale + Math.abs(truncOwn);
          lastUnitTotal = nextTotal;
        }
      } else {
        accumulated[k] = 0;
        built[k] = own;
        lastUnitTotal += own;
        lastUnitTotalErrScale = Infinity;
      }
    }

    // Anything leftover gets converted to the last unit
    for (const key in accumulated) {
      const av = accumulated[key];
      if (av !== 0 && Number.isFinite(av)) {
        let toAdd;
        if (key === lastUnit) {
          toAdd = av;
        } else {
          const conv = matrix[lastUnit] && matrix[lastUnit][key];
          if (!isValidConversionFactor(conv)) {
            continue;
          }
          toAdd = av / conv;
          lastUnitTouchedByConversion = true;
          convertedAbsInLastUnit += Math.abs(toAdd);
        }
        built[lastUnit] += toAdd;
        const nextTotal = lastUnitTotal + toAdd;
        if (
          lastUnitTotalErrScale === 0 &&
          Number.isSafeInteger(toAdd) &&
          Number.isSafeInteger(nextTotal)
        ) {
          lastUnitTotal = nextTotal;
        } else {
          lastUnitTotalErrScale =
            lastUnitTotalErrScale === 0
              ? Math.abs(lastUnitTotal) + Math.abs(toAdd)
              : lastUnitTotalErrScale + Math.abs(toAdd);
          lastUnitTotal = nextTotal;
        }
      }
    }

    if (lastUnitTouchedByConversion) {
      built[lastUnit] = snapFloatingPointWithScale(built[lastUnit], convertedAbsInLastUnit);
    }

    if (Number.isNaN(lastUnitTotal)) {
      for (let p = 0; p < targetUnits.length; p++) {
        if (built[targetUnits[p]] === 0) built[targetUnits[p]] = 0;
      }
      return clone(this, { values: built }, true);
    }

    // Exact-zero cancellation check: only apply fuzzy tolerance on inexact/floating-point error scale
    const arithErrScale = Math.max(lastUnitTotalErrScale, convertedAbsInLastUnit, ownFracErrScale);
    const zeroErrTol = 4 * Number.EPSILON * arithErrScale + inputRepErr;
    const isZeroTotal =
      lastUnitTotal === 0 ||
      (Number.isFinite(zeroErrTol) && zeroErrTol > 0 && Math.abs(lastUnitTotal) <= zeroErrTol);

    if (isZeroTotal) {
      for (let p = 0; p < targetUnits.length; p++) {
        built[targetUnits[p]] = 0;
      }
      return clone(this, { values: built }, true);
    }

    const overallSign = Math.sign(lastUnitTotal);

    // Pass 2: Bottom-up sign redistribution using Math.ceil so sub-unit fractions borrow 1
    for (let p = targetUnits.length - 1; p >= 1; p--) {
      const unit = targetUnits[p];
      const unitValue = built[unit];
      const unitSign = Math.sign(unitValue);
      if (unitSign !== 0 && unitSign !== overallSign && Number.isFinite(unitValue)) {
        const higherUnit = targetUnits[p - 1];
        const conv = matrix[higherUnit] && matrix[higherUnit][unit];
        if (isValidConversionFactor(conv)) {
          const toBorrow = Math.ceil(Math.abs(unitValue) / conv) * unitSign;
          const borrowed = scaleMatrixValue(
            isAccurate,
            orderedUnits.indexOf(higherUnit),
            orderedUnits.indexOf(unit),
            toBorrow,
            conv
          );
          if (Number.isFinite(toBorrow) && Number.isFinite(borrowed)) {
            built[higherUnit] += toBorrow;
            built[unit] -= borrowed;
            if (
              !isExactMatrixProduct(
                isAccurate,
                orderedUnits.indexOf(higherUnit),
                orderedUnits.indexOf(unit),
                toBorrow,
                conv,
                borrowed
              )
            ) {
              if (unit === lastUnit) {
                lastUnitTouchedByConversion = true;
                convertedAbsInLastUnit += Math.abs(borrowed);
              } else {
                const toLast = matrix[unit] && matrix[unit][lastUnit];
                if (isValidConversionFactor(toLast)) {
                  convertedAbsInLastUnit += Math.abs(borrowed) * toLast;
                }
              }
            }
            if (Math.sign(built[unit]) === unitSign) {
              built[unit] = 0;
            }
          }
        }
      }
    }

    // Pass 2b: Top-down O(k) opposing-sign push for cascading negative lower units
    for (let p = 0; p < targetUnits.length - 1; p++) {
      const unit = targetUnits[p];
      const unitValue = built[unit];
      const unitSign = Math.sign(unitValue);
      if (unitSign !== 0 && unitSign !== overallSign && Number.isFinite(unitValue)) {
        const smallerUnit = targetUnits[p + 1];
        const conv = matrix[unit] && matrix[unit][smallerUnit];
        if (isValidConversionFactor(conv)) {
          const pushed = scaleMatrixValue(
            isAccurate,
            orderedUnits.indexOf(unit),
            orderedUnits.indexOf(smallerUnit),
            unitValue,
            conv
          );
          if (Number.isFinite(pushed)) {
            built[smallerUnit] += pushed;
            built[unit] = 0;
            if (
              !isExactMatrixProduct(
                isAccurate,
                orderedUnits.indexOf(unit),
                orderedUnits.indexOf(smallerUnit),
                unitValue,
                conv,
                pushed
              )
            ) {
              if (smallerUnit === lastUnit) {
                lastUnitTouchedByConversion = true;
                convertedAbsInLastUnit += Math.abs(pushed);
              } else {
                const toLast = matrix[smallerUnit] && matrix[smallerUnit][lastUnit];
                if (isValidConversionFactor(toLast)) {
                  convertedAbsInLastUnit += Math.abs(pushed) * toLast;
                }
              }
            }
          }
        }
      }
    }

    if (Math.sign(built[lastUnit]) === -overallSign) {
      built[lastUnit] = 0;
    }

    // Pass 3 & Pass 4 convergence loop with hard iteration cap
    const maxIter = targetUnits.length * 4 + 16;
    for (let pass = 0; pass < maxIter; pass++) {
      let changed = false;

      // Pass 3: Distribute fractional parts of non-last target units downward
      for (let p = 0; p < targetUnits.length - 1; p++) {
        const unit = targetUnits[p];
        const rawVal = built[unit];
        if (!Number.isFinite(rawVal)) continue;
        const toLast = matrix[unit] && matrix[unit][lastUnit];
        const unitScale = isValidConversionFactor(toLast) ? convertedAbsInLastUnit / toLast : 0;
        const unitValue = snapFloatingPointWithScale(rawVal, unitScale);
        if (unitValue !== rawVal) {
          built[unit] = unitValue;
        }
        if (!Number.isInteger(unitValue)) {
          const smallerUnit = targetUnits[p + 1];
          const conv = matrix[unit] && matrix[unit][smallerUnit];
          if (isValidConversionFactor(conv)) {
            const unitFrac = unitValue % 1;
            const pushed = unitFrac * conv;
            if (Number.isFinite(pushed)) {
              built[unit] = Math.trunc(unitValue);
              built[smallerUnit] += pushed;
              if (smallerUnit === lastUnit) {
                lastUnitTouchedByConversion = true;
              }
              changed = true;
            }
          }
        }
      }

      if (lastUnitTouchedByConversion && Number.isFinite(built[lastUnit])) {
        const snappedLast = snapFloatingPointWithScale(built[lastUnit], convertedAbsInLastUnit);
        if (snappedLast !== built[lastUnit]) {
          built[lastUnit] = snappedLast;
        }
      }

      // Pass 4a: Single-unit carry from smaller target unit into larger target unit (bottom-up
      // so adjacent carries resolve before higher non-transitive ratios)
      for (let p = targetUnits.length - 2; p >= 0; p--) {
        const unit = targetUnits[p];
        for (let q = p + 1; q < targetUnits.length; q++) {
          const ak = targetUnits[q];
          const av = built[ak];
          const conv = matrix[unit] && matrix[unit][ak];
          if (!Number.isFinite(av) || !isValidConversionFactor(conv)) continue;
          const toConvert = Math.trunc(av / conv);
          const sub =
            toConvert !== 0 && Number.isFinite(toConvert)
              ? scaleMatrixValue(
                  isAccurate,
                  orderedUnits.indexOf(unit),
                  orderedUnits.indexOf(ak),
                  toConvert,
                  conv
                )
              : NaN;
          if (toConvert !== 0 && Number.isFinite(toConvert) && Number.isFinite(sub)) {
            const nextAv = av - sub;
            if (nextAv !== av) {
              built[unit] += toConvert;
              built[ak] = Math.sign(nextAv) === -overallSign ? 0 : nextAv;
              if (
                !isExactMatrixProduct(
                  isAccurate,
                  orderedUnits.indexOf(unit),
                  orderedUnits.indexOf(ak),
                  toConvert,
                  conv,
                  sub
                )
              ) {
                if (ak === lastUnit) {
                  lastUnitTouchedByConversion = true;
                  convertedAbsInLastUnit += Math.abs(sub);
                } else {
                  const toLast = matrix[ak] && matrix[ak][lastUnit];
                  if (isValidConversionFactor(toLast)) {
                    convertedAbsInLastUnit += Math.abs(sub) * toLast;
                  }
                }
              }
              changed = true;
            }
          }
        }
      }

      if (changed) continue;

      // Pass 4b: Combined multi-unit tail carry evaluated in lastUnit scale (transitive tails only)
      for (let p = 0; p < targetUnits.length - 2; p++) {
        const unit = targetUnits[p];
        const unitInLast = matrix[unit] && matrix[unit][lastUnit];
        if (!isValidConversionFactor(unitInLast)) continue;

        const lastVal = built[lastUnit];
        let tailInt = 0;
        let validTail = Number.isFinite(lastVal);
        let exactTail = Number.isInteger(unitInLast);
        for (let q = p + 1; q < targetUnits.length - 1; q++) {
          const qUnit = targetUnits[q];
          const qVal = built[qUnit];
          const qToLast = matrix[qUnit] && matrix[qUnit][lastUnit];
          if (!Number.isFinite(qVal) || !isValidConversionFactor(qToLast)) {
            validTail = false;
            break;
          }
          if (!isAccurate && qVal !== 0) {
            const unitToQ = matrix[unit] && matrix[unit][qUnit];
            if (
              isValidConversionFactor(unitToQ) &&
              Math.abs(unitToQ * qToLast - unitInLast) > 16 * Number.EPSILON * unitInLast
            ) {
              validTail = false;
              break;
            }
          }
          const qInLast = scaleMatrixValue(
            isAccurate,
            orderedUnits.indexOf(qUnit),
            lastOrderIdx,
            qVal,
            qToLast
          );
          if (
            !isExactMatrixProduct(
              isAccurate,
              orderedUnits.indexOf(qUnit),
              lastOrderIdx,
              qVal,
              qToLast,
              qInLast
            )
          ) {
            exactTail = false;
          }
          tailInt += qInLast;
        }

        if (!validTail || !Number.isFinite(tailInt)) continue;

        const absTailInt = overallSign * tailInt;
        const absLast = overallSign * lastVal;
        if (absTailInt < 0 || absLast < 0) continue;

        const tailCarry = Math.floor(absTailInt / unitInLast);
        const remInt = absTailInt - tailCarry * unitInLast;
        const needed = unitInLast - remInt;

        let carryMag = tailCarry;
        let remMag;
        if (absLast >= needed) {
          const extraCarry = 1 + Math.floor((absLast - needed) / unitInLast);
          carryMag += extraCarry;
          remMag = absLast - needed - (extraCarry - 1) * unitInLast;
        } else {
          remMag = remInt + absLast;
        }

        if (carryMag > 0 && Number.isFinite(carryMag) && Number.isFinite(remMag)) {
          const carry = overallSign * carryMag;
          const rem = remMag <= 0 ? 0 : overallSign * remMag;
          built[unit] += carry;
          for (let q = p + 1; q < targetUnits.length - 1; q++) {
            built[targetUnits[q]] = 0;
          }
          built[lastUnit] = rem;
          if (
            !exactTail ||
            !isExactMatrixProduct(
              isAccurate,
              orderedUnits.indexOf(unit),
              lastOrderIdx,
              carryMag,
              unitInLast,
              carryMag * unitInLast
            )
          ) {
            lastUnitTouchedByConversion = true;
            convertedAbsInLastUnit += carryMag * unitInLast;
          }
          changed = true;
        }
      }

      if (!changed) break;
    }

    // Final -0 cleanup
    if (Math.sign(built[lastUnit]) === -overallSign) {
      built[lastUnit] = 0;
    }
    for (let p = 0; p < targetUnits.length; p++) {
      const u = targetUnits[p];
      if (built[u] === 0) built[u] = 0;
    }

    return clone(this, { values: built }, true);
  }

  /**
   * Shift this Duration to all available units.
   * Same as shiftTo("years", "months", "weeks", "days", "hours", "minutes", "seconds", "milliseconds")
   * @return {Duration}
   */
  shiftToAll() {
    if (!this.isValid) return this;
    return this.shiftTo(
      "years",
      "months",
      "weeks",
      "days",
      "hours",
      "minutes",
      "seconds",
      "milliseconds"
    );
  }

  /**
   * Return the negative of this Duration.
   * @example Duration.fromObject({ hours: 1, seconds: 30 }).negate().toObject() //=> { hours: -1, seconds: -30 }
   * @return {Duration}
   */
  negate() {
    if (!this.isValid) return this;
    const negated = {};
    for (const k of Object.keys(this.values)) {
      negated[k] = this.values[k] === 0 ? 0 : -this.values[k];
    }
    return clone(this, { values: negated }, true);
  }

  /**
   * Removes all units with values equal to 0 from this Duration.
   * @example Duration.fromObject({ years: 2, days: 0, hours: 0, minutes: 0 }).removeZeros().toObject() //=> { years: 2 }
   * @return {Duration}
   */
  removeZeros() {
    if (!this.isValid) return this;
    const vals = removeZeroes(this.values);
    return clone(this, { values: vals }, true);
  }

  /**
   * Get the years.
   * @type {number}
   */
  get years() {
    return this.isValid ? this.values.years || 0 : NaN;
  }

  /**
   * Get the quarters.
   * @type {number}
   */
  get quarters() {
    return this.isValid ? this.values.quarters || 0 : NaN;
  }

  /**
   * Get the months.
   * @type {number}
   */
  get months() {
    return this.isValid ? this.values.months || 0 : NaN;
  }

  /**
   * Get the weeks
   * @type {number}
   */
  get weeks() {
    return this.isValid ? this.values.weeks || 0 : NaN;
  }

  /**
   * Get the days.
   * @type {number}
   */
  get days() {
    return this.isValid ? this.values.days || 0 : NaN;
  }

  /**
   * Get the hours.
   * @type {number}
   */
  get hours() {
    return this.isValid ? this.values.hours || 0 : NaN;
  }

  /**
   * Get the minutes.
   * @type {number}
   */
  get minutes() {
    return this.isValid ? this.values.minutes || 0 : NaN;
  }

  /**
   * Get the seconds.
   * @return {number}
   */
  get seconds() {
    return this.isValid ? this.values.seconds || 0 : NaN;
  }

  /**
   * Get the milliseconds.
   * @return {number}
   */
  get milliseconds() {
    return this.isValid ? this.values.milliseconds || 0 : NaN;
  }

  /**
   * Returns whether the Duration is invalid. Invalid durations are returned by diff operations
   * on invalid DateTimes or Intervals.
   * @return {boolean}
   */
  get isValid() {
    return this.invalid === null;
  }

  /**
   * Returns an error code if this Duration became invalid, or null if the Duration is valid
   * @return {string}
   */
  get invalidReason() {
    return this.invalid ? this.invalid.reason : null;
  }

  /**
   * Returns an explanation of why this Duration became invalid, or null if the Duration is valid
   * @type {string}
   */
  get invalidExplanation() {
    return this.invalid ? this.invalid.explanation : null;
  }

  /**
   * Equality check
   * Two Durations are equal iff they have the same units and the same values for each unit.
   * @param {Duration} other
   * @return {boolean}
   */
  equals(other) {
    if (!this.isValid || !Duration.isDuration(other) || !other.isValid) {
      return false;
    }

    if (!this.loc.equals(other.loc)) {
      return false;
    }

    function eq(v1, v2) {
      // Consider 0 and undefined as equal
      if (v1 === undefined || v1 === 0) return v2 === undefined || v2 === 0;
      return v1 === v2;
    }

    for (const u of orderedUnits) {
      if (!eq(this.values[u], other.values[u])) {
        return false;
      }
    }
    return true;
  }
}
