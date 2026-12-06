/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";
import { InvalidArgumentError, InvalidDateTimeError } from "../../src/errors";

function withThrowOnInvalid(val, fn) {
  const prev = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    fn();
  } finally {
    Settings.throwOnInvalid = prev;
  }
}

describe("DateTime.fromSeconds IEEE-754 millisecond round-trip exactness", () => {
  test("preserves exact integer milliseconds on known IEEE-754 lossy toSeconds -> fromSeconds round-trips", () => {
    // Positive epoch example: 1095611702324 / 1000 * 1000 === 1095611702323.9999
    const pos = DateTime.fromMillis(1095611702324, { zone: "utc" });
    const posRt = DateTime.fromSeconds(pos.toSeconds(), { zone: "utc" });
    expect(posRt.isValid).toBe(true);
    expect(posRt.toMillis()).toBe(1095611702324);
    expect(posRt.toISO()).toBe("2004-09-19T16:35:02.324Z");
    expect(posRt.toJSDate().getTime()).toBe(1095611702324);
    expect(posRt.toUnixInteger()).toBe(1095611702);
    expect(posRt.toFormat("x")).toBe("1095611702324");
    expect(posRt.equals(pos)).toBe(true);

    // Negative epoch example: -1001 / 1000 * 1000 === -1000.9999999999999
    const neg = DateTime.fromMillis(-1001, { zone: "utc" });
    const negRt = DateTime.fromSeconds(neg.toSeconds(), { zone: "utc" });
    expect(negRt.isValid).toBe(true);
    expect(negRt.toMillis()).toBe(-1001);
    expect(negRt.toISO()).toBe("1969-12-31T23:59:58.999Z");
    expect(negRt.toJSDate().getTime()).toBe(-1001);
    expect(negRt.toUnixInteger()).toBe(-2);
    expect(negRt.toFormat("x")).toBe("-1001");
    expect(negRt.equals(neg)).toBe(true);

    // Direct decimal literals that suffer IEEE-754 * 1000 drift
    const directCases = [
      [1.001, 1001, "1970-01-01T00:00:01.001Z"],
      [-1.001, -1001, "1969-12-31T23:59:58.999Z"],
      [1095611702.324, 1095611702324, "2004-09-19T16:35:02.324Z"],
      [-1095611702.324, -1095611702324, "1935-04-14T07:24:57.676Z"],
      [1700000000.29, 1700000000290, "2023-11-14T22:13:20.290Z"],
      [-1700000000.29, -1700000000290, "1916-02-18T01:46:39.710Z"],
    ];

    for (const [sec, expectedMs, expectedIso] of directCases) {
      const dt = DateTime.fromSeconds(sec, { zone: "utc" });
      expect(dt.toMillis()).toBe(expectedMs);
      expect(dt.toISO()).toBe(expectedIso);
      expect(dt.toJSDate().getTime()).toBe(expectedMs);
      expect(dt.toSeconds()).toBe(sec);
    }
  });

  test("round-trips dense sweeps across historical, modern, high-magnitude half-ulp, and ±MAX_DATE timestamps", () => {
    const anchors = [
      -8.64e15, // -MAX_DATE
      -4503599627370496, // -2^52 (exact half-ulp band boundary)
      -4398046511104000, // -1000 * 2^42 (raw = ms + 0.5 band!)
      Date.UTC(1900, 0, 1),
      -5000,
      0,
      1095611702000,
      Date.UTC(2024, 2, 10, 6, 59, 59),
      Date.UTC(2040, 0, 1),
      4398046511104000, // +1000 * 2^42 (raw = ms + 0.5 band!)
      4503599627370496 - 1000, // near +2^52
      8.64e15 - 1000, // +MAX_DATE
    ];

    for (const base of anchors) {
      for (let i = 0; i <= 1000; i++) {
        const ms = base + i;
        if (Math.abs(ms) > 8.64e15) continue;
        const sec = ms / 1000;
        const dt = DateTime.fromSeconds(sec, { zone: "utc" });
        expect(dt.isValid).toBe(true);
        expect(Object.is(dt.toMillis(), ms + 0)).toBe(true);
        expect(dt.toJSDate().getTime()).toBe(ms);
        expect(dt.toSeconds()).toBe(sec);
      }
    }
  });

  test("preserves round-trip exactness across DST folds and IANA zones", () => {
    const cases = [
      ["America/New_York", "2024-11-03T01:30:00.324-04:00"],
      ["America/New_York", "2024-11-03T01:30:00.324-05:00"],
      ["Australia/Lord_Howe", "2024-04-07T01:45:00.001+11:00"],
      ["Australia/Lord_Howe", "2024-04-07T01:45:00.001+10:30"],
      ["Asia/Tokyo", "1970-01-01T08:59:58.999+09:00"], // ts = -1001
      ["America/New_York", "2004-10-31T01:30:00.324-04:00"],
      ["America/New_York", "2004-10-31T01:30:00.324-05:00"],
    ];

    for (const [zone, iso] of cases) {
      const dt = DateTime.fromISO(iso, { zone });
      const rt = DateTime.fromSeconds(dt.toSeconds(), { zone });
      expect(rt.isValid).toBe(true);
      expect(rt.toMillis()).toBe(dt.toMillis());
      expect(rt.toISO()).toBe(dt.toISO());
      expect(rt.equals(dt)).toBe(true);
    }
  });

  test("normalizes -0 to +0 and preserves genuine sub-millisecond fractional timestamps", () => {
    const negZero = DateTime.fromSeconds(-0, { zone: "utc" });
    expect(negZero.isValid).toBe(true);
    expect(Object.is(negZero.toMillis(), 0)).toBe(true);
    expect(negZero.equals(DateTime.fromMillis(0, { zone: "utc" }))).toBe(true);

    // Genuine sub-millisecond inputs must NOT be snapped away from seconds * 1000
    for (const s of [0.0005, -0.0005, 0.0001, -0.0001, 1000.0005, -1000.0005, 1700000000.1235]) {
      const dt = DateTime.fromSeconds(s, { zone: "utc" });
      expect(dt.isValid).toBe(true);
      expect(dt.toMillis()).toBe(s * 1000);
    }
  });

  test("keeps non-numeric, non-finite, and out-of-range handling unchanged", () => {
    expect(() => DateTime.fromSeconds("1000")).toThrow(InvalidArgumentError);
    expect(() => DateTime.fromSeconds(null)).toThrow(InvalidArgumentError);
    expect(() => DateTime.fromSeconds(undefined)).toThrow(InvalidArgumentError);

    for (const bad of [
      NaN,
      Infinity,
      -Infinity,
      1e308,
      -1e308,
      8.64e12 + 0.001,
      -8.64e12 - 0.001,
    ]) {
      const dt = DateTime.fromSeconds(bad, { zone: "utc" });
      expect(dt.isValid).toBe(false);
    }

    withThrowOnInvalid(true, () => {
      expect(() => DateTime.fromSeconds(NaN)).toThrow(InvalidDateTimeError);
      expect(() => DateTime.fromSeconds(Infinity)).toThrow(InvalidDateTimeError);
      expect(() => DateTime.fromSeconds(8.64e12 + 1)).toThrow(InvalidDateTimeError);
    });
  });
});
