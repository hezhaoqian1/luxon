/* global test expect describe */

import { DateTime, FixedOffsetZone } from "../../src/luxon";

describe("FixedOffsetZone invalid instance method contracts", () => {
  const ts = Date.UTC(2024, 5, 15, 12, 0, 0);
  const invalidInputs = [
    1440,
    -1440,
    1500,
    -1500,
    Number.MAX_SAFE_INTEGER,
    Number.MIN_SAFE_INTEGER,
    NaN,
    Infinity,
    -Infinity,
    0.5,
    -0.5,
    1439.5,
    -1439.5,
    "CDT",
    "5",
    "",
    null,
    undefined,
    {},
    Symbol("bad"),
  ];

  test("invalid FixedOffsetZone returns NaN/empty/null/false from offset, formatOffset, offsetName, and equals", () => {
    for (const input of invalidInputs) {
      for (const zone of [new FixedOffsetZone(input), FixedOffsetZone.instance(input)]) {
        expect(zone.isValid).toBe(false);
        expect(zone.type).toBe("fixed");
        expect(Number.isNaN(zone.offset())).toBe(true);
        expect(Number.isNaN(zone.offset(ts))).toBe(true);
        expect(zone.formatOffset(ts, "short")).toBe("");
        expect(zone.formatOffset(ts, "narrow")).toBe("");
        expect(zone.formatOffset(ts, "techie")).toBe("");
        expect(zone.formatOffset(ts, "blorp")).toBe("");
        expect(zone.offsetName()).toBeNull();
        expect(zone.offsetName(ts, { format: "short", locale: "en-US" })).toBeNull();
        expect(zone.equals(zone)).toBe(false);
        expect(zone.equals(new FixedOffsetZone(input))).toBe(false);
        expect(zone.equals(FixedOffsetZone.utcInstance)).toBe(false);
        expect(FixedOffsetZone.utcInstance.equals(zone)).toBe(false);
      }
    }

    expect(FixedOffsetZone.utcInstance.equals({ type: "fixed", fixed: 0, isValid: false })).toBe(
      false
    );
  });

  test("invalid FixedOffsetZone reports String(offset) for name, ianaName, and invalidExplanation without misleading UTC strings", () => {
    for (const input of invalidInputs) {
      const expectedName = String(input);
      const zone = new FixedOffsetZone(input);
      expect(zone.name).toBe(expectedName);
      expect(zone.ianaName).toBe(expectedName);
      expect(zone.name).not.toMatch(/^UTC([+-]0|-NaN|[+-]Infinity)?$/);

      const dt = DateTime.fromMillis(0, { zone });
      expect(dt.isValid).toBe(false);
      expect(dt.invalidReason).toBe("unsupported zone");
      expect(dt.invalidExplanation).toBe(`the zone "${expectedName}" is not supported`);
    }
  });

  test("valid FixedOffsetZone instances preserve offset, formatOffset, offsetName, name, ianaName, and equals", () => {
    const cases = [
      [0, "UTC", "Etc/UTC", "+00:00", "+0", "+0000"],
      [-0, "UTC", "Etc/UTC", "+00:00", "+0", "+0000"],
      [60, "UTC+1", "Etc/GMT-1", "+01:00", "+1", "+0100"],
      [-330, "UTC-5:30", "Etc/GMT+5:30", "-05:30", "-5:30", "-0530"],
      [1439, "UTC+23:59", "Etc/GMT-23:59", "+23:59", "+23:59", "+2359"],
      [-1439, "UTC-23:59", "Etc/GMT+23:59", "-23:59", "-23:59", "-2359"],
    ];

    for (const [offset, name, ianaName, shortFmt, narrowFmt, techieFmt] of cases) {
      const expectedOffset = offset === 0 ? 0 : offset;
      const zone = FixedOffsetZone.instance(offset);
      expect(zone.isValid).toBe(true);
      expect(Object.is(zone.offset(), expectedOffset)).toBe(true);
      expect(zone.name).toBe(name);
      expect(zone.ianaName).toBe(ianaName);
      expect(zone.offsetName()).toBe(name);
      expect(zone.formatOffset(ts, "short")).toBe(shortFmt);
      expect(zone.formatOffset(ts, "narrow")).toBe(narrowFmt);
      expect(zone.formatOffset(ts, "techie")).toBe(techieFmt);
      expect(() => zone.formatOffset(ts, "blorp")).toThrow(RangeError);
      expect(zone.equals(new FixedOffsetZone(offset))).toBe(true);
      expect(zone.equals(FixedOffsetZone.instance(expectedOffset === 0 ? 60 : 0))).toBe(false);
    }
  });
});
