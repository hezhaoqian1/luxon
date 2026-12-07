/* global test expect describe */

import { IANAZone, Settings, SystemZone } from "../../src/luxon";
import { formatOffset, parseZoneInfo } from "../../src/impl/util";

const MAX_DATE = 8.64e15;
const SAMPLE_TS = Date.UTC(2024, 6, 15, 12, 0, 0);
const INVALID_TIMESTAMPS = [
  NaN,
  Infinity,
  -Infinity,
  MAX_DATE + 1,
  -MAX_DATE - 1,
  undefined,
  "not-a-date",
];

function nativeZoneName(ts, timeZoneName, locale, timeZone) {
  const opts = { timeZoneName };
  if (timeZone) {
    opts.timeZone = timeZone;
  }
  const part = new Intl.DateTimeFormat(locale, opts)
    .formatToParts(new Date(ts))
    .find((m) => m.type.toLowerCase() === "timezonename");
  return part ? part.value : null;
}

describe("SystemZone#offsetName default opts, null locale, and invalid timestamp offset safety", () => {
  test("SystemZone#offsetName accepts omitted options object without throwing TypeError", () => {
    expect(SystemZone.instance.offsetName(SAMPLE_TS)).toBeNull();
    expect(SystemZone.instance.offsetName(SAMPLE_TS, undefined)).toBeNull();
    expect(SystemZone.instance.offsetName(SAMPLE_TS, {})).toBeNull();
    expect(SystemZone.instance.offsetName(NaN)).toBeNull();
    expect(SystemZone.instance.offsetName()).toBeNull();
    expect(SystemZone.instance.offsetName(SAMPLE_TS, { format: "short", locale: "en-US" })).toBe(
      nativeZoneName(SAMPLE_TS, "short", "en-US")
    );
  });

  test("parseZoneInfo and zone#offsetName treat null locale like undefined while preserving RangeError on invalid format/locale", () => {
    const ny = IANAZone.create("America/New_York");
    const expectedNyShort = nativeZoneName(SAMPLE_TS, "short", undefined, "America/New_York");
    const expectedSysShort = nativeZoneName(SAMPLE_TS, "short", undefined);
    const expectedSysLong = nativeZoneName(SAMPLE_TS, "long", undefined);

    expect(parseZoneInfo(SAMPLE_TS, "short", null, "America/New_York")).toBe(expectedNyShort);
    expect(parseZoneInfo(SAMPLE_TS, "long", null)).toBe(expectedSysLong);
    expect(ny.offsetName(SAMPLE_TS, { format: "short", locale: null })).toBe(expectedNyShort);
    expect(SystemZone.instance.offsetName(SAMPLE_TS, { format: "short", locale: null })).toBe(
      expectedSysShort
    );

    const savedLocale = Settings.defaultLocale;
    try {
      Settings.defaultLocale = null;
      expect(ny.offsetName(SAMPLE_TS, { format: "short", locale: Settings.defaultLocale })).toBe(
        expectedNyShort
      );
      expect(
        SystemZone.instance.offsetName(SAMPLE_TS, {
          format: "short",
          locale: Settings.defaultLocale,
        })
      ).toBe(expectedSysShort);
    } finally {
      Settings.defaultLocale = savedLocale;
    }

    expect(() => ny.offsetName(SAMPLE_TS, { format: "blorp", locale: "en-US" })).toThrow(
      RangeError
    );
    expect(() => ny.offsetName(SAMPLE_TS, { format: "blorp", locale: null })).toThrow(RangeError);
    expect(() =>
      SystemZone.instance.offsetName(SAMPLE_TS, { format: "blorp", locale: "en-US" })
    ).toThrow(RangeError);
    expect(() => parseZoneInfo(SAMPLE_TS, "short", "", "America/New_York")).toThrow(RangeError);
  });

  test("parseZoneInfo and zone#offsetName return null for invalid timestamps and preserve +-MAX_DATE", () => {
    const ny = IANAZone.create("America/New_York");

    for (const badTs of INVALID_TIMESTAMPS) {
      expect(parseZoneInfo(badTs, "short", "en-US", "America/New_York")).toBeNull();
      expect(parseZoneInfo(badTs, "long", null)).toBeNull();
      expect(
        SystemZone.instance.offsetName(badTs, { format: "short", locale: "en-US" })
      ).toBeNull();
      expect(SystemZone.instance.offsetName(badTs, { format: "long", locale: null })).toBeNull();
      expect(ny.offsetName(badTs, { format: "short", locale: "en-US" })).toBeNull();
      expect(ny.offsetName(badTs, { format: "long", locale: null })).toBeNull();
    }

    for (const edgeTs of [MAX_DATE, -MAX_DATE]) {
      expect(ny.offsetName(edgeTs, { format: "short", locale: "en-US" })).toBe(
        nativeZoneName(edgeTs, "short", "en-US", "America/New_York")
      );
      expect(SystemZone.instance.offsetName(edgeTs, { format: "short", locale: "en-US" })).toBe(
        nativeZoneName(edgeTs, "short", "en-US")
      );
    }
  });

  test("formatOffset and zone#formatOffset return empty string for non-finite offsets and invalid timestamps", () => {
    const ny = IANAZone.create("America/New_York");
    const formats = ["short", "narrow", "techie"];

    for (const badOffset of [NaN, Infinity, -Infinity]) {
      for (const fmt of [...formats, "blorp"]) {
        expect(formatOffset(badOffset, fmt)).toBe("");
      }
    }

    for (const badTs of INVALID_TIMESTAMPS) {
      for (const fmt of formats) {
        expect(SystemZone.instance.formatOffset(badTs, fmt)).toBe("");
        expect(ny.formatOffset(badTs, fmt)).toBe("");
      }
    }

    expect(formatOffset(0, "short")).toBe("+00:00");
    expect(formatOffset(-0, "narrow")).toBe("+0");
    expect(formatOffset(-300, "techie")).toBe("-0500");
    expect(formatOffset(330, "short")).toBe("+05:30");
    expect(formatOffset(-44.5, "narrow")).toBe("-0:44");
    expect(() => formatOffset(-180, "blorp")).toThrow(RangeError);
    expect(() => ny.formatOffset(SAMPLE_TS, "blorp")).toThrow(RangeError);
    expect(() => SystemZone.instance.formatOffset(SAMPLE_TS, "blorp")).toThrow(RangeError);
  });
});
