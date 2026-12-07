/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Info } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

const EXPECTED_ZH_SG_MONTHS = [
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

describe("Singapore Chinese (zh-SG / zh-Hans-SG) month suffix preservation", () => {
  test("preserves trailing 月 across all 12 months in Info, getters, and toFormat tokens", () => {
    for (const locale of ["zh-SG", "zh-Hans-SG", "ZH-SG", "ZH-HANS-SG", "cmn-SG", "cmn-Hans-SG"]) {
      for (const length of ["long", "short", "narrow"]) {
        expect(Info.months(length, { locale })).toEqual(EXPECTED_ZH_SG_MONTHS);
        expect(Info.monthsFormat(length, { locale })).toEqual(EXPECTED_ZH_SG_MONTHS);
      }

      // Numeric and 2-digit lists remain pure digits without 月
      expect(Info.months("numeric", { locale })).toEqual([
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7",
        "8",
        "9",
        "10",
        "11",
        "12",
      ]);
      expect(Info.months("2-digit", { locale })).toEqual([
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
      ]);
      expect(Info.monthsFormat("numeric", { locale })).toEqual([
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7",
        "8",
        "9",
        "10",
        "11",
        "12",
      ]);

      for (let month = 1; month <= 12; month++) {
        const dt = DateTime.utc(2026, month, 15, 12, 0, 0).setLocale(locale);
        const expected = EXPECTED_ZH_SG_MONTHS[month - 1];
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
  });

  test("parses and round-trips explicit month tokens and macro tokens in zh-SG / zh-Hans-SG without double 月", () => {
    for (const locale of ["zh-SG", "zh-Hans-SG", "ZH-SG"]) {
      for (const fmt of ["yyyy年LLLLdd日", "yyyy年LLLdd日", "yyyy年MMMMdd日", "yyyy年MMMdd日"]) {
        const parsed = DateTime.fromFormat("2026年6月15日", fmt, { locale, zone: "utc" });
        expect(parsed.isValid).toBe(true);
        expect(parsed.toISODate()).toBe("2026-06-15");
      }

      for (const tok of ["MMM", "MMMM", "LLL", "LLLL"]) {
        for (let month = 1; month <= 12; month++) {
          const dt = DateTime.utc(2026, month, 15, 14, 30, 0).setLocale(locale);
          const formatted = dt.toFormat(`yyyy ${tok} dd`);
          expect(formatted).not.toContain("月月");
          const parsed = DateTime.fromFormat(formatted, `yyyy ${tok} dd`, {
            locale,
            zone: "utc",
          });
          expect(parsed.isValid).toBe(true);
          expect(parsed.toISODate()).toBe(dt.toISODate());
        }
      }

      const base = DateTime.utc(2026, 6, 15, 15, 30, 45).setLocale(locale);
      for (const macro of ["DD", "DDD", "DDDD"]) {
        const formatted = base.toFormat(macro);
        expect(formatted).toContain("6月");
        expect(formatted).not.toContain("月月");
        const parsed = DateTime.fromFormat(formatted, macro, { locale, zone: "utc" });
        expect(parsed.isValid).toBe(true);
        expect(parsed.toISODate()).toBe("2026-06-15");
      }

      const ff = base.toFormat("ff");
      expect(ff).toContain("6月");
      expect(ff).not.toContain("月月");
      const parsedFf = DateTime.fromFormat(ff, "ff", { locale, zone: "utc" });
      expect(parsedFf.isValid).toBe(true);
      expect(parsedFf.toISODate()).toBe("2026-06-15");
      expect(parsedFf.hour).toBe(15);
      expect(parsedFf.minute).toBe(30);

      const FF = base.toFormat("FF");
      expect(FF).toContain("6月");
      expect(FF).not.toContain("月月");
      const parsedFF = DateTime.fromFormat(FF, "FF", { locale, zone: "utc" });
      expect(parsedFF.isValid).toBe(true);
      expect(parsedFF.toISODate()).toBe("2026-06-15");
      expect(parsedFF.hour).toBe(15);
      expect(parsedFF.minute).toBe(30);
      expect(parsedFF.second).toBe(45);
    }
  });

  test("handles numberingSystems and all Intl calendars (roc, chinese, hebrew, etc.) consistently on zh-SG / zh-Hans-SG", () => {
    const roc = DateTime.utc(2026, 6, 15, { locale: "zh-SG-u-ca-roc" });
    expect(roc.monthLong).toBe("6月");
    expect(roc.monthShort).toBe("6月");
    expect(roc.toFormat("LLLL")).toBe("6月");
    expect(roc.toFormat("LLL")).toBe("6月");
    expect(roc.toFormat("LLLLL")).toBe("6月");
    expect(roc.toFormat("MMMM")).toBe("6月");
    expect(Info.months("long", { locale: "zh-SG", outputCalendar: "roc" })).toEqual(
      EXPECTED_ZH_SG_MONTHS
    );

    const chinese = DateTime.utc(2026, 6, 15, { locale: "zh-SG-u-ca-chinese" });
    expect(chinese.monthLong).toBe(chinese.toLocaleString({ month: "long" }));
    expect(chinese.monthShort).toBe(chinese.toLocaleString({ month: "short" }));
    expect(chinese.toFormat("LLLL")).toBe(chinese.toLocaleString({ month: "long" }));
    expect(chinese.toFormat("LLLLL")).toBe(chinese.toLocaleString({ month: "narrow" }));

    const hebrew = DateTime.utc(2026, 6, 15, { locale: "zh-SG-u-ca-hebrew" });
    expect(hebrew.monthLong).toBe(hebrew.toLocaleString({ month: "long" }));
    expect(hebrew.monthShort).toBe(hebrew.toLocaleString({ month: "short" }));
    expect(hebrew.toFormat("LLLL")).toBe(hebrew.toLocaleString({ month: "long" }));
    expect(hebrew.toFormat("LLLLL")).toBe(hebrew.toLocaleString({ month: "narrow" }));

    for (const cal of Intl.supportedValuesOf("calendar")) {
      for (const locale of ["zh-SG", "zh-Hans-SG"]) {
        const dt = DateTime.utc(2026, 6, 15, { locale, outputCalendar: cal });
        expect(dt.monthShort).toBe(dt.toFormat("LLL"));
        expect(dt.monthLong).toBe(dt.toFormat("LLLL"));
        expect(dt.monthShort).toBe(dt.toLocaleString({ month: "short" }));
        expect(dt.monthLong).toBe(dt.toLocaleString({ month: "long" }));
        expect(dt.toFormat("LLLLL")).toBe(dt.toLocaleString({ month: "narrow" }));
      }
    }

    const hanidec = DateTime.utc(2026, 6, 15, { locale: "zh-SG", numberingSystem: "hanidec" });
    expect(hanidec.monthLong).toBe("六月");
    expect(hanidec.monthShort).toBe("六月");
    expect(hanidec.toFormat("LLLL")).toBe("六月");
    expect(hanidec.toFormat("LLLLL")).toBe("六月");
    expect(hanidec.toFormat("MMMM")).toBe("六月");

    const fullwide = DateTime.utc(2026, 6, 15, { locale: "zh-Hans-SG-u-nu-fullwide" });
    expect(fullwide.monthLong).toBe("６月");
    expect(fullwide.toFormat("LLLLL")).toBe("６月");
    expect(fullwide.toFormat("MMMMM")).toBe("６月");
  });

  test("leaves zh-CN, zh-TW, zh-HK, zh-Hant-SG, zh, dz, ko, ja, and en-US unchanged", () => {
    const dtZhCn = DateTime.utc(2026, 6, 15, { locale: "zh-CN" });
    expect(dtZhCn.monthLong).toBe("六月");
    expect(dtZhCn.monthShort).toBe("6月");
    expect(dtZhCn.toFormat("LLLLL")).toBe("6");
    expect(dtZhCn.toFormat("MMMM")).toBe("6");
    expect(Info.monthsFormat("long", { locale: "zh-CN" })[5]).toBe("6");

    const dtZh = DateTime.utc(2026, 6, 15, { locale: "zh" });
    expect(dtZh.monthLong).toBe("六月");
    expect(dtZh.toFormat("MMMM")).toBe("6");

    // Guardrail: zh + hanidec MMMM still matches "四" (tokenParse.test.js:941-960)
    const zhParsed = DateTime.fromFormat(
      "〇三-四-二〇一九 一二:三四:四九 下午",
      "dd-MMMM-yyyy hh:mm:ss a",
      { locale: "zh", numberingSystem: "hanidec", zone: "utc" }
    );
    expect(zhParsed.isValid).toBe(true);
    expect(zhParsed.toISODate()).toBe("2019-04-03");

    for (const locale of ["zh-TW", "zh-HK", "zh-Hant-SG"]) {
      const dt = DateTime.utc(2026, 6, 15, { locale });
      expect(dt.monthLong).toBe("6月");
      expect(dt.monthShort).toBe("6月");
      expect(dt.toFormat("LLLLL")).toBe("6");
      expect(dt.toFormat("MMMM")).toBe("6");
    }

    // Dzongkha (dz) must NOT use .format() which doubles the leading prefix literal
    const dtDz = DateTime.utc(2026, 6, 15, { locale: "dz" });
    expect(dtDz.monthLong).toBe("སྤྱི་ཟླ་དྲུག་པ");
    expect(dtDz.toFormat("LLLL")).toBe("སྤྱི་ཟླ་དྲུག་པ");
    expect(dtDz.toFormat("LLLL")).not.toContain("སྤྱི་སྤྱི་");

    const dtKo = DateTime.utc(2026, 6, 15, { locale: "ko" });
    expect(dtKo.monthLong).toBe("6월");
    expect(dtKo.toFormat("MMMM")).toBe("6월");

    const dtEn = DateTime.utc(2026, 6, 15, { locale: "en-US" });
    expect(dtEn.monthLong).toBe("June");
    expect(dtEn.monthShort).toBe("Jun");
    expect(dtEn.toFormat("LLLLL")).toBe("J");
  });

  test("preserves snapshot SystemZone month for zh-SG after live TZ switch", () => {
    const script = `
import assert from "assert";
const { DateTime } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
process.env.TZ = "America/New_York";
const dt = DateTime.local(2023, 12, 31, 23, 0, { locale: "zh-SG" });
assert.strictEqual(dt.monthLong, "12月");
assert.strictEqual(dt.monthShort, "12月");
assert.strictEqual(dt.toFormat("LLLL"), "12月");
assert.strictEqual(dt.toFormat("LLLLL"), "12月");
assert.strictEqual(dt.toFormat("MMMM"), "12月");
process.env.TZ = "Asia/Singapore";
assert.strictEqual(dt.monthLong, "12月");
assert.strictEqual(dt.monthShort, "12月");
assert.strictEqual(dt.toFormat("LLLL"), "12月");
assert.strictEqual(dt.toFormat("LLLLL"), "12月");
assert.strictEqual(dt.toFormat("MMMM"), "12月");
`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "pipe",
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC" },
    });
  });
});
