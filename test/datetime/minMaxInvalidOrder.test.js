/* global test expect describe */

import { DateTime } from "../../src/luxon";

describe("DateTime.min and DateTime.max propagate invalid DateTimes regardless of argument order", () => {
  test("returns the invalid DateTime whether invalid appears first, middle, or last", () => {
    const inv1 = DateTime.invalid("first-bad");
    const inv2 = DateTime.invalid("second-bad");
    const early = DateTime.utc(2024, 1, 1);
    const late = DateTime.utc(2024, 12, 31);

    for (const fn of [DateTime.min, DateTime.max]) {
      expect(fn(inv1, early)).toBe(inv1);
      expect(fn(inv1, early, late)).toBe(inv1);
      expect(fn(early, inv1)).toBe(inv1);
      expect(fn(early, inv1, late)).toBe(inv1);
      expect(fn(early, late, inv1)).toBe(inv1);
      expect(fn(inv1, inv2)).toBe(inv1);
    }

    // Valid comparisons remain unaffected
    expect(DateTime.min(late, early)).toBe(early);
    expect(DateTime.max(early, late)).toBe(late);
  });
});
