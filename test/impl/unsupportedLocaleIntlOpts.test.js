/* global test expect describe */

import {
  DateTime,
  Duration,
  IANAZone,
  Info,
  Interval,
  Settings,
  SystemZone,
} from "../../src/luxon";
import { parseZoneInfo } from "../../src/impl/util";

const UNSUPPORTED_LOCALES = ["ht-HT", "co-FR", "sm-WS", "fj-FJ", "dv-MV", "iu-CA", "ny-MW", "la"];
const SAMPLE_TS = Date.UTC(2026, 5, 15, 14, 30, 0);

function fallbackLocale() {
  return new Intl.DateTimeFormat("und").resolvedOptions().locale;
}

describe("Unsupported BCP 47 locales preserve explicit numberingSystem and outputCalendar across Intl fallback", () => {
  test("preserves explicit outputCalendar and numberingSystem options across DateTime, Duration, Interval, Relative, and Info", () => {
    const fb = fallbackLocale();
    const expectedHebrewArab = new Intl.DateTimeFormat(fb, {
      ...DateTime.DATE_FULL,
      calendar: "hebrew",
      numberingSystem: "arab",
      timeZone: "UTC",
    }).format(new Date(SAMPLE_TS));
    const expectedHebrewMonthLong = new Intl.DateTimeFormat(fb, {
      month: "long",
      calendar: "hebrew",
      timeZone: "UTC",
    }).format(new Date(SAMPLE_TS));
    const expectedHebrewMonthShort = new Intl.DateTimeFormat(fb, {
      month: "short",
      calendar: "hebrew",
      timeZone: "UTC",
    }).format(new Date(SAMPLE_TS));
    const expectedRelArab = new Intl.RelativeTimeFormat(fb, {
      numeric: "always",
      numberingSystem: "arab",
    }).format(5, "days");
    const expectedRelThai = new Intl.RelativeTimeFormat(fb, {
      numeric: "always",
      numberingSystem: "thai",
    }).format(5, "days");
    const expectedRange = new Intl.DateTimeFormat(fb, {
      ...DateTime.DATE_FULL,
      calendar: "hebrew",
      numberingSystem: "arab",
      timeZone: "UTC",
    }).formatRange(new Date(SAMPLE_TS), new Date(SAMPLE_TS + 3 * 86400000));

    for (const locale of UNSUPPORTED_LOCALES) {
      const dt = DateTime.fromMillis(SAMPLE_TS, {
        zone: "utc",
        locale,
        outputCalendar: "hebrew",
        numberingSystem: "arab",
      });

      const resolved = dt.resolvedLocaleOptions();
      expect(resolved.outputCalendar).toBe("hebrew");
      expect(resolved.numberingSystem).toBe("arab");
      expect(dt.toLocaleString(DateTime.DATE_FULL)).toBe(expectedHebrewArab);
      expect(dt.toFormat("yyyy")).toBe("٥٧٨٦");
      expect(dt.monthLong).toBe(
        new Intl.DateTimeFormat(fb, {
          month: "long",
          calendar: "hebrew",
          numberingSystem: "arab",
          timeZone: "UTC",
        }).format(new Date(SAMPLE_TS))
      );

      const dtCalOnly = DateTime.fromMillis(SAMPLE_TS, {
        zone: "utc",
        locale,
        outputCalendar: "hebrew",
      });
      expect(dtCalOnly.monthLong).toBe(expectedHebrewMonthLong);
      expect(dtCalOnly.monthShort).toBe(expectedHebrewMonthShort);
      expect(dtCalOnly.toFormat("yyyy")).toBe("5786");

      const dtNumOnly = DateTime.fromMillis(SAMPLE_TS, {
        zone: "utc",
        locale,
        numberingSystem: "arab",
      });
      expect(dtNumOnly.toFormat("yyyy-MM-dd")).toBe("٢٠٢٦-٠٦-١٥");
      expect(dtNumOnly.toRelative({ base: dtNumOnly.minus({ days: 5 }) })).toBe(expectedRelArab);
      expect(
        dtNumOnly.toRelative({ base: dtNumOnly.minus({ days: 5 }), numberingSystem: "thai" })
      ).toBe(expectedRelThai);

      const dur = Duration.fromObject(
        { hours: 5, minutes: 30 },
        { locale, numberingSystem: "arab" }
      );
      expect(dur.toFormat("hh:mm")).toBe("٠٥:٣٠");
      const human = dur.toHuman();
      expect(human).toContain("٥");
      expect(human).toContain("٣٠");
      expect(human).not.toMatch(/[0-9]/);

      const iv = Interval.fromDateTimes(dt, dt.plus({ days: 3 }));
      expect(iv.toLocaleString(DateTime.DATE_FULL)).toBe(expectedRange);
    }

    // Info.months / Info.monthsFormat with non-Gregorian calendars and numberingSystem
    const htArabNumericMonths = Info.months("numeric", {
      locale: "ht-HT",
      numberingSystem: "arab",
    });
    expect(htArabNumericMonths).toEqual(
      Info.months("numeric", { locale: fb, numberingSystem: "arab" })
    );
    expect(htArabNumericMonths.map((m) => m.replace(/[^٠-٩]/g, ""))).toEqual([
      "١",
      "٢",
      "٣",
      "٤",
      "٥",
      "٦",
      "٧",
      "٨",
      "٩",
      "١٠",
      "١١",
      "١٢",
    ]);
    const fbHebrewMonths = Info.months("long", { locale: fb, outputCalendar: "hebrew" });
    expect(Info.months("long", { locale: "co-FR", outputCalendar: "hebrew" })).toEqual(
      fbHebrewMonths
    );
    expect(Info.monthsFormat("long", { locale: "co-FR", outputCalendar: "hebrew" })).toEqual(
      Info.monthsFormat("long", { locale: fb, outputCalendar: "hebrew" })
    );
    const ethiopicMonths = Info.months("long", { locale: "co-FR", outputCalendar: "ethiopic" });
    expect(ethiopicMonths).toHaveLength(13);
    expect(ethiopicMonths).toEqual(Info.months("long", { locale: fb, outputCalendar: "ethiopic" }));
  });

  test("preserves embedded BCP 47 -u-ca- and -u-nu- tags on unsupported locales across parsing, formatting, Info, and offsetName", () => {
    const fb = fallbackLocale();

    const dtTag = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR-u-ca-hebrew-nu-arab",
    });
    expect(dtTag.outputCalendar).toBe("hebrew");
    expect(dtTag.numberingSystem).toBe("arab");
    expect(dtTag.loc.explicitOutputCalendar).toBe(true);
    expect(dtTag.loc.explicitNumberingSystem).toBe(true);
    expect(dtTag.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
    expect(dtTag.resolvedLocaleOptions().numberingSystem).toBe("arab");
    expect(dtTag.toFormat("yyyy")).toBe("٥٧٨٦");

    // Uppercase -U-CA-/-NU- and multi-subtag islamic-civil
    const dtUpper = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR-U-CA-ISLAMIC-CIVIL-NU-BENG",
    });
    expect(dtUpper.outputCalendar).toBe("islamic-civil");
    expect(dtUpper.numberingSystem).toBe("beng");
    expect(dtUpper.resolvedLocaleOptions().outputCalendar).toBe("islamic-civil");
    expect(dtUpper.resolvedLocaleOptions().numberingSystem).toBe("beng");

    // -u- before -x- private extension
    const dtPriv = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR-u-ca-hebrew-nu-arab-x-private",
    });
    expect(dtPriv.outputCalendar).toBe("hebrew");
    expect(dtPriv.numberingSystem).toBe("arab");

    // DateTime.fromFormat with non-Latin digits on unsupported locale -u-nu- tag
    const parsed = DateTime.fromFormat("٢٠٢٦-٠٦-١٥", "yyyy-MM-dd", {
      locale: "ht-HT-u-nu-arab",
      zone: "utc",
    });
    expect(parsed.isValid).toBe(true);
    expect(parsed.toISODate()).toBe("2026-06-15");

    // Duration with -u-nu- tag on unsupported locale
    const durTag = Duration.fromObject({ hours: 5, minutes: 30 }, { locale: "ht-HT-u-nu-arab" });
    expect(durTag.numberingSystem).toBe("arab");
    expect(durTag.toFormat("hh:mm")).toBe("٠٥:٣٠");

    // Info.months with embedded -u-ca- / -u-nu- tags
    expect(Info.months("long", { locale: "co-FR-u-ca-hebrew" })).toEqual(
      Info.months("long", { locale: fb, outputCalendar: "hebrew" })
    );
    const htTagNumericMonth = Info.months("numeric", { locale: "ht-HT-u-nu-arab" })[0];
    expect(htTagNumericMonth).toBe(
      Info.months("numeric", { locale: fb, numberingSystem: "arab" })[0]
    );
    expect(htTagNumericMonth).toContain("١");

    // offsetName / ZZZZ / ZZZZZ with embedded -u-nu-arab tag on unsupported locale
    const gmt5 = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Etc/GMT-5",
      locale: "co-FR-u-nu-arab",
    });
    expect(gmt5.offsetNameShort).toContain("٥");
    expect(gmt5.offsetNameLong).toContain("٠٥:٠٠");
    expect(gmt5.toFormat("ZZZZ")).toContain("٥");
    expect(gmt5.toFormat("ZZZZZ")).toContain("٠٥:٠٠");
  });

  test("honors explicit per-call option overrides, uppercase option values, and ignores private-use -x-u-", () => {
    const dt = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR",
      outputCalendar: "hebrew",
      numberingSystem: "arab",
    });

    // Per-call Intl options override locale extensions
    const persianLatn = dt.toLocaleString({
      year: "numeric",
      calendar: "persian",
      numberingSystem: "latn",
    });
    expect(persianLatn).toContain("1405");

    const dur = Duration.fromObject({ hours: 5 }, { locale: "ht-HT", numberingSystem: "arab" });
    expect(dur.toHuman({ numberingSystem: "latn" })).toContain("5");

    // Uppercase option values are normalized cleanly
    const dtUpperOpt = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR",
      outputCalendar: "HEBREW",
      numberingSystem: "ARAB",
    });
    expect(dtUpperOpt.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
    expect(dtUpperOpt.resolvedLocaleOptions().numberingSystem).toBe("arab");
    expect(dtUpperOpt.toFormat("yyyy")).toBe("٥٧٨٦");

    // Private-use -x-u-ca-hebrew-nu-arab is NOT treated as a Unicode extension
    const dtPrivateOnly = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR-x-u-ca-hebrew-nu-arab",
    });
    expect(dtPrivateOnly.resolvedLocaleOptions().outputCalendar).not.toBe("hebrew");
    expect(dtPrivateOnly.resolvedLocaleOptions().numberingSystem).not.toBe("arab");
  });

  test("handles unrecognized, alias, and invalid calendar/numberingSystem values safely without unexpected RangeErrors", () => {
    // Unrecognized syntactically-valid calendar / numberingSystem fall back cleanly without throwing
    for (const locale of ["co-FR", "en-US", "fa-IR"]) {
      const dtBadCal = DateTime.fromMillis(SAMPLE_TS, {
        zone: "utc",
        locale,
        outputCalendar: "notacal",
      });
      expect(() => dtBadCal.toLocaleString(DateTime.DATE_SHORT)).not.toThrow();
      expect(() => dtBadCal.resolvedLocaleOptions()).not.toThrow();

      const dtBadNum = DateTime.fromMillis(SAMPLE_TS, {
        zone: "utc",
        locale,
        numberingSystem: "notanum",
      });
      expect(() => dtBadNum.toFormat("yyyy-MM-dd")).not.toThrow();
      expect(() => dtBadNum.toRelative({ base: dtBadNum.minus({ days: 2 }) })).not.toThrow();
    }

    // Two-character key after -u-ca- (boolean ca + separate key ab) must not throw
    const dtShortSubtag = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR-u-ca-ab",
    });
    expect(() => dtShortSubtag.toLocaleString(DateTime.DATE_SHORT)).not.toThrow();

    // Calendar aliases resolve identically to canonical names on unsupported locales
    expect(
      DateTime.fromMillis(SAMPLE_TS, {
        zone: "utc",
        locale: "co-FR",
        outputCalendar: "islamicc",
      }).resolvedLocaleOptions().outputCalendar
    ).toBe("islamic-civil");
    expect(
      DateTime.fromMillis(SAMPLE_TS, {
        zone: "utc",
        locale: "co-FR",
        outputCalendar: "ethiopic-amete-alem",
      }).resolvedLocaleOptions().outputCalendar
    ).toBe("ethioaa");

    // Syntactically invalid values preserve upstream RangeError contract
    expect(() =>
      DateTime.fromMillis(SAMPLE_TS, {
        zone: "utc",
        locale: "co-FR",
        outputCalendar: "gregorian",
      }).toLocaleString()
    ).toThrow(RangeError);
    expect(() =>
      DateTime.fromMillis(SAMPLE_TS, {
        zone: "utc",
        locale: "co-FR",
        numberingSystem: "not_valid!!",
      }).toFormat("yyyy")
    ).toThrow(RangeError);
  });

  test("preserves Gregorian defaults on non-Gregorian CLDR locales and isolates Intl caches across options", () => {
    // Non-Gregorian default locales without explicit outputCalendar keep Gregorian months/eras
    const fa = DateTime.utc(2024, 6, 25, { locale: "fa-IR" });
    expect(fa.monthLong).toBe("ژوئن");
    expect(fa.toFormat("yyyy MMMM dd")).toBe("۲۰۲۴ ژوئن ۲۵");

    const faLatn = DateTime.utc(2024, 6, 25, { locale: "fa-IR-u-nu-latn" });
    expect(faLatn.monthLong).toBe("ژوئن");
    expect(faLatn.toFormat("yyyy MMMM dd")).toBe("2024 ژوئن 25");

    const thLatn = DateTime.utc(2024, 5, 15, { locale: "th-TH-u-nu-latn" });
    expect(thLatn.toFormat("yyyy-MMMM-dd")).toBe("2024-พฤษภาคม-15");

    // Cache isolation across repeated calls on the same unsupported base locale with different options
    Settings.resetCaches();
    const dtHebrew = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR",
      outputCalendar: "hebrew",
      numberingSystem: "arab",
    });
    const dtPersian = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR",
      outputCalendar: "persian",
      numberingSystem: "beng",
    });
    const dtGreg = DateTime.fromMillis(SAMPLE_TS, {
      zone: "utc",
      locale: "co-FR",
      outputCalendar: "gregory",
      numberingSystem: "latn",
    });

    expect(dtHebrew.toFormat("yyyy")).toBe("٥٧٨٦");
    expect(dtPersian.toFormat("yyyy")).toBe("১৪০৫");
    expect(dtGreg.toFormat("yyyy")).toBe("2026");
    // Re-query to verify cached entries stay isolated
    expect(dtHebrew.toFormat("yyyy")).toBe("٥٧٨٦");
    expect(dtPersian.toFormat("yyyy")).toBe("১৪০৫");
    expect(dtGreg.toFormat("yyyy")).toBe("2026");

    // Relative formatter cache isolation across different numberingSystems on same unsupported locale
    const base = DateTime.fromMillis(SAMPLE_TS - 5 * 86400000, { zone: "utc" });
    const relArab = dtHebrew.toRelative({ base });
    const relBeng = dtPersian.toRelative({ base });
    const relLatn = dtGreg.toRelative({ base });
    expect(relArab).toContain("٥");
    expect(relBeng).toContain("৫");
    expect(relLatn).toContain("5");
    expect(dtHebrew.toRelative({ base })).toBe(relArab);
    expect(dtPersian.toRelative({ base })).toBe(relBeng);
    expect(dtGreg.toRelative({ base })).toBe(relLatn);
  });

  test("parseZoneInfo and offsetName combine unsupported -u-nu- locales with null locale and NaN ts safely", () => {
    const etcGmt5 = IANAZone.create("Etc/GMT-5");
    const ts = Date.UTC(2024, 6, 15, 12, 0, 0);

    // Unsupported locale with -u-nu-arab preserves Arabic-Indic digits
    expect(parseZoneInfo(ts, "short", "co-FR-u-nu-arab", "Etc/GMT-5")).toContain("٥");
    expect(parseZoneInfo(ts, "long", "co-FR-u-nu-arab", "Etc/GMT-5")).toContain("٠٥:٠٠");
    expect(etcGmt5.offsetName(ts, { format: "short", locale: "co-FR-u-nu-arab" })).toContain("٥");
    expect(etcGmt5.offsetName(ts, { format: "long", locale: "co-FR-u-nu-arab" })).toContain(
      "٠٥:٠٠"
    );

    // null locale still behaves like undefined without throwing
    expect(parseZoneInfo(ts, "short", null, "Etc/GMT-5")).toBe(
      parseZoneInfo(ts, "short", undefined, "Etc/GMT-5")
    );
    expect(etcGmt5.offsetName(ts, { format: "short", locale: null })).toBe(
      etcGmt5.offsetName(ts, { format: "short", locale: undefined })
    );
    expect(SystemZone.instance.offsetName(ts, { format: "short", locale: null })).toBe(
      SystemZone.instance.offsetName(ts, { format: "short", locale: undefined })
    );

    // NaN timestamp returns null for unsupported -u-nu- locale as well as null locale
    expect(parseZoneInfo(NaN, "short", "co-FR-u-nu-arab", "Etc/GMT-5")).toBeNull();
    expect(parseZoneInfo(NaN, "long", null, "Etc/GMT-5")).toBeNull();
    expect(etcGmt5.offsetName(NaN, { format: "short", locale: "co-FR-u-nu-arab" })).toBeNull();
    expect(etcGmt5.offsetName(NaN, { format: "short", locale: null })).toBeNull();
    expect(
      SystemZone.instance.offsetName(NaN, { format: "short", locale: "co-FR-u-nu-arab" })
    ).toBeNull();
  });
});
