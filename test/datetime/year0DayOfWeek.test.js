/* global test expect describe */

import { DateTime } from "../../src/luxon";

describe("Proleptic Gregorian dayOfWeek for Year 0000 leap day (0000-02-29)", () => {
  test("computes Tuesday (2) for 0000-02-29 without JS Date 1900 non-leap rollover", () => {
    const feb28 = DateTime.utc(0, 2, 28);
    const feb29 = DateTime.utc(0, 2, 29);
    const mar01 = DateTime.utc(0, 3, 1);

    expect(feb28.weekday).toBe(1);
    expect(feb29.weekday).toBe(2);
    expect(mar01.weekday).toBe(3);
    expect(feb29.toISOWeekDate()).toBe("0000-W09-2");

    // fromObject weekday validation also succeeds for 0000-02-29 Tuesday
    const validated = DateTime.fromObject(
      { year: 0, month: 2, day: 29, weekday: 2 },
      { zone: "UTC" }
    );
    expect(validated.isValid).toBe(true);
    expect(validated.toISODate()).toBe("0000-02-29");

    // Years 0004-02-29 and 0096-02-29 (other 0..99 leap years) and modern dates stay exact
    expect(DateTime.utc(4, 2, 29).weekday).toBe(7);
    expect(DateTime.utc(96, 2, 29).weekday).toBe(3);
    expect(DateTime.utc(1970, 1, 1).weekday).toBe(4);
    expect(DateTime.utc(2024, 2, 29).weekday).toBe(4);
  });
});
