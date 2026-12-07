/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Info } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

describe("Japanese (ja / ja-JP) narrow month tokens (MMMMM / LLLLL)", () => {
  test("includes 月 across all 12 months for ja, ja-JP, and JA-JP matching Info and Intl", () => {
    const expected = [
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

    for (const locale of ["ja", "ja-JP", "JA-JP"]) {
      const infoStandalone = Info.months("narrow", { locale });
      const infoFormat = Info.monthsFormat("narrow", { locale });
      const dtf = new Intl.DateTimeFormat(locale, { month: "narrow", timeZone: "UTC" });

      expect(infoStandalone).toEqual(expected);
      expect(infoFormat).toEqual(expected);

      for (let month = 1; month <= 12; month++) {
        const dt = DateTime.utc(2024, month, 14, 12, 0, 0).setLocale(locale);
        const intlVal = dtf.format(dt.toJSDate());
        expect(dt.toFormat("MMMMM")).toBe(expected[month - 1]);
        expect(dt.toFormat("LLLLL")).toBe(expected[month - 1]);
        expect(dt.toFormat("MMMMM")).toBe(intlVal);
        expect(dt.toFormat("LLLLL")).toBe(intlVal);
        expect(dt.toFormat("MMMMM")).toBe(infoFormat[month - 1]);
        expect(dt.toFormat("LLLLL")).toBe(infoStandalone[month - 1]);
      }
    }
  });

  test("preserves numeric/short/long ja month tokens and respects numberingSystem and outputCalendar", () => {
    const dt = DateTime.utc(2024, 5, 14, 12, 0, 0).setLocale("ja-JP");
    expect(dt.toFormat("M")).toBe("5");
    expect(dt.toFormat("MM")).toBe("05");
    expect(dt.toFormat("L")).toBe("5");
    expect(dt.toFormat("LL")).toBe("05");
    expect(dt.toFormat("MMM")).toBe("5月");
    expect(dt.toFormat("MMMM")).toBe("5月");
    expect(dt.toFormat("LLL")).toBe("5月");
    expect(dt.toFormat("LLLL")).toBe("5月");

    for (const locale of [
      "ja-JP-u-nu-hanidec",
      "ja-JP-u-nu-fullwide",
      "ja-JP-u-ca-japanese",
      "ja-JP-u-ca-hebrew",
      "ja-JP-u-ca-chinese",
    ]) {
      const variant = DateTime.utc(2024, 5, 14, 12, 0, 0, { locale });
      const intlVal = new Intl.DateTimeFormat(locale, {
        month: "narrow",
        timeZone: "UTC",
      }).format(variant.toJSDate());
      expect(variant.toFormat("MMMMM")).toBe(intlVal);
      expect(variant.toFormat("LLLLL")).toBe(intlVal);
    }

    expect(
      DateTime.utc(2024, 5, 14, { locale: "ja-JP", numberingSystem: "hanidec" }).toFormat("MMMMM")
    ).toBe("五月");
    expect(
      DateTime.utc(2024, 5, 14, { locale: "ja-JP", numberingSystem: "fullwide" }).toFormat("LLLLL")
    ).toBe("５月");
  });

  test("leaves non-Japanese narrow month tokens unchanged", () => {
    expect(DateTime.utc(2024, 5, 14, { locale: "en-US" }).toFormat("MMMMM")).toBe("M");
    expect(DateTime.utc(2024, 5, 14, { locale: "en-US" }).toFormat("LLLLL")).toBe("M");
    expect(DateTime.utc(2024, 5, 14, { locale: "zh" }).toFormat("MMMMM")).toBe(
      Info.monthsFormat("narrow", { locale: "zh" })[4]
    );
    expect(DateTime.utc(2024, 5, 14, { locale: "ko" }).toFormat("MMMMM")).toBe(
      Info.monthsFormat("narrow", { locale: "ko" })[4]
    );
  });

  test("preserves snapshot SystemZone month for ja-JP MMMMM and LLLLL after live TZ switch", () => {
    const script = `
import assert from "assert";
const { DateTime } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
process.env.TZ = "America/New_York";
const dt = DateTime.local(2023, 12, 31, 23, 0, { locale: "ja-JP" });
assert.strictEqual(dt.toFormat("MMMMM"), "12月");
assert.strictEqual(dt.toFormat("LLLLL"), "12月");
process.env.TZ = "Asia/Tokyo";
assert.strictEqual(dt.toFormat("MMMMM"), "12月");
assert.strictEqual(dt.toFormat("LLLLL"), "12月");
`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "pipe",
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC" },
    });
  });
});
