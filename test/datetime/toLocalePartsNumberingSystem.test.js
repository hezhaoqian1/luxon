/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, IANAZone, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

class WrappedIANAZone extends Zone {
  constructor(name) {
    super();
    this.inner = IANAZone.create(name);
    this.receivedLocales = [];
  }

  get type() {
    return "wrapped-iana";
  }

  get name() {
    return this.inner.name;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return this.inner.isValid;
  }

  offsetName(ts, opts) {
    this.receivedLocales.push(opts && opts.locale);
    return this.inner.offsetName(ts, opts);
  }

  formatOffset(ts, format) {
    return this.inner.formatOffset(ts, format);
  }

  offset(ts) {
    return this.inner.offset(ts);
  }

  equals(other) {
    return other instanceof WrappedIANAZone && other.name === this.name;
  }
}

function joinParts(parts) {
  return parts.map((p) => p.value).join("");
}

function captureError(fn) {
  try {
    fn();
    return null;
  } catch (e) {
    return e;
  }
}

describe("DateTime#toLocaleParts numberingSystem option matches toLocaleString / ECMA-402", () => {
  test("unrecognized numberingSystem ('bogus', 'zzzz', null, undefined) preserves instance numberingSystem across zones", () => {
    const systems = [
      { ns: "arab", expectedYear: "٢٠٢٤" },
      { ns: "beng", expectedYear: "২০২৪" },
      { ns: "hanidec", expectedYear: "二〇二四" },
    ];

    for (const { ns, expectedYear } of systems) {
      const ianaDt = DateTime.fromISO("2024-06-15T12:30:00", {
        zone: "Europe/Paris",
        locale: "en-US",
        numberingSystem: ns,
      });
      const utcDt = DateTime.utc(2024, 6, 15, 12, 30, {
        locale: "en-US",
        numberingSystem: ns,
      });
      const fixedWholeDt = DateTime.fromISO("2024-06-15T12:30:00", {
        zone: "UTC+2",
        locale: "en-US",
        numberingSystem: ns,
      });
      const fixedHalfDt = DateTime.fromISO("2024-06-15T12:30:00", {
        zone: "UTC+4:30",
        locale: "en-US",
        numberingSystem: ns,
      });
      const systemDt = DateTime.fromMillis(Date.UTC(2024, 5, 15, 12, 30), {
        zone: "system",
        locale: "en-US",
        numberingSystem: ns,
      });

      for (const dt of [ianaDt, utcDt, fixedWholeDt, fixedHalfDt, systemDt]) {
        for (const fallbackNs of ["bogus", "zzzz", null, undefined]) {
          const yearOpts = { year: "numeric", numberingSystem: fallbackNs };
          const parts = dt.toLocaleParts(yearOpts);
          expect(parts).toEqual([{ type: "year", value: expectedYear }]);
          expect(joinParts(parts)).toBe(dt.toLocaleString(yearOpts));

          const timeOpts = {
            hour: "numeric",
            minute: "2-digit",
            timeZoneName: "short",
            numberingSystem: fallbackNs,
          };
          expect(joinParts(dt.toLocaleParts(timeOpts))).toBe(dt.toLocaleString(timeOpts));
        }
      }

      // Custom Zone receives preserved instance numberingSystem locale (e.g. en-US-u-nu-arab),
      // not wiped to en-US-u-nu-latn
      const wrapped = new WrappedIANAZone("Europe/Paris");
      const customDt = DateTime.fromISO("2024-06-15T12:30:00", {
        zone: wrapped,
        locale: "en-US",
        numberingSystem: ns,
      });
      const tzOpts = {
        year: "numeric",
        hour: "numeric",
        timeZoneName: "short",
        numberingSystem: "bogus",
      };
      const customParts = customDt.toLocaleParts(tzOpts);
      expect(customParts).toEqual(ianaDt.toLocaleParts(tzOpts));
      expect(joinParts(customParts)).toBe(customDt.toLocaleString(tzOpts));
      expect(customParts.find((p) => p.type === "year").value).toBe(expectedYear);
      expect(wrapped.receivedLocales).toEqual([`en-US-u-nu-${ns}`, `en-US-u-nu-${ns}`]);
    }
  });

  test("unrecognized and non-canonical numberingSystem preserves explicit 'latn', embedded -u-nu-, and ECMA-402 case sensitivity", () => {
    const wrapped = new WrappedIANAZone("Europe/Paris");
    const arLatnCustom = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: wrapped,
      locale: "ar-EG",
      numberingSystem: "latn",
    });
    const arLatnIana = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Europe/Paris",
      locale: "ar-EG",
      numberingSystem: "latn",
    });

    const opts = { hour: "numeric", timeZoneName: "short", numberingSystem: "bogus" };
    const customParts = arLatnCustom.toLocaleParts(opts);
    const ianaParts = arLatnIana.toLocaleParts(opts);
    expect(customParts).toEqual(ianaParts);
    expect(joinParts(customParts)).toBe(arLatnCustom.toLocaleString(opts));
    expect(joinParts(customParts)).toContain("12");
    expect(joinParts(customParts)).toContain("+2");
    expect(joinParts(customParts)).not.toMatch(/[٠-٩]/);
    expect(wrapped.receivedLocales).toEqual(["ar-EG-u-nu-latn", "ar-EG-u-nu-latn"]);

    // Embedded -u-nu-arab in locale string is also preserved
    const embedded = DateTime.utc(2024, 6, 15, 12, 30, { locale: "en-US-u-nu-arab" });
    const yearOpts = { year: "numeric", numberingSystem: "bogus" };
    expect(embedded.toLocaleParts(yearOpts)).toEqual([{ type: "year", value: "٢٠٢٤" }]);
    expect(joinParts(embedded.toLocaleParts(yearOpts))).toBe(embedded.toLocaleString(yearOpts));

    // Uppercase "LATN" matches toLocaleString / ECMA-402 constructor option behavior
    const upperOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "LATN" };
    const enArabWrapped = new WrappedIANAZone("Europe/Paris");
    const enArabCustom = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: enArabWrapped,
      locale: "en-US",
      numberingSystem: "arab",
    });
    expect(joinParts(enArabCustom.toLocaleParts(upperOpts))).toBe(
      enArabCustom.toLocaleString(upperOpts)
    );
  });

  test("malformed numberingSystem throws the same Intl RangeError as toLocaleString (not Invalid language tag)", () => {
    const dt = DateTime.utc(2024, 6, 15, 12, 30, {
      locale: "en-US",
      numberingSystem: "arab",
    });

    for (const badNs of ["invalidns", "", "not_valid!!", "ab"]) {
      const opts = { year: "numeric", numberingSystem: badNs };
      const strErr = captureError(() => dt.toLocaleString(opts));
      const partsErr = captureError(() => dt.toLocaleParts(opts));

      expect(strErr).toBeInstanceOf(RangeError);
      expect(partsErr).toBeInstanceOf(RangeError);
      expect(partsErr.message).toBe(strErr.message);
      expect(partsErr.message).not.toMatch(/language tag/i);
    }
  });

  test("valid numberingSystem overrides ('latn', 'beng', 'arab') apply to date/time and custom Zone timeZoneName", () => {
    const wrapped = new WrappedIANAZone("Europe/Paris");
    const customDt = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: wrapped,
      locale: "en-US",
      numberingSystem: "arab",
    });
    const ianaDt = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Europe/Paris",
      locale: "en-US",
      numberingSystem: "arab",
    });

    const cases = [
      { ns: "latn", expectedHour: "12", expectedTzSub: "+2", expectedLocale: "en-US-u-nu-latn" },
      { ns: "beng", expectedHour: "১২", expectedTzSub: "+২", expectedLocale: "en-US-u-nu-beng" },
      { ns: "arab", expectedHour: "١٢", expectedTzSub: "+٢", expectedLocale: "en-US-u-nu-arab" },
    ];

    for (const { ns, expectedHour, expectedTzSub, expectedLocale } of cases) {
      wrapped.receivedLocales.length = 0;
      const opts = { hour: "numeric", timeZoneName: "short", numberingSystem: ns };
      const customParts = customDt.toLocaleParts(opts);
      const ianaParts = ianaDt.toLocaleParts(opts);
      expect(customParts).toEqual(ianaParts);
      expect(joinParts(customParts)).toBe(customDt.toLocaleString(opts));
      expect(customParts.find((p) => p.type === "hour").value).toBe(expectedHour);
      expect(customParts.find((p) => p.type === "timeZoneName").value).toContain(expectedTzSub);
      expect(wrapped.receivedLocales).toEqual([expectedLocale, expectedLocale]);
    }
  });

  test("stale SystemZone preserves instance numberingSystem and matches toLocaleString", () => {
    const script = `
import assert from "assert";
const { DateTime } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
const joinParts = (parts) => parts.map((p) => p.value).join("");
process.env.TZ = "America/New_York";
const dt = DateTime.fromMillis(Date.UTC(2024, 5, 15, 16, 30), {
  zone: "system",
  locale: "en-US",
  numberingSystem: "arab",
});
process.env.TZ = "Asia/Tokyo";
for (const ns of ["bogus", null, undefined, "beng", "latn"]) {
  const opts = { year: "numeric", hour: "numeric", timeZoneName: "short", numberingSystem: ns };
  assert.strictEqual(joinParts(dt.toLocaleParts(opts)), dt.toLocaleString(opts));
}
assert.deepStrictEqual(dt.toLocaleParts({ year: "numeric", numberingSystem: "bogus" }), [
  { type: "year", value: "٢٠٢٤" },
]);
`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "pipe",
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC" },
    });
  });

  test("locale, outputCalendar, timeZone, and timeZoneName options work alongside numberingSystem and invalid DateTime returns []", () => {
    const dt = DateTime.utc(2024, 6, 15, 12, 30, {
      locale: "en-US",
      numberingSystem: "arab",
    });

    // outputCalendar + unrecognized numberingSystem preserves both Hebrew calendar and Arabic digits
    const calBogusOpts = {
      year: "numeric",
      outputCalendar: "hebrew",
      numberingSystem: "bogus",
    };
    const calBogusParts = dt.toLocaleParts(calBogusOpts);
    expect(calBogusParts).toEqual([{ type: "year", value: "٥٧٨٤" }]);
    expect(joinParts(calBogusParts)).toBe(
      dt.toLocaleString({ year: "numeric", numberingSystem: "bogus" }, { outputCalendar: "hebrew" })
    );

    // outputCalendar + valid numberingSystem override
    const calBengOpts = {
      year: "numeric",
      outputCalendar: "hebrew",
      numberingSystem: "beng",
    };
    expect(dt.toLocaleParts(calBengOpts)).toEqual([{ type: "year", value: "৫৭৮৪" }]);

    // locale + timeZone + timeZoneName + numberingSystem override
    const tzOverrideOpts = {
      locale: "fr-FR",
      timeZone: "America/Los_Angeles",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
      numberingSystem: "latn",
    };
    expect(joinParts(dt.toLocaleParts(tzOverrideOpts))).toBe(
      dt.toLocaleString(
        {
          timeZone: "America/Los_Angeles",
          hour: "numeric",
          minute: "2-digit",
          timeZoneName: "short",
          numberingSystem: "latn",
        },
        { locale: "fr-FR" }
      )
    );

    // locale override + custom Zone + valid numberingSystem override
    const wrapped = new WrappedIANAZone("Europe/Paris");
    const customEn = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: wrapped,
      locale: "en-US",
    });
    const ianaEn = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Europe/Paris",
      locale: "en-US",
    });
    const arOverrideOpts = {
      locale: "ar-EG",
      hour: "numeric",
      timeZoneName: "short",
      numberingSystem: "latn",
    };
    expect(customEn.toLocaleParts(arOverrideOpts)).toEqual(ianaEn.toLocaleParts(arOverrideOpts));
    expect(wrapped.receivedLocales).toEqual(["ar-EG-u-nu-latn"]);

    // locale override + unrecognized numberingSystem preserves explicit instance numberingSystem
    const frBogusOpts = { locale: "fr-FR", year: "numeric", numberingSystem: "bogus" };
    expect(dt.toLocaleParts(frBogusOpts)).toEqual([{ type: "year", value: "٢٠٢٤" }]);
    expect(joinParts(dt.toLocaleParts(frBogusOpts))).toBe(
      dt.toLocaleString({ year: "numeric", numberingSystem: "bogus" }, { locale: "fr-FR" })
    );

    // Omitted or null opts continue to work cleanly
    expect(joinParts(dt.toLocaleParts())).toBe(dt.toLocaleString());
    expect(joinParts(dt.toLocaleParts(null))).toBe(dt.toLocaleString(null));

    // Invalid DateTime returns [] without throwing even on malformed numberingSystem
    const invalid = DateTime.invalid("bad");
    expect(invalid.toLocaleParts()).toEqual([]);
    expect(invalid.toLocaleParts({ year: "numeric", numberingSystem: "invalidns" })).toEqual([]);
  });
});
