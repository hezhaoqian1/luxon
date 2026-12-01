/* global test expect describe */
import { DateTime, Info, Settings } from "../../src/luxon";

function withSavedSettings(fn) {
  const prevLocale = Settings.defaultLocale;
  const prevCal = Settings.defaultOutputCalendar;
  const prevNum = Settings.defaultNumberingSystem;
  try {
    fn();
  } finally {
    Settings.defaultLocale = prevLocale;
    Settings.defaultOutputCalendar = prevCal;
    Settings.defaultNumberingSystem = prevNum;
    Settings.resetCaches();
  }
}

// 2024-01-01 is a Monday (weekday 1) through 2024-01-07 Sunday (weekday 7)
function expectedViaToFormat(opts, token) {
  return [1, 2, 3, 4, 5, 6, 7].map((d) => DateTime.utc(2024, 1, d, opts).toFormat(token));
}

describe("Info.weekdays / Info.weekdaysFormat numeric length across non-English locales and options", () => {
  test("returns localized numeric weekdays without throwing RangeError across locales", () => {
    const cases = [
      ["en-US", ["1", "2", "3", "4", "5", "6", "7"]],
      ["fr-FR", ["1", "2", "3", "4", "5", "6", "7"]],
      ["ar-SA", ["١", "٢", "٣", "٤", "٥", "٦", "٧"]],
      ["ja-JP", ["1", "2", "3", "4", "5", "6", "7"]],
      ["zh-CN", ["1", "2", "3", "4", "5", "6", "7"]],
    ];

    for (const [locale, expected] of cases) {
      expect(Info.weekdays("numeric", { locale })).toEqual(expected);
      expect(Info.weekdaysFormat("numeric", { locale })).toEqual(expected);
      expect(Info.weekdays("numeric", { locale })).toEqual(expectedViaToFormat({ locale }, "c"));
      expect(Info.weekdaysFormat("numeric", { locale })).toEqual(
        expectedViaToFormat({ locale }, "E")
      );
    }
  });

  test("honors explicit numberingSystem (arab, thai, hanidec) and BCP-47 -u-nu- tags", () => {
    const cases = [
      ["arab", ["١", "٢", "٣", "٤", "٥", "٦", "٧"]],
      ["thai", ["๑", "๒", "๓", "๔", "๕", "๖", "๗"]],
      ["hanidec", ["一", "二", "三", "四", "五", "六", "七"]],
    ];

    for (const [numberingSystem, expected] of cases) {
      expect(Info.weekdays("numeric", { locale: "en-US", numberingSystem })).toEqual(expected);
      expect(Info.weekdaysFormat("numeric", { locale: "en-US", numberingSystem })).toEqual(
        expected
      );
      expect(Info.weekdays("numeric", { locale: `en-US-u-nu-${numberingSystem}` })).toEqual(
        expected
      );
      expect(Info.weekdaysFormat("numeric", { locale: `en-US-u-nu-${numberingSystem}` })).toEqual(
        expected
      );
      expect(Info.weekdays("numeric", { locale: "fr-FR", numberingSystem })).toEqual(expected);
      expect(Info.weekdays("numeric", { locale: "en-US", numberingSystem })).toEqual(
        expectedViaToFormat({ locale: "en-US", numberingSystem }, "c")
      );
    }
  });

  test("works with non-Gregorian outputCalendar (persian) via Settings, BCP-47 tag, and locObj", () => {
    const dtPersianEn = DateTime.utc(2024, 1, 1, {
      locale: "en-US",
      outputCalendar: "persian",
    });
    expect(Info.weekdays("numeric", { locObj: dtPersianEn.loc })).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
    ]);
    expect(Info.weekdaysFormat("numeric", { locObj: dtPersianEn.loc })).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
    ]);

    expect(Info.weekdays("numeric", { locale: "en-US-u-ca-persian" })).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
    ]);
    expect(Info.weekdays("numeric", { locale: "fa-IR-u-ca-persian" })).toEqual([
      "۱",
      "۲",
      "۳",
      "۴",
      "۵",
      "۶",
      "۷",
    ]);
    expect(Info.weekdaysFormat("numeric", { locale: "fa-IR-u-ca-persian" })).toEqual([
      "۱",
      "۲",
      "۳",
      "۴",
      "۵",
      "۶",
      "۷",
    ]);

    withSavedSettings(() => {
      Settings.defaultOutputCalendar = "persian";
      expect(Info.weekdays("numeric", { locale: "en-US" })).toEqual([
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7",
      ]);
      expect(Info.weekdaysFormat("numeric", { locale: "en-US" })).toEqual([
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7",
      ]);
    });
  });

  test("preserves existing non-numeric weekday lists for non-English locales", () => {
    expect(Info.weekdays("long", { locale: "fr-FR" })[0]).toBe("lundi");
    expect(Info.weekdaysFormat("long", { locale: "fr-FR" })[0]).toBe("lundi");
    expect(Info.weekdays("short", { locale: "ja-JP" })).toHaveLength(7);
  });
});
