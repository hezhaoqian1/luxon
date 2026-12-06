/* global test expect describe */

import { DateTime } from "../../src/luxon";

function intlExpectedYear(localeTag, jsDate, yearStyle = "numeric") {
  const parts = new Intl.DateTimeFormat(localeTag, {
    year: yearStyle,
    timeZone: "UTC",
  }).formatToParts(jsDate);
  const part =
    parts.find((p) => p.type.toLowerCase() === "year") ||
    parts.find((p) => p.type.toLowerCase() === "relatedyear") ||
    parts.find((p) => p.type.toLowerCase() === "yearname");
  return part ? part.value : null;
}

describe("Lunisolar calendar year formatting via relatedYear fallback", () => {
  const oct2024 = DateTime.utc(2024, 10, 3, 12, 0, 0);
  const preLny2024 = DateTime.utc(2024, 1, 15, 12, 0, 0);
  const lny2024 = DateTime.utc(2024, 2, 10, 12, 0, 0);

  test("formats y, yy, yyyy, yyyyyy, and yyyy-MM-dd without 'null' under chinese and dangi calendars", () => {
    for (const cal of ["chinese", "dangi"]) {
      for (const locale of ["en-US", "zh-CN", "ko-KR", "ar-SA", "vi"]) {
        const dt = oct2024.reconfigure({ locale, outputCalendar: cal });
        const tag = `${locale}-u-ca-${cal}`;
        const expectedNumeric = intlExpectedYear(tag, oct2024.toJSDate(), "numeric");
        const expected2Digit = intlExpectedYear(tag, oct2024.toJSDate(), "2-digit");

        expect(expectedNumeric).not.toBeNull();
        expect(expected2Digit).not.toBeNull();

        expect(dt.toFormat("y")).toBe(expectedNumeric);
        expect(dt.toFormat("yy")).toBe(expected2Digit);
        expect(dt.toFormat("yyyy")).toBe(expectedNumeric);
        expect(dt.toFormat("yyyyyy")).toBe(expectedNumeric);

        const formatted = dt.toFormat("yyyy-MM-dd");
        expect(formatted).not.toContain("null");
        expect(formatted.startsWith(`${expectedNumeric}-`)).toBe(true);
      }
    }
  });

  test("reflects lunisolar year transition across Lunar New Year and works via opts or BCP 47 tag", () => {
    for (const cal of ["chinese", "dangi"]) {
      // 2024-01-15 precedes Lunar New Year (2024-02-10), so lunisolar relatedYear is 2023
      expect(
        preLny2024.reconfigure({ locale: "en-US", outputCalendar: cal }).toFormat("yyyy")
      ).toBe("2023");
      expect(lny2024.reconfigure({ locale: "en-US", outputCalendar: cal }).toFormat("yyyy")).toBe(
        "2024"
      );

      // Per-call options and BCP 47 -u-ca- extension
      expect(oct2024.toFormat("yyyy", { locale: "en-US", outputCalendar: cal })).toBe("2024");
      expect(oct2024.setLocale(`en-US-u-ca-${cal}`).toFormat("yyyy")).toBe("2024");
    }
  });

  test("respects non-Latin numberingSystem under lunisolar calendars", () => {
    const cases = [
      ["en-US", "chinese", "hanidec"],
      ["zh-CN", "chinese", "hanidec"],
      ["en-US", "dangi", "hanidec"],
      ["en-US", "chinese", "arab"],
      ["en-US", "dangi", "arab"],
      ["en-US", "chinese", "beng"],
    ];

    for (const [locale, cal, ns] of cases) {
      const dt = oct2024.reconfigure({ locale, outputCalendar: cal, numberingSystem: ns });
      const tag = `${locale}-u-ca-${cal}-nu-${ns}`;
      const expectedYear = intlExpectedYear(tag, oct2024.toJSDate(), "numeric");

      expect(expectedYear).not.toBeNull();
      expect(dt.toFormat("y")).toBe(expectedYear);
      expect(dt.toFormat("yyyy")).toBe(expectedYear);

      const full = dt.toFormat("yyyy-MM-dd");
      expect(full).not.toContain("null");
      expect(full.startsWith(`${expectedYear}-`)).toBe(true);
    }
  });

  test("falls back to yearName when ICU omits both year and relatedYear", () => {
    for (const cal of ["chinese", "dangi"]) {
      for (const locale of ["ja-JP", "fr-FR", "de-DE", "ru-RU"]) {
        const dt = oct2024.reconfigure({ locale, outputCalendar: cal });
        const tag = `${locale}-u-ca-${cal}`;
        const expected = intlExpectedYear(tag, oct2024.toJSDate(), "numeric");

        expect(expected).not.toBeNull();
        expect(dt.toFormat("y")).toBe(expected);
        expect(dt.toFormat("yyyy")).toBe(expected);
        expect(dt.toFormat("yyyy-MM-dd")).not.toContain("null");
      }
    }
  });

  test("preserves exact year formatting for non-lunisolar calendars", () => {
    expect(
      oct2024.reconfigure({ locale: "en-US", outputCalendar: "gregory" }).toFormat("yyyy")
    ).toBe("2024");

    const otherCalendars = [
      "buddhist",
      "hebrew",
      "islamic",
      "persian",
      "japanese",
      "roc",
      "indian",
      "coptic",
      "ethiopic",
    ];
    for (const cal of otherCalendars) {
      const dt = oct2024.reconfigure({ locale: "en-US", outputCalendar: cal });
      const tag = `en-US-u-ca-${cal}`;
      const expected = intlExpectedYear(tag, oct2024.toJSDate(), "numeric");
      expect(dt.toFormat("y")).toBe(expected);
      expect(dt.toFormat("yyyy")).toBe(expected);
    }
  });
});
