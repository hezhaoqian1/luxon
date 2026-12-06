/* global test expect describe */

import { DateTime } from "../../src/luxon";

describe("DateTime.fromMillis(-0) normalizes negative zero to +0", () => {
  test("never leaks -0 in toMillis, valueOf, toSeconds, or toUnixInteger across zones", () => {
    for (const zone of ["utc", "America/New_York", "Asia/Tokyo", "system"]) {
      const dt = DateTime.fromMillis(-0, { zone });
      expect(dt.isValid).toBe(true);
      expect(Object.is(dt.toMillis(), 0)).toBe(true);
      expect(Object.is(dt.valueOf(), 0)).toBe(true);
      expect(Object.is(dt.toSeconds(), 0)).toBe(true);
      expect(Object.is(dt.toUnixInteger(), 0)).toBe(true);
      expect(Object.is(dt.toJSDate().getTime(), 0)).toBe(true);
    }

    // Preserves non-zero timestamps and invalid inputs cleanly
    expect(DateTime.fromMillis(1000, { zone: "utc" }).toMillis()).toBe(1000);
    expect(DateTime.fromMillis(-1000, { zone: "utc" }).toMillis()).toBe(-1000);
    expect(DateTime.fromMillis(NaN).isValid).toBe(false);
    expect(DateTime.fromMillis(8.64e15 + 1).isValid).toBe(false);
    expect(DateTime.fromMillis(-8.64e15 - 1).isValid).toBe(false);
  });
});
