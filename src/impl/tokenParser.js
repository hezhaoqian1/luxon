import { parseMillis, isUndefined, untruncateYear, signedOffset, hasOwnProperty } from "./util.js";
import Formatter from "./formatter.js";
import FixedOffsetZone from "../zones/fixedOffsetZone.js";
import IANAZone from "../zones/IANAZone.js";
import DateTime from "../datetime.js";
import { digitRegex, normalizeDigits, parseDigits } from "./digits.js";
import { ConflictingSpecificationError } from "../errors.js";

const MISSING_FTP = "missing Intl.DateTimeFormat.formatToParts support";

function intUnit(regex, post = (i) => i) {
  return { regex, deser: ([s]) => post(parseDigits(s)) };
}

function isTurkicLocale(locale) {
  if (!locale) {
    return false;
  }
  const lower = locale.toLowerCase();
  return lower === "tr" || lower.startsWith("tr-") || lower === "az" || lower.startsWith("az-");
}

function fixListRegex(s, turkicCase = false) {
  let re = s
    .replace(/[\\^$*+?()[\]{}|]/g, "\\$&") // escape regex metacharacters
    .replace(/\./g, "\\.?") // make dots optional and also make them literal
    .replace(/\s/g, "\\s"); // make all whitespace literals into any-whitespace-here markers
  if (turkicCase) {
    re = re.replace(/[i\u0130\u0131I]/g, (ch) =>
      ch === "i" || ch === "\u0130" ? "[i\u0130]" : "[I\u0131]"
    );
  }
  return re;
}

function stripInsensitivities(s, turkicCase = false) {
  const cleaned = s
    .replace(/\./g, "") // ignore dots that were made optional
    .replace(/\s/g, " "); // replace other whitespace with simple spaces
  return turkicCase ? cleaned.toLocaleLowerCase("tr") : cleaned.toLowerCase();
}

function buildOneOf(entries, loc) {
  const turkicCase = isTurkicLocale(loc && loc.locale);
  const lookupDefault = new Map();
  const lookupLoc = turkicCase ? new Map() : null;
  const seenRegex = new Set();
  const deduped = [];

  for (let i = 0; i < entries.length; i++) {
    const { raw, value } = entries[i];
    if (!raw) {
      continue;
    }
    const defaultKey = stripInsensitivities(raw, false);
    const locKey = turkicCase ? stripInsensitivities(raw, true) : null;
    const existingDefault = lookupDefault.get(defaultKey);
    const existingLoc = turkicCase ? lookupLoc.get(locKey) : undefined;

    if (existingDefault === undefined) {
      lookupDefault.set(defaultKey, value);
    }
    if (turkicCase && existingLoc === undefined) {
      lookupLoc.set(locKey, value);
    }

    const mapsHere = turkicCase
      ? existingLoc === undefined || existingLoc === value
      : existingDefault === undefined || existingDefault === value;
    if (mapsHere) {
      const re = fixListRegex(raw, turkicCase);
      if (!seenRegex.has(re)) {
        seenRegex.add(re);
        deduped.push({
          raw,
          re,
          strippedLen: (turkicCase ? locKey : defaultKey).length,
        });
      }
    }
  }

  deduped.sort((a, b) => b.strippedLen - a.strippedLen || b.raw.length - a.raw.length);

  return {
    regex: RegExp(deduped.map((item) => item.re).join("|")),
    deser: ([s]) => {
      if (lookupLoc) {
        const valLoc = lookupLoc.get(stripInsensitivities(s, true));
        if (valLoc !== undefined) {
          return valLoc;
        }
      }
      const val = lookupDefault.get(stripInsensitivities(s, false));
      return val === undefined ? NaN : val;
    },
    rejectNaN: true,
  };
}

function oneOf(strings, startIndex, loc) {
  if (strings === null) {
    return null;
  }
  return buildOneOf(
    strings.map((raw, idx) => ({ raw, value: idx + startIndex })),
    loc
  );
}

function monthFormatOneOf(loc, length) {
  const primary = loc.months(length, true);
  if (primary === null) {
    return null;
  }
  const withYear =
    typeof loc.monthsFormatWithYear === "function" ? loc.monthsFormatWithYear(length) : null;
  if (!withYear || withYear.length !== primary.length) {
    return oneOf(primary, 1, loc);
  }
  const turkicCase = isTurkicLocale(loc && loc.locale);
  let hasAlternate = false;
  for (let i = 0; i < primary.length; i++) {
    if (
      withYear[i] &&
      (!primary[i] ||
        stripInsensitivities(withYear[i], turkicCase) !==
          stripInsensitivities(primary[i], turkicCase) ||
        stripInsensitivities(withYear[i], false) !== stripInsensitivities(primary[i], false) ||
        fixListRegex(withYear[i], turkicCase) !== fixListRegex(primary[i], turkicCase))
    ) {
      hasAlternate = true;
      break;
    }
  }
  if (!hasAlternate) {
    return oneOf(primary, 1, loc);
  }
  const entries = [];
  for (let i = 0; i < primary.length; i++) {
    if (primary[i]) {
      entries.push({ raw: primary[i], value: i + 1 });
    }
  }
  for (let i = 0; i < withYear.length; i++) {
    if (withYear[i]) {
      entries.push({ raw: withYear[i], value: i + 1 });
    }
  }
  return buildOneOf(entries, loc);
}

function offset(regex, groups) {
  return {
    regex,
    deser: ([, h, m, h2, m2]) => {
      const hour = h || h2;
      const min = m || m2;
      const hRaw = hour ? hour.slice(1) : "";
      const mRaw = min || "";
      const digits = hour || min ? normalizeDigits(hRaw + mRaw) : null;
      if ((hour || min) && digits === null) {
        return NaN;
      }
      const hDigits = hour ? digits.slice(0, hRaw.length) : hour;
      const mDigits = min ? digits.slice(hRaw.length) : min;
      if ((hDigits && parseInt(hDigits, 10) > 23) || (mDigits && parseInt(mDigits, 10) > 59)) {
        return NaN;
      }
      return signedOffset(hour ? hour[0] + hDigits : hour, mDigits) || 0;
    },
    groups,
    rejectNaN: true,
  };
}

function offsetUnit(loc, oneOrTwo, two, colon) {
  const minPart = (twoSrc) => (colon ? `(?::(${twoSrc}))?` : `(${twoSrc})?`);
  const ascii = `([+-]\\d{1,2})${minPart("\\d{2}")}`;
  if (oneOrTwo.source === "\\d{1,2}") {
    return offset(new RegExp(ascii), 2);
  }
  let nativeOneOrTwo = oneOrTwo;
  let nativeTwo = two;
  if (
    loc &&
    loc.explicitNumberingSystem === false &&
    typeof loc.resolvedNumberingSystem === "function"
  ) {
    const resolvedLoc = { numberingSystem: loc.resolvedNumberingSystem() };
    nativeOneOrTwo = digitRegex(resolvedLoc, "{1,2}");
    nativeTwo = digitRegex(resolvedLoc, "{2}");
  }
  if (nativeOneOrTwo.source === "\\d{1,2}") {
    return offset(new RegExp(ascii), 2);
  }
  const native = `([+-]${nativeOneOrTwo.source})${minPart(nativeTwo.source)}`;
  return offset(new RegExp(`(?:${ascii}|${native})`), 4);
}

function digitString(regex) {
  return {
    regex,
    deser: ([s]) => {
      const normalized = normalizeDigits(s);
      return normalized === null ? s : normalized;
    },
  };
}

function simple(regex) {
  return { regex, deser: ([s]) => s };
}

const SPACE_SEPARATOR_REGEX = /[ \u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/;
const SPACE_SEPARATOR_CLASS = "[ \\u00A0\\u1680\\u2000-\\u200A\\u202F\\u205F\\u3000]";

function escapeToken(value) {
  return value.replace(/[\-\[\]{}()*+?.,\\\^$|#\s]/g, (ch) =>
    SPACE_SEPARATOR_REGEX.test(ch) ? SPACE_SEPARATOR_CLASS : `\\${ch}`
  );
}

/**
 * @param token
 * @param {Locale} loc
 * @ignore
 */
function unitForToken(token, loc) {
  const one = digitRegex(loc),
    two = digitRegex(loc, "{2}"),
    three = digitRegex(loc, "{3}"),
    four = digitRegex(loc, "{4}"),
    six = digitRegex(loc, "{6}"),
    oneOrTwo = digitRegex(loc, "{1,2}"),
    oneToThree = digitRegex(loc, "{1,3}"),
    oneToSix = digitRegex(loc, "{1,6}"),
    oneToNine = digitRegex(loc, "{1,9}"),
    twoToFour = digitRegex(loc, "{2,4}"),
    fourToSix = digitRegex(loc, "{4,6}"),
    literal = (t) => ({ regex: RegExp(escapeToken(t.val)), deser: ([s]) => s, literal: true }),
    unitate = (t) => {
      if (token.literal) {
        return literal(t);
      }
      switch (t.val) {
        // era
        case "G":
          return oneOf(loc.eras("short"), 0, loc);
        case "GG":
          return oneOf(loc.eras("long"), 0, loc);
        // years
        case "y":
          return intUnit(oneToSix);
        case "yy":
          return intUnit(twoToFour, untruncateYear);
        case "yyyy":
          return intUnit(four);
        case "yyyyy":
          return intUnit(fourToSix);
        case "yyyyyy":
          return intUnit(six);
        // months
        case "M":
          return intUnit(oneOrTwo);
        case "MM":
          return intUnit(two);
        case "MMM":
          return monthFormatOneOf(loc, "short");
        case "MMMM":
          return monthFormatOneOf(loc, "long");
        case "L":
          return intUnit(oneOrTwo);
        case "LL":
          return intUnit(two);
        case "LLL":
          return oneOf(loc.months("short", false), 1, loc);
        case "LLLL":
          return oneOf(loc.months("long", false), 1, loc);
        // dates
        case "d":
          return intUnit(oneOrTwo);
        case "dd":
          return intUnit(two);
        // ordinals
        case "o":
          return intUnit(oneToThree);
        case "ooo":
          return intUnit(three);
        // time
        case "HH":
          return intUnit(two);
        case "H":
          return intUnit(oneOrTwo);
        case "hh":
          return intUnit(two);
        case "h":
          return intUnit(oneOrTwo);
        case "mm":
          return intUnit(two);
        case "m":
          return intUnit(oneOrTwo);
        case "q":
          return intUnit(oneOrTwo);
        case "qq":
          return intUnit(two);
        case "s":
          return intUnit(oneOrTwo);
        case "ss":
          return intUnit(two);
        case "S":
          return intUnit(oneToThree);
        case "SSS":
          return intUnit(three);
        case "u":
          return digitString(oneToNine);
        case "uu":
          return digitString(oneOrTwo);
        case "uuu":
          return digitString(one);
        // meridiem
        case "a":
          return oneOf(loc.meridiems(), 0, loc);
        // weekYear (k)
        case "kkkk":
          return intUnit(four);
        case "kk":
          return intUnit(twoToFour, untruncateYear);
        // weekNumber (W)
        case "W":
          return intUnit(oneOrTwo);
        case "WW":
          return intUnit(two);
        // weekdays
        case "E":
        case "c":
          return intUnit(one);
        case "EEE":
          return oneOf(loc.weekdays("short", true), 1, loc);
        case "EEEE":
          return oneOf(loc.weekdays("long", true), 1, loc);
        case "ccc":
          return oneOf(loc.weekdays("short", false), 1, loc);
        case "cccc":
          return oneOf(loc.weekdays("long", false), 1, loc);
        // offset/zone
        case "Z":
        case "ZZ":
          return offsetUnit(loc, oneOrTwo, two, true);
        case "ZZZ":
          return offsetUnit(loc, oneOrTwo, two, false);
        // we don't support ZZZZ (PST) or ZZZZZ (Pacific Standard Time) in parsing
        // because we don't have any way to figure out what they are
        case "z":
          return simple(/utc[+-](?:[01]?\d|2[0-3]):[0-5]\d|[a-z][a-z0-9_+/-]{0,255}?/i);
        // this special-case "token" represents a place where a macro-token expanded into a white-space literal
        // in this case we accept any non-newline white-space
        case " ":
          return simple(/[^\S\n\r]/);
        default:
          return literal(t);
      }
    };

  const unit = unitate(token) || {
    invalidReason: MISSING_FTP,
  };

  unit.token = token;

  return unit;
}

const partTypeStyleToTokenVal = {
  year: {
    "2-digit": "yy",
    numeric: "yyyyy",
  },
  month: {
    numeric: "M",
    "2-digit": "MM",
    short: "MMM",
    long: "MMMM",
  },
  day: {
    numeric: "d",
    "2-digit": "dd",
  },
  weekday: {
    short: "EEE",
    long: "EEEE",
  },
  dayperiod: "a",
  dayPeriod: "a",
  hour12: {
    numeric: "h",
    "2-digit": "hh",
  },
  hour24: {
    numeric: "H",
    "2-digit": "HH",
  },
  minute: {
    numeric: "m",
    "2-digit": "mm",
  },
  second: {
    numeric: "s",
    "2-digit": "ss",
  },
  timeZoneName: {
    long: "ZZZZZ",
    short: "ZZZ",
  },
};

function tokenForPart(part, formatOpts, resolvedOpts) {
  const { type, value } = part;

  if (type === "literal") {
    const isSpace = /^\s+$/.test(value);
    return {
      literal: !isSpace,
      val: isSpace ? " " : value,
    };
  }

  const style = formatOpts[type];

  // The user might have explicitly specified hour12 or hourCycle
  // if so, respect their decision
  // if not, refer back to the resolvedOpts, which are based on the locale
  let actualType = type;
  if (type === "hour") {
    if (formatOpts.hour12 != null) {
      actualType = formatOpts.hour12 ? "hour12" : "hour24";
    } else if (formatOpts.hourCycle != null) {
      if (formatOpts.hourCycle === "h11" || formatOpts.hourCycle === "h12") {
        actualType = "hour12";
      } else {
        actualType = "hour24";
      }
    } else {
      // tokens only differentiate between 24 hours or not,
      // so we do not need to check hourCycle here, which is less supported anyways
      actualType = resolvedOpts.hour12 ? "hour12" : "hour24";
    }
  }
  let val = partTypeStyleToTokenVal[actualType];
  if (typeof val === "object") {
    val = val[style];
  }

  if (val) {
    return {
      literal: false,
      val,
    };
  }

  return undefined;
}

function buildRegex(units) {
  const re = units.map((u) => u.regex).reduce((f, r) => `${f}(${r.source})`, "");
  return [`^${re}$`, units];
}

function match(input, regex, handlers) {
  const matches = input.match(regex);

  if (matches) {
    const all = {};
    let matchIndex = 1;
    for (const i in handlers) {
      if (hasOwnProperty(handlers, i)) {
        const h = handlers[i],
          groups = h.groups ? h.groups + 1 : 1;
        if (!h.literal && h.token) {
          const val = h.deser(matches.slice(matchIndex, matchIndex + groups));
          if (h.rejectNaN && Number.isNaN(val)) {
            return [null, {}];
          }
          all[h.token.val[0]] = val;
        }
        matchIndex += groups;
      }
    }
    return [matches, all];
  } else {
    return [matches, {}];
  }
}

const fixedOffsetZoneRegex = /^utc(?:([+-](?:[01]?\d|2[0-3]))(?::([0-5]\d))?)?$/i;

function parseZoneToken(z) {
  const fixedMatch = fixedOffsetZoneRegex.exec(z);
  if (fixedMatch) {
    return FixedOffsetZone.instance(signedOffset(fixedMatch[1], fixedMatch[2]) || 0);
  }
  return IANAZone.create(z);
}

function dateTimeFromMatches(matches) {
  const toField = (token) => {
    switch (token) {
      case "S":
        return "millisecond";
      case "s":
        return "second";
      case "m":
        return "minute";
      case "h":
      case "H":
        return "hour";
      case "d":
        return "day";
      case "o":
        return "ordinal";
      case "L":
      case "M":
        return "month";
      case "y":
        return "year";
      case "E":
      case "c":
        return "weekday";
      case "W":
        return "weekNumber";
      case "k":
        return "weekYear";
      case "q":
        return "quarter";
      default:
        return null;
    }
  };

  let zone = null;
  let specificOffset;
  if (!isUndefined(matches.z)) {
    zone = parseZoneToken(matches.z);
  }

  if (!isUndefined(matches.Z)) {
    if (Number.isNaN(matches.Z)) {
      return [null, null, undefined, undefined];
    }
    if (!zone) {
      zone = new FixedOffsetZone(matches.Z);
    }
    specificOffset = matches.Z;
  }

  if (!isUndefined(matches.q)) {
    matches.M = (matches.q - 1) * 3 + 1;
  }

  let hourInvalidReason;

  if (!isUndefined(matches.h)) {
    if (!isUndefined(matches.a) && (matches.h < 1 || matches.h > 12)) {
      // "h" is the 12-hour token, so when a meridiem ("a") is also present the
      // hour must be within [1, 12]. Anything else (e.g. "18:30 AM") is not a
      // valid 12-hour time, so the result is invalid.
      hourInvalidReason = `the 12-hour value "${matches.h}" is not in the [1, 12] range`;
    } else if (matches.h < 12 && matches.a === 1) {
      matches.h += 12;
    } else if (matches.h === 12 && matches.a === 0) {
      matches.h = 0;
    }
  }

  if (matches.G === 0 && matches.y) {
    matches.y = -matches.y;
  }

  if (!isUndefined(matches.u)) {
    const millis = parseMillis(matches.u);
    if (Number.isNaN(millis)) {
      return [null, null, undefined, undefined];
    }
    matches.S = millis;
  }

  const vals = Object.keys(matches).reduce((r, k) => {
    const f = toField(k);
    if (f) {
      r[f] = matches[k];
    }

    return r;
  }, {});

  return [vals, zone, specificOffset, hourInvalidReason];
}

let dummyDateTimeCache = null;

function getDummyDateTime() {
  if (!dummyDateTimeCache) {
    dummyDateTimeCache = DateTime.fromMillis(1555555555555, { zone: "utc", locale: "en-US" });
  }

  return dummyDateTimeCache;
}

function maybeExpandMacroToken(token, locale) {
  if (token.literal) {
    return token;
  }

  const formatOpts = Formatter.macroTokenToFormatOpts(token.val);
  const tokens = formatOptsToTokens(formatOpts, locale);

  if (tokens == null || tokens.includes(undefined)) {
    return token;
  }

  return tokens;
}

export function expandMacroTokens(tokens, locale) {
  return Array.prototype.concat(...tokens.map((t) => maybeExpandMacroToken(t, locale)));
}

/**
 * @private
 */

export class TokenParser {
  constructor(locale, format) {
    this.locale = locale;
    this.format = format;
    this.tokens = expandMacroTokens(Formatter.parseFormat(format), locale);
    this.units = this.tokens.map((t) => unitForToken(t, locale));
    this.disqualifyingUnit = this.units.find((t) => t.invalidReason);

    if (!this.disqualifyingUnit) {
      const [regexString, handlers] = buildRegex(this.units);
      this.regex = RegExp(regexString, "i");
      this.handlers = handlers;
    }
  }

  explainFromTokens(input) {
    if (!this.isValid) {
      return { input, tokens: this.tokens, invalidReason: this.invalidReason };
    } else {
      const [rawMatches, matches] = match(input, this.regex, this.handlers),
        [result, zone, specificOffset, parseInvalidReason] = matches
          ? dateTimeFromMatches(matches)
          : [null, null, undefined, undefined];
      if (hasOwnProperty(matches, "a") && hasOwnProperty(matches, "H")) {
        throw new ConflictingSpecificationError(
          "Can't include meridiem when specifying 24-hour format"
        );
      }
      return {
        input,
        tokens: this.tokens,
        regex: this.regex,
        rawMatches,
        matches,
        result,
        zone,
        specificOffset,
        invalidReason: parseInvalidReason,
      };
    }
  }

  get isValid() {
    return !this.disqualifyingUnit;
  }

  get invalidReason() {
    return this.disqualifyingUnit ? this.disqualifyingUnit.invalidReason : null;
  }
}

export function explainFromTokens(locale, input, format) {
  const parser = new TokenParser(locale, format);
  return parser.explainFromTokens(input);
}

export function parseFromTokens(locale, input, format) {
  const { result, zone, specificOffset, invalidReason } = explainFromTokens(locale, input, format);
  return [result, zone, specificOffset, invalidReason];
}

export function formatOptsToTokens(formatOpts, locale) {
  if (!formatOpts) {
    return null;
  }

  const dummy = getDummyDateTime();
  const formatter = Formatter.create(locale, formatOpts);
  const df = formatter.dtFormatter(dummy);
  const parts = df.formatToParts();
  const resolvedOpts = df.resolvedOptions();
  const tokens = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    tokens.push(tokenForPart(part, formatOpts, resolvedOpts));

    if (
      part.type === "month" &&
      (formatOpts.month === "short" || formatOpts.month === "long") &&
      i + 1 < parts.length &&
      parts[i + 1].type === "literal"
    ) {
      const months = locale.months(formatOpts.month, true);
      const monthLabel = months && months[dummy.month - 1];
      if (
        monthLabel &&
        monthLabel.length > part.value.length &&
        monthLabel.startsWith(part.value)
      ) {
        const suffix = monthLabel.slice(part.value.length);
        const nextVal = parts[i + 1].value;
        if (nextVal.startsWith(suffix)) {
          const remainder = nextVal.slice(suffix.length);
          i++;
          if (remainder.length > 0) {
            tokens.push(
              tokenForPart({ type: "literal", value: remainder }, formatOpts, resolvedOpts)
            );
          }
        }
      }
    }
  }

  return tokens;
}
