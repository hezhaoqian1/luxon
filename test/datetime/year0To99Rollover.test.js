/* global test expect describe */

import { DateTime } from "../../src/luxon";
import { objToLocalTS } from "../../src/impl/util";

const MAX_DATE = 8.64e15;

function isProlepticLeap(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function pad4(year) {
  if (year < 0) {
    return `-${String(-year).padStart(6, "0")}`;
  }
  return String(year).padStart(4, "0");
}

describe("objToLocalTS() rollovers for years 0..99", () => {
  test("DateTime.fromISO() preserves 24:00:00 day rollover in years 0..99", () => {
    expect(DateTime.fromISO("0050-05-15T24:00:00Z", { zone: "utc" }).toISO()).toBe(
      "0050-05-16T00:00:00.000Z"
    );
    expect(DateTime.fromISO("0099-12-31T24:00:00Z", { zone: "utc" }).toISO()).toBe(
      "0100-01-01T00:00:00.000Z"
    );
    expect(DateTime.fromISO("0000-02-28T24:00:00Z", { zone: "utc" }).toISO()).toBe(
      "0000-02-29T00:00:00.000Z"
    );
    expect(DateTime.fromISO("0000-02-29T24:00:00Z", { zone: "utc" }).toISO()).toBe(
      "0000-03-01T00:00:00.000Z"
    );
    expect(DateTime.fromISO("0000-12-31T24:00:00Z", { zone: "utc" }).toISO()).toBe(
      "0001-01-01T00:00:00.000Z"
    );
    expect(DateTime.fromISO("0001-02-28T24:00:00Z", { zone: "utc" }).toISO()).toBe(
      "0001-03-01T00:00:00.000Z"
    );
    expect(DateTime.fromISO("0050-05-15T24:00:00+02:00", { setZone: true }).toISO()).toBe(
      "0050-05-16T00:00:00.000+02:00"
    );
    expect(
      DateTime.fromObject({ year: 50, month: 5, day: 15, hour: 24 }, { zone: "utc" }).toISO()
    ).toBe("0050-05-16T00:00:00.000Z");
    expect(DateTime.utc(50, 5, 15, 24).toISO()).toBe("0050-05-16T00:00:00.000Z");
  });

  test("DateTime#set() preserves positive and negative time-unit rollovers in years 0..99", () => {
    expect(DateTime.utc(50, 5, 15).set({ hour: 24 }).toISO()).toBe("0050-05-16T00:00:00.000Z");
    expect(DateTime.utc(50, 5, 15).set({ hour: 48 }).toISO()).toBe("0050-05-17T00:00:00.000Z");
    expect(DateTime.utc(50, 5, 15).set({ hour: -1 }).toISO()).toBe("0050-05-14T23:00:00.000Z");
    expect(DateTime.utc(50, 5, 15).set({ hour: -25 }).toISO()).toBe("0050-05-13T23:00:00.000Z");

    expect(DateTime.utc(50, 5, 15, 23).set({ minute: 70 }).toISO()).toBe(
      "0050-05-16T00:10:00.000Z"
    );
    expect(DateTime.utc(50, 5, 15, 0, 0).set({ minute: -1 }).toISO()).toBe(
      "0050-05-14T23:59:00.000Z"
    );

    expect(DateTime.utc(50, 5, 15, 23, 59).set({ second: 60 }).toISO()).toBe(
      "0050-05-16T00:00:00.000Z"
    );
    expect(DateTime.utc(50, 5, 15, 0, 0, 0).set({ second: -1 }).toISO()).toBe(
      "0050-05-14T23:59:59.000Z"
    );

    expect(DateTime.utc(50, 5, 15, 23, 59, 59).set({ millisecond: 1000 }).toISO()).toBe(
      "0050-05-16T00:00:00.000Z"
    );
    expect(DateTime.utc(50, 5, 15, 0, 0, 0, 0).set({ millisecond: -1 }).toISO()).toBe(
      "0050-05-14T23:59:59.999Z"
    );

    expect(DateTime.utc(50, 5, 15).set({ day: 0 }).toISO()).toBe("0050-04-30T00:00:00.000Z");
  });

  test("handles year 0 (leap), year -1 boundary, and year 99 -> 100 (non-leap) rollovers exactly", () => {
    // Year 0 is a leap year (unlike 1900)
    expect(DateTime.utc(0, 3, 1).set({ hour: -1 }).toISO()).toBe("0000-02-29T23:00:00.000Z");
    expect(DateTime.utc(0, 2, 28).set({ hour: 24 }).toISO()).toBe("0000-02-29T00:00:00.000Z");
    expect(DateTime.utc(0, 2, 29).set({ hour: 24 }).toISO()).toBe("0000-03-01T00:00:00.000Z");

    // Rolling backward across year 0 -> -1
    expect(DateTime.utc(0, 1, 1).set({ hour: -1 }).toISO()).toBe("-000001-12-31T23:00:00.000Z");
    expect(DateTime.utc(0, 1, 1).set({ day: 0 }).toISO()).toBe("-000001-12-31T00:00:00.000Z");

    // Rolling forward from year 99 across non-leap year 100 (unlike leap year 2000)
    expect(DateTime.utc(99, 12, 31, 23, 59, 59).set({ millisecond: 1000 }).toISO()).toBe(
      "0100-01-01T00:00:00.000Z"
    );
    expect(
      DateTime.utc(99, 12, 31)
        .set({ day: 31 + 60 })
        .toISO()
    ).toBe("0100-03-01T00:00:00.000Z");
    expect(DateTime.utc(99, 12, 31).plus({ days: 61 }).toISO()).toBe("0100-03-02T00:00:00.000Z");
    expect(
      DateTime.utc(99, 12, 31)
        .set({ hour: 24 * 60 })
        .toISO()
    ).toBe("0100-03-01T00:00:00.000Z");

    // Fractional years truncating to 0..99 behave consistently with Math.trunc
    expect(DateTime.utc(2020, 5, 15).set({ year: -0.5, hour: 24 }).toISO()).toBe(
      "0000-05-16T00:00:00.000Z"
    );
    expect(DateTime.utc(2020, 5, 15).set({ year: 99.5, hour: 24 }).toISO()).toBe(
      "0099-05-16T00:00:00.000Z"
    );
  });

  test("exhaustive leap/non-leap and year-boundary rollover parity across every year -1..101", () => {
    for (let y = -1; y <= 101; y++) {
      const leap = isProlepticLeap(y);

      // Feb 28 + 24h -> Feb 29 (leap) or Mar 01 (non-leap)
      const feb28 = DateTime.utc(y, 2, 28);
      const feb28Plus24h = DateTime.fromISO(`${pad4(y)}-02-28T24:00:00Z`, { zone: "utc" });
      expect(feb28Plus24h.isValid).toBe(true);
      expect(feb28Plus24h.toMillis()).toBe(feb28.toMillis() + 86400000);
      expect(feb28Plus24h.year).toBe(y);
      expect(feb28Plus24h.month).toBe(leap ? 2 : 3);
      expect(feb28Plus24h.day).toBe(leap ? 29 : 1);

      // Mar 01 with hour: -1 -> Feb 29 23:00 (leap) or Feb 28 23:00 (non-leap)
      const mar1 = DateTime.utc(y, 3, 1);
      const mar1Minus1h = mar1.set({ hour: -1 });
      expect(mar1Minus1h.toMillis()).toBe(mar1.toMillis() - 3600000);
      expect(mar1Minus1h.year).toBe(y);
      expect(mar1Minus1h.month).toBe(2);
      expect(mar1Minus1h.day).toBe(leap ? 29 : 28);
      expect(mar1Minus1h.hour).toBe(23);

      // Dec 31T24:00:00Z -> (y + 1)-01-01T00:00:00Z
      const dec31 = DateTime.utc(y, 12, 31);
      const nextNewYear = DateTime.fromISO(`${pad4(y)}-12-31T24:00:00Z`, { zone: "utc" });
      expect(nextNewYear.toMillis()).toBe(dec31.toMillis() + 86400000);
      expect(nextNewYear.year).toBe(y + 1);
      expect(nextNewYear.month).toBe(1);
      expect(nextNewYear.day).toBe(1);

      // Jan 01 with hour: -1 -> (y - 1)-12-31T23:00:00Z
      const jan1 = DateTime.utc(y, 1, 1);
      const prevYearEnd = jan1.set({ hour: -1 });
      expect(prevYearEnd.toMillis()).toBe(jan1.toMillis() - 3600000);
      expect(prevYearEnd.year).toBe(y - 1);
      expect(prevYearEnd.month).toBe(12);
      expect(prevYearEnd.day).toBe(31);
      expect(prevYearEnd.hour).toBe(23);
    }
  });

  test("preserves valid positive rollovers in [MAX_DATE - 400y, MAX_DATE] and rejects beyond +MAX_DATE", () => {
    const byDay = DateTime.utc(0, 1, 1).set({ day: 100697357 });
    expect(byDay.isValid).toBe(true);
    expect(byDay.toMillis()).toBe(8638084339200000);
    expect(byDay.toISO()).toBe("+275699-12-30T00:00:00.000Z");

    const byMonth = DateTime.utc(0, 1, 1).set({ month: 12 * 275700 + 1 });
    expect(byMonth.isValid).toBe(true);
    expect(byMonth.toMillis()).toBe(8638084512000000);
    expect(byMonth.toISO()).toBe("+275700-01-01T00:00:00.000Z");

    const fromYear99 = DateTime.utc(99, 1, 1).set({ month: 12 * (275700 - 99) + 1 });
    expect(fromYear99.isValid).toBe(true);
    expect(fromYear99.toISO()).toBe("+275700-01-01T00:00:00.000Z");

    const fromNegHalf = DateTime.utc(2020, 1, 1).set({ year: -0.5, day: 100697357 });
    expect(fromNegHalf.isValid).toBe(true);
    expect(fromNegHalf.toMillis()).toBe(8638084339200000);

    // Exact +MAX_DATE (+275760-09-13T00:00:00.000Z) succeeds; +MAX_DATE + 1ms clips to NaN
    expect(
      objToLocalTS({
        year: 0,
        month: 1,
        day: 100719529,
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 0,
      })
    ).toBe(MAX_DATE);
    expect(DateTime.utc(0, 1, 1).set({ day: 100719529 }).toISO()).toBe(
      "+275760-09-13T00:00:00.000Z"
    );
    expect(
      objToLocalTS({
        year: 0,
        month: 1,
        day: 100719529,
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 1,
      })
    ).toBeNaN();
    expect(DateTime.utc(0, 1, 1).set({ day: 100719529, millisecond: 1 }).isValid).toBe(false);
  });

  test("enforces TimeClip on negative boundary [-MAX_DATE - 400y, -MAX_DATE) while preserving [-MAX_DATE, -MAX_DATE + 400y]", () => {
    // [-MAX_DATE - 400y, -MAX_DATE) must return NaN instead of leaking < -8.64e15
    expect(
      objToLocalTS({
        year: 0,
        month: 1,
        day: -99290000,
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 0,
      })
    ).toBeNaN();
    expect(
      objToLocalTS({
        year: -0.5,
        month: 1,
        day: -99290000,
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 0,
      })
    ).toBeNaN();
    expect(
      objToLocalTS({
        year: 0,
        month: 1,
        day: -99280471,
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: -1,
      })
    ).toBeNaN();

    // Negative offset must not pull an out-of-range localTS back inside [-MAX_DATE, MAX_DATE]
    const negOffsetUnderflow = DateTime.fromObject(
      { year: 0, month: 1, day: 1 },
      { zone: "UTC-5" }
    ).set({ day: -99280471, hour: -1 });
    expect(negOffsetUnderflow.isValid).toBe(false);
    expect(negOffsetUnderflow.invalidReason).toBe("invalid input");
    expect(negOffsetUnderflow.toMillis()).toBeNaN();

    // Exact -MAX_DATE (-271821-04-20T00:00:00.000Z) and [-MAX_DATE, -MAX_DATE + 400y] succeed
    expect(
      objToLocalTS({
        year: 0,
        month: 1,
        day: -99280471,
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 0,
      })
    ).toBe(-MAX_DATE);
    expect(DateTime.utc(0, 1, 1).set({ day: -99280471 }).toISO()).toBe(
      "-271821-04-20T00:00:00.000Z"
    );

    const nearMin = DateTime.utc(0, 1, 1).set({ day: -99250000 });
    expect(nearMin.isValid).toBe(true);
    expect(nearMin.toMillis()).toBe(-8637367305600000);
    expect(nearMin.toISO()).toBe("-271738-09-23T00:00:00.000Z");
  });

  test("normalizes -0, year -0.5, and non-finite inputs consistently with Date.UTC", () => {
    const epochZero = objToLocalTS({
      year: 0,
      month: 1,
      day: 719529,
      hour: 0,
      minute: 0,
      second: 0,
      millisecond: 0,
    });
    expect(Object.is(epochZero, 0)).toBe(true);

    expect(
      objToLocalTS({
        year: -0.5,
        month: 5,
        day: 15,
        hour: 24,
        minute: 0,
        second: 0,
        millisecond: 0,
      })
    ).toBe(DateTime.utc(0, 5, 16).toMillis());

    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(
        objToLocalTS({
          year: bad,
          month: 1,
          day: 1,
          hour: 0,
          minute: 0,
          second: 0,
          millisecond: 0,
        })
      ).toBeNaN();
      expect(
        objToLocalTS({
          year: 50,
          month: 1,
          day: bad,
          hour: 0,
          minute: 0,
          second: 0,
          millisecond: 0,
        })
      ).toBeNaN();
      expect(
        objToLocalTS({
          year: 50,
          month: 1,
          day: 1,
          hour: 0,
          minute: 0,
          second: 0,
          millisecond: bad,
        })
      ).toBeNaN();
    }
  });

  test("preserves rollovers in America/New_York LMT for years 0..99", () => {
    const zone = "America/New_York";

    const may15 = DateTime.fromObject({ year: 50, month: 5, day: 15 }, { zone });
    const may16 = DateTime.fromObject({ year: 50, month: 5, day: 16 }, { zone });
    const may15Midnight24 = DateTime.fromISO("0050-05-15T24:00:00", { zone });
    expect(may15Midnight24.isValid).toBe(true);
    expect(may15Midnight24.toMillis()).toBe(may16.toMillis());
    expect(may15Midnight24.toMillis()).toBe(may15.toMillis() + 86400000);
    expect({
      year: may15Midnight24.year,
      month: may15Midnight24.month,
      day: may15Midnight24.day,
      hour: may15Midnight24.hour,
      minute: may15Midnight24.minute,
      second: may15Midnight24.second,
    }).toEqual({ year: 50, month: 5, day: 16, hour: 0, minute: 0, second: 0 });

    const mar1 = DateTime.fromObject({ year: 0, month: 3, day: 1 }, { zone });
    const feb29Late = mar1.set({ hour: -1 });
    expect(feb29Late.isValid).toBe(true);
    expect(feb29Late.toMillis()).toBe(mar1.toMillis() - 3600000);
    expect({
      year: feb29Late.year,
      month: feb29Late.month,
      day: feb29Late.day,
      hour: feb29Late.hour,
    }).toEqual({ year: 0, month: 2, day: 29, hour: 23 });

    const dec31 = DateTime.fromObject({ year: 99, month: 12, day: 31 }, { zone });
    const year100 = DateTime.fromObject({ year: 99, month: 12, day: 31, hour: 24 }, { zone });
    expect(year100.isValid).toBe(true);
    expect(year100.toMillis()).toBe(dec31.toMillis() + 86400000);
    expect({
      year: year100.year,
      month: year100.month,
      day: year100.day,
      hour: year100.hour,
    }).toEqual({ year: 100, month: 1, day: 1, hour: 0 });
  });
});
