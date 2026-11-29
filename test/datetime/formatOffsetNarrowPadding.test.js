/* global test expect describe */

import { DateTime, FixedOffsetZone, IANAZone } from "../../src/luxon";
import { formatOffset } from "../../src/impl/util";

const FMT = "yyyy-MM-dd HH:mm:ss Z";
const SET_ZONE = { setZone: true };

describe("formatOffset narrow minute padding (DST-FUZZ #3)", () => {
  test("zero-pads single-digit minutes while keeping hours unpadded", () => {
    const cases = [
      [1, "+0:01"],
      [5, "+0:05"],
      [9, "+0:09"],
      [-1, "-0:01"],
      [-5, "-0:05"],
      [-9, "-0:09"],
      [61, "+1:01"],
      [65, "+1:05"],
      [69, "+1:09"],
      [-61, "-1:01"],
      [-65, "-1:05"],
      [-69, "-1:09"],
      [604, "+10:04"],
      [485, "+8:05"],
      [-186, "-3:06"],
      [849, "+14:09"],
      [-729, "-12:09"],
    ];

    for (const [offset, expected] of cases) {
      expect(formatOffset(offset, "narrow")).toBe(expected);
    }
  });

  test("preserves whole-hour, zero, and two-digit minute offsets", () => {
    expect(formatOffset(0, "narrow")).toBe("+0");
    expect(formatOffset(-0, "narrow")).toBe("+0");
    expect(formatOffset(60, "narrow")).toBe("+1");
    expect(formatOffset(-60, "narrow")).toBe("-1");
    expect(formatOffset(360, "narrow")).toBe("+6");
    expect(formatOffset(-360, "narrow")).toBe("-6");
    expect(formatOffset(10, "narrow")).toBe("+0:10");
    expect(formatOffset(-10, "narrow")).toBe("-0:10");
    expect(formatOffset(30, "narrow")).toBe("+0:30");
    expect(formatOffset(-30, "narrow")).toBe("-0:30");
    expect(formatOffset(390, "narrow")).toBe("+6:30");
    expect(formatOffset(-390, "narrow")).toBe("-6:30");
    expect(formatOffset(345, "narrow")).toBe("+5:45");
    expect(formatOffset(-345, "narrow")).toBe("-5:45");
  });

  test("preserves truncation semantics for sub-minute offsets", () => {
    // Sub-minute offsets truncate fractional seconds toward zero
    expect(formatOffset(9.35, "narrow")).toBe("+0:09");
    expect(formatOffset(-1.25, "narrow")).toBe("-0:01");
    expect(formatOffset(604.8667, "narrow")).toBe("+10:04");
    expect(formatOffset(-186.4667, "narrow")).toBe("-3:06");
    expect(formatOffset(-44.5, "narrow")).toBe("-0:44");
    expect(formatOffset(-60.5, "narrow")).toBe("-1");
    expect(formatOffset(-65.5, "narrow")).toBe("-1:05");
    expect(formatOffset(0.5, "narrow")).toBe("+0");
    expect(formatOffset(-0.5, "narrow")).toBe("-0");
  });

  test("round-trips toFormat('Z') for all UTC±H:01..09 fixed offsets", () => {
    const base = DateTime.utc(2024, 6, 15, 12, 34, 56);

    for (const sign of [1, -1]) {
      for (let h = 0; h <= 14; h++) {
        for (let m = 1; m <= 9; m++) {
          const offset = sign * (h * 60 + m);
          const expectedNarrow = `${sign > 0 ? "+" : "-"}${h}:0${m}`;
          const dt = base.setZone(FixedOffsetZone.instance(offset));

          expect(dt.toFormat("Z")).toBe(expectedNarrow);

          const formatted = dt.toFormat(FMT);
          const parsed = DateTime.fromFormat(formatted, FMT, SET_ZONE);
          expect(parsed.isValid).toBe(true);
          expect(parsed.offset).toBe(offset);
          expect(parsed.toMillis()).toBe(dt.toMillis());
          expect(parsed.zoneName).toBe(dt.zoneName);

          const onlyZ = DateTime.fromFormat(dt.toFormat("Z"), "Z", SET_ZONE);
          expect(onlyZ.isValid).toBe(true);
          expect(onlyZ.offset).toBe(offset);
        }
      }
    }
  });

  test("FixedOffsetZone names pad minutes and round-trip parseSpecifier", () => {
    const cases = [
      [5, "UTC+0:05", "Etc/GMT-0:05"],
      [-9, "UTC-0:09", "Etc/GMT+0:09"],
      [65, "UTC+1:05", "Etc/GMT-1:05"],
      [-65, "UTC-1:05", "Etc/GMT+1:05"],
      [604, "UTC+10:04", "Etc/GMT-10:04"],
      [-186, "UTC-3:06", "Etc/GMT+3:06"],
    ];

    const base = DateTime.utc(2024, 6, 15, 12, 0, 0);

    for (const [offset, expectedName, expectedIanaName] of cases) {
      const zone = FixedOffsetZone.instance(offset);
      expect(zone.name).toBe(expectedName);
      expect(zone.offsetName()).toBe(expectedName);
      expect(zone.ianaName).toBe(expectedIanaName);

      const reparsed = FixedOffsetZone.parseSpecifier(zone.name);
      expect(reparsed).not.toBeNull();
      expect(reparsed.isValid).toBe(true);
      expect(reparsed.offset()).toBe(offset);
      expect(reparsed.equals(zone)).toBe(true);

      const dt = base.setZone(zone);
      expect(dt.zoneName).toBe(expectedName);
      expect(dt.offsetNameShort).toBe(expectedName);
      expect(dt.offsetNameLong).toBe(expectedName);
      expect(dt.toFormat("ZZZZ")).toBe(expectedName);
      expect(dt.toFormat("ZZZZZ")).toBe(expectedName);

      const viaZoneName = base.setZone(dt.zoneName);
      expect(viaZoneName.isValid).toBe(true);
      expect(viaZoneName.offset).toBe(offset);
      expect(viaZoneName.zoneName).toBe(expectedName);
    }

    const dt65 = base.setZone(FixedOffsetZone.instance(65));
    const enDt65 = dt65.reconfigure({ locale: "en-US" });
    expect(enDt65.toLocaleString(DateTime.DATETIME_FULL)).toContain("UTC+1:05");
  });

  test("historical IANA zones format and parse cleanly with token 'Z'", () => {
    const cases = [
      ["Australia/Sydney", Date.UTC(1895, 0, 1, 12, 0, 0), "+10:04", 604],
      ["Africa/Algiers", Date.UTC(1891, 5, 1, 12, 0, 0), "+0:09", 9],
      ["Europe/Paris", Date.UTC(1891, 5, 1, 12, 0, 0), "+0:09", 9],
      ["Europe/London", Date.UTC(1840, 0, 1, 12, 0, 0), "-0:01", -1],
      ["Asia/Shanghai", Date.UTC(1900, 0, 1, 12, 0, 0), "+8:05", 485],
      ["America/Sao_Paulo", Date.UTC(1913, 0, 1, 12, 0, 0), "-3:06", -186],
      ["Asia/Taipei", Date.UTC(1890, 0, 1, 12, 0, 0), "+8:06", 486],
      ["America/Bahia_Banderas", Date.UTC(1900, 0, 1, 12, 0, 0), "-7:01", -421],
      ["Africa/Monrovia", Date.UTC(1972, 0, 1, 12, 0, 0), "-0:44", -44],
    ];

    for (const [zoneName, ts, expectedNarrow, expectedTruncOffset] of cases) {
      if (!IANAZone.isValidZone(zoneName)) continue;

      const dt = DateTime.fromMillis(ts, { zone: zoneName });
      expect(dt.toFormat("Z")).toBe(expectedNarrow);

      const formatted = dt.toFormat(FMT);
      const parsed = DateTime.fromFormat(formatted, FMT, SET_ZONE);
      expect(parsed.isValid).toBe(true);
      expect(parsed.offset).toBe(expectedTruncOffset);
      expect(parsed.year).toBe(dt.year);
      expect(parsed.month).toBe(dt.month);
      expect(parsed.day).toBe(dt.day);
      expect(parsed.hour).toBe(dt.hour);
      expect(parsed.minute).toBe(dt.minute);
      expect(parsed.second).toBe(dt.second);

      if (Number.isInteger(dt.offset)) {
        expect(parsed.toMillis()).toBe(dt.toMillis());
      }
    }
  });

  test("all supported IANA zones with 1-digit minutes round-trip 'Z'", () => {
    if (typeof Intl.supportedValuesOf !== "function") return;

    const zones = Intl.supportedValuesOf("timeZone");
    const sampleTimestamps = [
      Date.UTC(1800, 0, 1, 12, 0, 0),
      Date.UTC(1891, 5, 1, 12, 0, 0),
      Date.UTC(1895, 0, 1, 12, 0, 0),
      Date.UTC(1900, 0, 1, 12, 0, 0),
      Date.UTC(1913, 0, 1, 12, 0, 0),
    ];

    let checkedZones = 0;

    for (const zoneName of zones) {
      const iz = IANAZone.create(zoneName);
      for (const ts of sampleTimestamps) {
        const off = iz.offset(ts);
        const mins = Math.trunc(Math.abs(off % 60));
        if (mins > 0 && mins < 10) {
          checkedZones++;
          const dt = DateTime.fromMillis(ts, { zone: iz });
          const narrow = dt.toFormat("Z");
          expect(narrow).toMatch(/^[+-]\d{1,2}:0[1-9]$/);

          const formatted = dt.toFormat(FMT);
          const parsed = DateTime.fromFormat(formatted, FMT, SET_ZONE);
          expect(parsed.isValid).toBe(true);
          expect(parsed.offset).toBe(Math.trunc(off));
          break;
        }
      }
    }

    expect(checkedZones).toBeGreaterThanOrEqual(40);
  });
});
