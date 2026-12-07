/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Info, Settings } from "../../src/luxon";
import Locale from "../../src/impl/locale";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

const EXPECTED_12_MONTHS_WITH_YUE = [
  "1月",
  "2月",
  "3月",
  "4月",
  "5月",
  "6月",
  "7月",
  "8月",
  "9月",
  "10月",
  "11月",
  "12月",
];

const EXPECTED_12_NUMERIC = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
const EXPECTED_12_TWO_DIGIT = [
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
];

describe("CJK BCP-47 month aliases and standalone trailing 月 extraction", () => {
  test("Japanese BCP-47 aliases (jpn, jpn-JP, jpn-Jpan-JP) preserve 月 across Info, getters, toFormat, and fromFormat", () => {
    for (const locale of ["jpn", "jpn-JP", "jpn-Jpan-JP", "JPN", "JPN-JP"]) {
      for (const length of ["long", "short", "narrow"]) {
        expect(Info.months(length, { locale })).toEqual(EXPECTED_12_MONTHS_WITH_YUE);
        expect(Info.monthsFormat(length, { locale })).toEqual(EXPECTED_12_MONTHS_WITH_YUE);
      }

      for (let month = 1; month <= 12; month++) {
        const dt = DateTime.utc(2026, month, 15, 12, 0, 0).setLocale(locale);
        const expected = EXPECTED_12_MONTHS_WITH_YUE[month - 1];
        expect(dt.monthLong).toBe(expected);
        expect(dt.monthShort).toBe(expected);
        expect(dt.toFormat("LLLL")).toBe(expected);
        expect(dt.toFormat("LLL")).toBe(expected);
        expect(dt.toFormat("LLLLL")).toBe(expected);
        expect(dt.toFormat("MMMM")).toBe(expected);
        expect(dt.toFormat("MMM")).toBe(expected);
        expect(dt.toFormat("MMMMM")).toBe(expected);
        expect(dt.toFormat("L")).toBe(String(month));
        expect(dt.toFormat("LL")).toBe(String(month).padStart(2, "0"));
        expect(dt.toFormat("M")).toBe(String(month));
        expect(dt.toFormat("MM")).toBe(String(month).padStart(2, "0"));
      }
    }

    // Numbering systems & non-Gregorian calendars on Japanese aliases
    const jpnHanidec = DateTime.utc(2026, 6, 15, { locale: "jpn", numberingSystem: "hanidec" });
    expect(jpnHanidec.monthLong).toBe("六月");
    expect(jpnHanidec.toFormat("LLLLL")).toBe("六月");
    expect(jpnHanidec.toFormat("MMMMM")).toBe("六月");

    const jpnFullwide = DateTime.utc(2026, 6, 15, { locale: "jpn-JP-u-nu-fullwide" });
    expect(jpnFullwide.monthLong).toBe("６月");
    expect(jpnFullwide.toFormat("LLLLL")).toBe("６月");

    for (const cal of ["japanese", "hebrew", "roc"]) {
      const dt = DateTime.utc(2026, 6, 15, { locale: "jpn-JP", outputCalendar: cal });
      expect(dt.monthLong).toBe(dt.toLocaleString({ month: "long" }));
      expect(dt.monthShort).toBe(dt.toLocaleString({ month: "short" }));
      expect(dt.toFormat("LLLL")).toBe(dt.toLocaleString({ month: "long" }));
      expect(dt.toFormat("LLL")).toBe(dt.toLocaleString({ month: "short" }));
      expect(dt.toFormat("LLLLL")).toBe(dt.toLocaleString({ month: "narrow" }));
      expect(dt.toFormat("MMMM")).toBe(dt.toLocaleString({ month: "long" }));
      expect(dt.toFormat("MMMMM")).toBe(dt.toLocaleString({ month: "narrow" }));
    }

    // Round-trip parsing (explicit & macro tokens) without double 月月
    for (const locale of ["jpn", "jpn-JP", "jpn-Jpan-JP"]) {
      const base = DateTime.utc(2026, 6, 15, 14, 30, 45).setLocale(locale);
      for (const fmt of ["yyyy年LLLLdd日", "yyyy年MMMdd日", "DD", "DDD", "DDDD", "ff", "FF"]) {
        const formatted = base.toFormat(fmt);
        expect(formatted).toContain("6月");
        expect(formatted).not.toContain("月月");
        const parsed = DateTime.fromFormat(formatted, fmt, { locale, zone: "utc" });
        expect(parsed.isValid).toBe(true);
        expect(parsed.toISODate()).toBe("2026-06-15");
      }
    }
  });

  test("Singapore Chinese ISO-639-2/3 and UN M.49 aliases preserve 月 for long/short/narrow while keeping numeric/2-digit pure digits", () => {
    const sgAliases = [
      "zho-SG",
      "zho-Hans-SG",
      "chi-SG",
      "chi-Hans-SG",
      "zh-702",
      "zh-Hans-702",
      "cmn-702",
      "cmn-Hans-702",
      "zho-702",
      "chi-Hans-702",
      "ZHO-SG",
      "CHI-HANS-SG",
      "ZH-702",
      "CMN-HANS-702",
    ];

    for (const locale of sgAliases) {
      for (const length of ["long", "short", "narrow"]) {
        expect(Info.months(length, { locale })).toEqual(EXPECTED_12_MONTHS_WITH_YUE);
        expect(Info.monthsFormat(length, { locale })).toEqual(EXPECTED_12_MONTHS_WITH_YUE);
      }

      // Numeric and 2-digit lists remain pure digits without 月
      expect(Info.months("numeric", { locale })).toEqual(EXPECTED_12_NUMERIC);
      expect(Info.months("2-digit", { locale })).toEqual(EXPECTED_12_TWO_DIGIT);
      expect(Info.monthsFormat("numeric", { locale })).toEqual(EXPECTED_12_NUMERIC);
      expect(Info.monthsFormat("2-digit", { locale })).toEqual(EXPECTED_12_TWO_DIGIT);

      for (let month = 1; month <= 12; month++) {
        const dt = DateTime.utc(2026, month, 15, 12, 0, 0).setLocale(locale);
        const expected = EXPECTED_12_MONTHS_WITH_YUE[month - 1];
        expect(dt.monthLong).toBe(expected);
        expect(dt.monthShort).toBe(expected);
        expect(dt.toFormat("LLLL")).toBe(expected);
        expect(dt.toFormat("LLL")).toBe(expected);
        expect(dt.toFormat("LLLLL")).toBe(expected);
        expect(dt.toFormat("MMMM")).toBe(expected);
        expect(dt.toFormat("MMM")).toBe(expected);
        expect(dt.toFormat("MMMMM")).toBe(expected);
        expect(dt.toFormat("L")).toBe(String(month));
        expect(dt.toFormat("LL")).toBe(String(month).padStart(2, "0"));
        expect(dt.toFormat("M")).toBe(String(month));
        expect(dt.toFormat("MM")).toBe(String(month).padStart(2, "0"));
      }
    }

    // Numbering systems, non-Gregorian calendars, and macro round-tripping
    const zh702Hanidec = DateTime.utc(2026, 6, 15, {
      locale: "zh-702",
      numberingSystem: "hanidec",
    });
    expect(zh702Hanidec.monthLong).toBe("六月");
    expect(zh702Hanidec.toFormat("LLLLL")).toBe("六月");
    expect(zh702Hanidec.toFormat("MMMM")).toBe("六月");

    const zhoSgRoc = DateTime.utc(2026, 6, 15, { locale: "zho-SG", outputCalendar: "roc" });
    expect(zhoSgRoc.monthLong).toBe("6月");
    expect(zhoSgRoc.monthShort).toBe("6月");
    expect(zhoSgRoc.toFormat("LLLL")).toBe("6月");
    expect(zhoSgRoc.toFormat("LLLLL")).toBe("6月");
    expect(Info.months("long", { locale: "zho-SG", outputCalendar: "roc" })).toEqual(
      EXPECTED_12_MONTHS_WITH_YUE
    );

    for (const locale of ["zho-SG", "chi-Hans-SG", "zh-702", "cmn-Hans-702"]) {
      const base = DateTime.utc(2026, 6, 15, 15, 30, 45).setLocale(locale);
      for (const fmt of ["yyyy年LLLLdd日", "yyyy年MMMMdd日", "DD", "DDD", "DDDD", "ff", "FF"]) {
        const formatted = base.toFormat(fmt);
        expect(formatted).toContain("6月");
        expect(formatted).not.toContain("月月");
        const parsed = DateTime.fromFormat(formatted, fmt, { locale, zone: "utc" });
        expect(parsed.isValid).toBe(true);
        expect(parsed.toISODate()).toBe("2026-06-15");
      }
    }
  });

  test("zh-Hans-HK (8 non-Gregorian calendars) and zh-Hans-MO (roc) preserve trailing 月 in standalone months only", () => {
    const hkCalendars = [
      ["buddhist", 12],
      ["coptic", 13],
      ["ethioaa", 13],
      ["ethiopic", 13],
      ["hebrew", 12],
      ["indian", 12],
      ["persian", 12],
      ["roc", 12],
    ];

    for (const [cal, expectedCount] of hkCalendars) {
      const expectedWithYue = Array.from({ length: expectedCount }, (_, i) => `${i + 1}月`);
      const expectedNumeric = Array.from({ length: expectedCount }, (_, i) => String(i + 1));
      const expectedTwoDigit = Array.from({ length: expectedCount }, (_, i) =>
        String(i + 1).padStart(2, "0")
      );

      for (const length of ["long", "short", "narrow"]) {
        expect(Info.months(length, { locale: "zh-Hans-HK", outputCalendar: cal })).toEqual(
          expectedWithYue
        );
        expect(Info.months(length, { locale: `zh-Hans-HK-u-ca-${cal}` })).toEqual(expectedWithYue);
        // Format-context months remain unchanged pure digits
        expect(Info.monthsFormat(length, { locale: "zh-Hans-HK", outputCalendar: cal })).toEqual(
          expectedNumeric
        );
      }

      // Numeric and 2-digit standalone months remain pure digits without 月
      expect(Info.months("numeric", { locale: "zh-Hans-HK", outputCalendar: cal })).toEqual(
        expectedNumeric
      );
      expect(Info.months("2-digit", { locale: "zh-Hans-HK", outputCalendar: cal })).toEqual(
        expectedTwoDigit
      );

      for (const dt of [
        DateTime.utc(2026, 6, 15, { locale: "zh-Hans-HK", outputCalendar: cal }),
        DateTime.utc(2026, 6, 15, { locale: `zh-Hans-HK-u-ca-${cal}` }),
      ]) {
        const expectedLong = dt.toLocaleString({ month: "long" });
        const expectedShort = dt.toLocaleString({ month: "short" });
        const expectedNarrow = dt.toLocaleString({ month: "narrow" });
        expect(expectedLong.endsWith("月")).toBe(true);
        expect(dt.monthLong).toBe(expectedLong);
        expect(dt.monthShort).toBe(expectedShort);
        expect(dt.toFormat("LLLL")).toBe(expectedLong);
        expect(dt.toFormat("LLL")).toBe(expectedShort);
        expect(dt.toFormat("LLLLL")).toBe(expectedNarrow);

        // Numeric/2-digit and format-context tokens stay pure digits without 月
        const digits = expectedLong.slice(0, -1);
        expect(dt.toFormat("L")).toBe(digits);
        expect(dt.toFormat("LL")).toBe(digits.padStart(2, "0"));
        expect(dt.toFormat("M")).toBe(digits);
        expect(dt.toFormat("MM")).toBe(digits.padStart(2, "0"));
        expect(dt.toFormat("MMMM")).toBe(digits);
        expect(dt.toFormat("MMM")).toBe(digits);
        expect(dt.toFormat("MMMMM")).toBe(digits);
      }
    }

    // zh-Hans-MO on roc
    for (const length of ["long", "short", "narrow"]) {
      expect(Info.months(length, { locale: "zh-Hans-MO", outputCalendar: "roc" })).toEqual(
        EXPECTED_12_MONTHS_WITH_YUE
      );
      expect(Info.months(length, { locale: "zh-Hans-MO-u-ca-roc" })).toEqual(
        EXPECTED_12_MONTHS_WITH_YUE
      );
      expect(Info.monthsFormat(length, { locale: "zh-Hans-MO", outputCalendar: "roc" })).toEqual(
        EXPECTED_12_NUMERIC
      );
    }
    expect(Info.months("numeric", { locale: "zh-Hans-MO", outputCalendar: "roc" })).toEqual(
      EXPECTED_12_NUMERIC
    );
    expect(Info.months("2-digit", { locale: "zh-Hans-MO", outputCalendar: "roc" })).toEqual(
      EXPECTED_12_TWO_DIGIT
    );

    const moRoc = DateTime.utc(2026, 6, 15, { locale: "zh-Hans-MO", outputCalendar: "roc" });
    expect(moRoc.monthLong).toBe("6月");
    expect(moRoc.monthShort).toBe("6月");
    expect(moRoc.toFormat("LLLL")).toBe("6月");
    expect(moRoc.toFormat("LLL")).toBe("6月");
    expect(moRoc.toFormat("LLLLL")).toBe("6月");
    expect(moRoc.toFormat("L")).toBe("6");
    expect(moRoc.toFormat("LL")).toBe("06");
    expect(moRoc.toFormat("MMMM")).toBe("6");
    expect(moRoc.toFormat("MMM")).toBe("6");
    expect(moRoc.toFormat("MMMMM")).toBe("6");

    // Numbering systems & UN M.49 aliases for HK (344) and MO (446)
    const hkHanidec = DateTime.utc(2026, 6, 15, {
      locale: "zh-Hans-HK",
      outputCalendar: "roc",
      numberingSystem: "hanidec",
    });
    expect(hkHanidec.monthLong).toBe("六月");
    expect(hkHanidec.toFormat("LLLL")).toBe("六月");
    expect(hkHanidec.toFormat("LLLLL")).toBe("六月");
    expect(hkHanidec.toFormat("L")).toBe("六");
    expect(hkHanidec.toFormat("MMMM")).toBe("六");

    const hk344 = DateTime.utc(2026, 6, 15, { locale: "zh-Hans-344", outputCalendar: "hebrew" });
    expect(hk344.monthLong).toBe(hk344.toLocaleString({ month: "long" }));
    expect(hk344.toFormat("LLLL")).toBe(hk344.toLocaleString({ month: "long" }));

    const mo446 = DateTime.utc(2026, 6, 15, { locale: "zh-Hans-446", outputCalendar: "roc" });
    expect(mo446.monthLong).toBe("6月");
    expect(mo446.toFormat("LLLL")).toBe("6月");

    // Gregorian zh-Hans-HK / zh-Hans-MO remain unchanged
    for (const locale of ["zh-Hans-HK", "zh-Hans-MO"]) {
      const greg = DateTime.utc(2026, 6, 15, { locale });
      expect(greg.monthLong).toBe("六月");
      expect(greg.monthShort).toBe("6月");
      expect(greg.toFormat("LLLLL")).toBe("6");
      expect(greg.toFormat("MMMM")).toBe("6");
    }
  });

  test("leaves zh-CN, zh-TW, zh-HK, zh-MO, zh-MY, zh-Hant-SG, zh-Hant-702, yue, private-use tags, and dz completely unchanged", () => {
    for (const locale of ["zh", "zh-CN", "zh-MY", "zh-x-sg", "zh-x-702"]) {
      const dt = DateTime.utc(2026, 6, 15, { locale });
      expect(dt.monthLong).toBe("六月");
      expect(dt.monthShort).toBe("6月");
      expect(dt.toFormat("LLLL")).toBe("六月");
      expect(dt.toFormat("LLL")).toBe("6月");
      expect(dt.toFormat("LLLLL")).toBe("6");
      expect(dt.toFormat("MMMM")).toBe("6");
      expect(dt.toFormat("MMM")).toBe("6");
      expect(dt.toFormat("MMMMM")).toBe("6");
      expect(Info.monthsFormat("long", { locale })[5]).toBe("6");
    }

    for (const locale of ["zh-TW", "zh-HK", "zh-MO", "zh-Hant-SG", "zh-Hant-702", "yue"]) {
      const dt = DateTime.utc(2026, 6, 15, { locale });
      expect(dt.monthLong).toBe("6月");
      expect(dt.monthShort).toBe("6月");
      expect(dt.toFormat("LLLL")).toBe("6月");
      expect(dt.toFormat("LLL")).toBe("6月");
      expect(dt.toFormat("LLLLL")).toBe("6");
      expect(dt.toFormat("MMMM")).toBe("6");
      expect(dt.toFormat("MMM")).toBe("6");
      expect(dt.toFormat("MMMMM")).toBe("6");
      expect(Info.monthsFormat("long", { locale })[5]).toBe("6");
    }

    // Private-use tag en-x-jpn must NOT trigger Japanese whole-month behavior
    const dtEnXJpn = DateTime.utc(2026, 6, 15, { locale: "en-x-jpn" });
    expect(dtEnXJpn.monthLong).toBe("June");
    expect(dtEnXJpn.monthShort).toBe("Jun");
    expect(dtEnXJpn.toFormat("LLLLL")).toBe("J");
    expect(dtEnXJpn.toFormat("MMMM")).toBe("June");
    expect(Info.months("long", { locale: "en-x-jpn" })[5]).toBe("June");

    // Dzongkha (dz) has a leading literal and must NEVER be altered on Gregorian or non-Gregorian calendars
    for (const cal of ["gregory", "buddhist", "roc"]) {
      const dtDz = DateTime.utc(2026, 6, 15, { locale: "dz", outputCalendar: cal });
      expect(dtDz.monthLong).toBe("སྤྱི་ཟླ་དྲུག་པ");
      expect(dtDz.monthShort).toBe("ཟླ་༦");
      expect(dtDz.toFormat("LLLL")).toBe("སྤྱི་ཟླ་དྲུག་པ");
      expect(dtDz.toFormat("LLL")).toBe("ཟླ་༦");
      expect(dtDz.toFormat("LLLLL")).toBe("༦");
      expect(dtDz.toFormat("LLLL")).not.toContain("སྤྱི་སྤྱི་");
    }

    // Guardrails: zh + hanidec MMMM and zh-CN-u-ca-indian monthsFormatWithYear stay unchanged
    const zhParsed = DateTime.fromFormat(
      "〇三-四-二〇一九 一二:三四:四九 下午",
      "dd-MMMM-yyyy hh:mm:ss a",
      { locale: "zh", numberingSystem: "hanidec", zone: "utc" }
    );
    expect(zhParsed.isValid).toBe(true);
    expect(zhParsed.toISODate()).toBe("2019-04-03");

    const indianLoc = Locale.fromOpts({ locale: "zh-CN-u-ca-indian" });
    expect(indianLoc.monthsFormatWithYear("long")).toEqual(EXPECTED_12_TWO_DIGIT);
  });

  test("usesWholeMonthFormat avoids Intl construction on standard tags and safely handles malformed alias tags", () => {
    Settings.resetCaches();
    const dtfSpy = jest.spyOn(Intl, "DateTimeFormat");
    try {
      const standardExpected = [
        ["en-US", false],
        ["fr-FR", false],
        ["de-DE", false],
        ["ja", true],
        ["ja-JP", true],
        ["zh", false],
        ["zh-CN", false],
        ["zh-TW", false],
        ["zh-HK", false],
        ["zh-Hans-HK", false],
        ["zh-Hans-MO", false],
        ["zh-SG", true],
        ["zh-Hans-SG", true],
        ["cmn-SG", true],
        ["cmn-Hans-SG", true],
        ["zh-Hant-SG", false],
        ["zh-Hant-702", false],
        ["zh-x-sg", false],
        ["zh-x-702", false],
        ["en-x-jpn", false],
        ["x-jpn", false],
        ["x-zh-702", false],
      ];

      for (const [locale, expected] of standardExpected) {
        const loc = Locale.fromOpts({ locale });
        expect(loc.usesWholeMonthFormat("long")).toBe(expected);
      }
      expect(dtfSpy).not.toHaveBeenCalled();

      // Malformed/invalid alias tags safely return false instead of throwing
      for (const invalidLocale of ["jpn--invalid", "zh-702--bad", "zho-SG--bad", "chi-702--bad"]) {
        const loc = Locale.fromOpts({ locale: invalidLocale });
        expect(() => loc.usesWholeMonthFormat("long")).not.toThrow();
        expect(loc.usesWholeMonthFormat("long")).toBe(false);
      }
    } finally {
      dtfSpy.mockRestore();
      Settings.resetCaches();
    }
  });

  test("preserves snapshot SystemZone month after live TZ switch for aliases and zh-Hans-HK", () => {
    const script = `
import assert from "assert";
const { DateTime } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
process.env.TZ = "America/New_York";
const dtJpn = DateTime.local(2023, 12, 31, 23, 0, { locale: "jpn-JP" });
const dtZh702 = DateTime.local(2023, 12, 31, 23, 0, { locale: "zh-702" });
const dtHkRoc = DateTime.local(2023, 12, 31, 23, 0, { locale: "zh-Hans-HK", outputCalendar: "roc" });
assert.strictEqual(dtJpn.monthLong, "12月");
assert.strictEqual(dtJpn.toFormat("LLLLL"), "12月");
assert.strictEqual(dtZh702.monthLong, "12月");
assert.strictEqual(dtZh702.toFormat("MMMM"), "12月");
assert.strictEqual(dtHkRoc.monthLong, "12月");
assert.strictEqual(dtHkRoc.toFormat("LLLL"), "12月");
process.env.TZ = "Asia/Tokyo";
assert.strictEqual(dtJpn.monthLong, "12月");
assert.strictEqual(dtJpn.toFormat("LLLLL"), "12月");
assert.strictEqual(dtZh702.monthLong, "12月");
assert.strictEqual(dtZh702.toFormat("MMMM"), "12月");
assert.strictEqual(dtHkRoc.monthLong, "12月");
assert.strictEqual(dtHkRoc.toFormat("LLLL"), "12月");
`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "pipe",
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC" },
    });
  });
});
