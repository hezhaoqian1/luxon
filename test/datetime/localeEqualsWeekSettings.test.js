/* global test expect describe */

import { DateTime, Duration, Interval, Settings } from "../../src/luxon";
import Locale from "../../src/impl/locale";

describe("Locale#equals compares weekSettings", () => {
  const usSettings = { firstDay: 7, minimalDays: 1, weekend: [6, 7] };
  const isoSettings = { firstDay: 1, minimalDays: 4, weekend: [6, 7] };

  test("DateTime#equals distinguishes differing weekSettings and preserves reflexivity/symmetry", () => {
    const a = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
      weekSettings: usSettings,
    });
    const b = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
      weekSettings: isoSettings,
    });

    expect(a.equals(a)).toBe(true);
    expect(b.equals(b)).toBe(true);
    expect(a.localWeekday).toBe(1);
    expect(b.localWeekday).toBe(7);
    expect(a.equals(b)).toBe(false);
    expect(b.equals(a)).toBe(false);

    // Differing only in firstDay
    const diffFirstDay = a.reconfigure({
      weekSettings: { firstDay: 6, minimalDays: 1, weekend: [6, 7] },
    });
    expect(a.equals(diffFirstDay)).toBe(false);
    expect(diffFirstDay.equals(a)).toBe(false);

    // Differing only in minimalDays
    const diffMinDays = a.reconfigure({
      weekSettings: { firstDay: 7, minimalDays: 4, weekend: [6, 7] },
    });
    expect(a.equals(diffMinDays)).toBe(false);
    expect(diffMinDays.equals(a)).toBe(false);

    // Differing only in weekend values, length, or order
    const diffWeekendVals = a.reconfigure({
      weekSettings: { firstDay: 7, minimalDays: 1, weekend: [5, 6] },
    });
    const diffWeekendLen = a.reconfigure({
      weekSettings: { firstDay: 7, minimalDays: 1, weekend: [6] },
    });
    const diffWeekendOrder = a.reconfigure({
      weekSettings: { firstDay: 7, minimalDays: 1, weekend: [7, 6] },
    });
    const emptyWeekend = a.reconfigure({
      weekSettings: { firstDay: 7, minimalDays: 1, weekend: [] },
    });

    expect(a.equals(diffWeekendVals)).toBe(false);
    expect(diffWeekendVals.equals(a)).toBe(false);
    expect(a.equals(diffWeekendLen)).toBe(false);
    expect(diffWeekendLen.equals(a)).toBe(false);
    expect(a.equals(diffWeekendOrder)).toBe(false);
    expect(diffWeekendOrder.equals(a)).toBe(false);
    expect(a.equals(emptyWeekend)).toBe(false);
    expect(emptyWeekend.equals(a)).toBe(false);
  });

  test("DateTime#equals matches distinct weekSettings objects with identical deep values", () => {
    const a = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
      weekSettings: { firstDay: 1, minimalDays: 4, weekend: [6, 7] },
    });
    const b = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
      weekSettings: { firstDay: 1, minimalDays: 4, weekend: [6, 7] },
    });
    expect(a.equals(b)).toBe(true);
    expect(b.equals(a)).toBe(true);

    const emptyA = a.reconfigure({ weekSettings: { firstDay: 3, minimalDays: 2, weekend: [] } });
    const emptyB = b.reconfigure({ weekSettings: { firstDay: 3, minimalDays: 2, weekend: [] } });
    expect(emptyA.equals(emptyB)).toBe(true);
    expect(emptyB.equals(emptyA)).toBe(true);
  });

  test("default weekSettings (null/undefined) equals default, but not explicit weekSettings", () => {
    const defaultA = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const defaultB = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
      weekSettings: null,
    });
    const explicit = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
      weekSettings: usSettings,
    });

    expect(defaultA.equals(defaultA)).toBe(true);
    expect(defaultA.equals(defaultB)).toBe(true);
    expect(defaultB.equals(defaultA)).toBe(true);
    expect(defaultA.equals(explicit)).toBe(false);
    expect(explicit.equals(defaultA)).toBe(false);

    // Direct Locale construction with undefined vs null weekSettings remains equal
    const locUndef = new Locale("en-US", null, null, undefined, "en-US");
    const locNull = Locale.create("en-US");
    expect(locUndef.equals(locUndef)).toBe(true);
    expect(locUndef.equals(locNull)).toBe(true);
    expect(locNull.equals(locUndef)).toBe(true);
  });

  test("Interval#equals, Duration#equals, and Settings.defaultWeekSettings reflect weekSettings equality", () => {
    const aStart = DateTime.utc(2024, 3, 10, { locale: "en-US", weekSettings: usSettings });
    const aEnd = DateTime.utc(2024, 3, 11, { locale: "en-US", weekSettings: usSettings });
    const aStartCopy = DateTime.utc(2024, 3, 10, {
      locale: "en-US",
      weekSettings: { ...usSettings, weekend: [...usSettings.weekend] },
    });
    const aEndCopy = DateTime.utc(2024, 3, 11, {
      locale: "en-US",
      weekSettings: { ...usSettings, weekend: [...usSettings.weekend] },
    });
    const bStart = DateTime.utc(2024, 3, 10, { locale: "en-US", weekSettings: isoSettings });
    const bEnd = DateTime.utc(2024, 3, 11, { locale: "en-US", weekSettings: isoSettings });

    expect(
      Interval.fromDateTimes(aStart, aEnd).equals(Interval.fromDateTimes(aStartCopy, aEndCopy))
    ).toBe(true);
    expect(Interval.fromDateTimes(aStart, aEnd).equals(Interval.fromDateTimes(bStart, bEnd))).toBe(
      false
    );

    const durA = Duration.fromObject({ days: 5 }, { locale: "en-US", weekSettings: usSettings });
    const durACopy = Duration.fromObject(
      { days: 5 },
      { locale: "en-US", weekSettings: { firstDay: 7, minimalDays: 1, weekend: [6, 7] } }
    );
    const durB = Duration.fromObject({ days: 5 }, { locale: "en-US", weekSettings: isoSettings });
    expect(durA.equals(durACopy)).toBe(true);
    expect(durA.equals(durB)).toBe(false);

    const prev = Settings.defaultWeekSettings;
    try {
      const dtDefault = DateTime.utc(2024, 3, 10, { locale: "en-US" });
      Settings.defaultWeekSettings = isoSettings;
      const dtCustom1 = DateTime.utc(2024, 3, 10, { locale: "en-US" });
      const dtCustom2 = DateTime.utc(2024, 3, 10, { locale: "en-US" });
      expect(dtCustom1.equals(dtCustom2)).toBe(true);
      expect(dtDefault.equals(dtCustom1)).toBe(false);
    } finally {
      Settings.defaultWeekSettings = prev;
    }
  });

  test("mutating Settings.defaultWeekSettings between buildFormatParser and fromFormatParser does not throw", () => {
    const prev = Settings.defaultWeekSettings;
    try {
      Settings.defaultWeekSettings = null;
      const parser = DateTime.buildFormatParser("yyyy-MM-dd", { locale: "en-US" });

      Settings.defaultWeekSettings = isoSettings;
      const parsedIso = DateTime.fromFormatParser("2024-03-10", parser, {
        locale: "en-US",
        zone: "utc",
      });
      expect(parsedIso.isValid).toBe(true);
      expect(parsedIso.toISODate()).toBe("2024-03-10");
      expect(parsedIso.localWeekday).toBe(7);

      Settings.defaultWeekSettings = usSettings;
      const parsedUs = DateTime.fromFormatParser("2024-03-10", parser, {
        locale: "en-US",
        zone: "utc",
      });
      expect(parsedUs.isValid).toBe(true);
      expect(parsedUs.toISODate()).toBe("2024-03-10");
      expect(parsedUs.localWeekday).toBe(1);

      const parserWithUs = DateTime.buildFormatParser("yyyy-MM-dd", { locale: "en-US" });
      Settings.defaultWeekSettings = null;
      const parsedDefault = DateTime.fromFormatParser("2024-03-10", parserWithUs, {
        locale: "en-US",
        zone: "utc",
      });
      expect(parsedDefault.isValid).toBe(true);
      expect(parsedDefault.toISODate()).toBe("2024-03-10");

      // Genuine locale / numberingSystem mismatches still throw
      expect(() =>
        DateTime.fromFormatParser("2024-03-10", parser, { locale: "fr-FR", zone: "utc" })
      ).toThrow();
      expect(() =>
        DateTime.fromFormatParser("2024-03-10", parser, {
          locale: "en-US",
          numberingSystem: "arab",
          zone: "utc",
        })
      ).toThrow();
    } finally {
      Settings.defaultWeekSettings = prev;
    }
  });
});
