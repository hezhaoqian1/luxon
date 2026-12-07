/* global test expect describe */

import { Duration } from "../../src/luxon";

describe("Duration#shiftTo exactness on longterm (accurateMatrix) conversions", () => {
  test("preserves exact integer millisecond remainders on longterm unit shifts and toFormat", () => {
    const oneYearMinMs = Duration.fromObject(
      { years: 1 },
      { conversionAccuracy: "longterm" }
    ).shiftTo("minutes", "milliseconds");
    expect(oneYearMinMs.toObject()).toEqual({ minutes: 525949, milliseconds: 12000 });
    expect(
      Duration.fromObject({ years: 1 }, { conversionAccuracy: "longterm" }).toFormat("m S")
    ).toBe("525949 12000");
    expect(
      Duration.fromObject({ years: 1 }, { conversionAccuracy: "longterm" }).toFormat("h S")
    ).toBe("8765 2952000");

    expect(
      Duration.fromObject({ days: 214 }, { conversionAccuracy: "longterm" }).toFormat("M S")
    ).toBe("7 81378000");
    expect(
      Duration.fromObject({ days: 731 }, { conversionAccuracy: "longterm" }).toFormat("y S")
    ).toBe("2 44496000");

    expect(
      Duration.fromObject({ weeks: 18 }, { conversionAccuracy: "longterm" })
        .shiftTo("months", "milliseconds")
        .toObject()
    ).toEqual({ months: 4, milliseconds: 367416000 });

    const exactYearsMonths = Duration.fromObject(
      { minutes: 876582 },
      { conversionAccuracy: "longterm" }
    ).shiftTo("years", "months", "milliseconds");
    expect(exactYearsMonths.toObject()).toEqual({ years: 1, months: 8, milliseconds: 0 });
    expect(Object.is(exactYearsMonths.milliseconds, 0)).toBe(true);

    // Exact dyadic fractional year (1.5y = 47,335,428,000 ms = 788,923 min + 48,000 ms)
    expect(
      Duration.fromObject({ years: 1.5 }, { conversionAccuracy: "longterm" })
        .shiftTo("minutes", "milliseconds")
        .toObject()
    ).toEqual({ minutes: 788923, milliseconds: 48000 });
  });

  test("does not lose whole months or seconds on exact longterm rational multiples", () => {
    expect(
      Duration.fromObject({ hours: 292194 }, { conversionAccuracy: "longterm" })
        .shiftTo("quarters", "months", "days")
        .toObject()
    ).toEqual({ quarters: 133, months: 1, days: 0 });

    expect(
      Duration.fromObject({ days: 48699 }, { conversionAccuracy: "longterm" })
        .shiftTo("years", "months", "days")
        .toObject()
    ).toEqual({ years: 133, months: 4, days: 0 });

    expect(
      Duration.fromObject({ years: 224 }, { conversionAccuracy: "longterm" })
        .shiftTo("minutes", "seconds", "milliseconds")
        .toObject()
    ).toEqual({ minutes: 117812620, seconds: 48, milliseconds: 0 });
  });

  test("preserves genuine sub-millisecond and small remainders across canceling longterm multiples", () => {
    const cases = [
      [{ years: 15, minutes: -7889238, milliseconds: 0.0001 }, ["minutes", "milliseconds"], 0.0001],
      [
        { quarters: 30, minutes: -3944619, milliseconds: 0.0001 },
        ["minutes", "milliseconds"],
        0.0001,
      ],
      [{ months: 1600, weeks: -6957, milliseconds: 0.001 }, ["weeks", "milliseconds"], 0.001],
      [
        { years: -15, minutes: 7889238, milliseconds: -0.0001 },
        ["minutes", "milliseconds"],
        -0.0001,
      ],
      // Exceeds MAX_SAFE_INTEGER in milliseconds (fallback path uses exactAccurateProduct)
      [
        { years: 1500000, minutes: -788923800000, milliseconds: 0.0001 },
        ["minutes", "milliseconds"],
        0.0001,
      ],
    ];

    for (const [input, units, expectedMs] of cases) {
      const shifted = Duration.fromObject(input, { conversionAccuracy: "longterm" }).shiftTo(
        ...units
      );
      expect(shifted.get(units[0])).toBe(0);
      expect(Object.is(shifted.get(units[0]), 0)).toBe(true);
      expect(shifted.get("milliseconds")).toBe(expectedMs);
    }

    const hugeCancel = Duration.fromObject(
      { years: 50000, seconds: -1577847600000, milliseconds: 1 },
      { conversionAccuracy: "longterm" }
    ).shiftTo("minutes");
    expect(hugeCancel.minutes).toBe(1 / 60000);
  });

  test("handles negative, opposite-sign sub-ms borrowing, zero, and carry-on-rounding cleanly", () => {
    // Negative exact shift
    const negYear = Duration.fromObject({ years: -1 }, { conversionAccuracy: "longterm" }).shiftTo(
      "minutes",
      "milliseconds"
    );
    expect(negYear.toObject()).toEqual({ minutes: -525949, milliseconds: -12000 });

    // Opposite-sign integer ms + fractional ms borrowing
    expect(
      Duration.fromObject({ minutes: 1, milliseconds: -0.25 }, { conversionAccuracy: "longterm" })
        .shiftTo("minutes", "milliseconds")
        .toObject()
    ).toEqual({ minutes: 0, milliseconds: 59999.75 });
    expect(
      Duration.fromObject({ minutes: -1, milliseconds: 0.25 }, { conversionAccuracy: "longterm" })
        .shiftTo("minutes", "milliseconds")
        .toObject()
    ).toEqual({ minutes: 0, milliseconds: -59999.75 });

    // Multi-unit carry when opposite-sign sub-ms rounds remainder back up to exact higher unit
    expect(
      Duration.fromObject({ months: 1, milliseconds: -1e-12 }, { conversionAccuracy: "longterm" })
        .shiftTo("months", "days", "milliseconds")
        .toObject()
    ).toEqual({ months: 1, days: 0, milliseconds: 0 });
    expect(
      Duration.fromObject({ months: -1, milliseconds: 1e-12 }, { conversionAccuracy: "longterm" })
        .shiftTo("months", "days", "milliseconds")
        .toObject()
    ).toEqual({ months: -1, days: 0, milliseconds: 0 });

    // Exact cancellation normalizes every zero unit to +0
    const canceled = Duration.fromObject(
      { years: 15, minutes: -7889238 },
      { conversionAccuracy: "longterm" }
    ).shiftTo("years", "minutes", "milliseconds");
    expect(canceled.toObject()).toEqual({ years: 0, minutes: 0, milliseconds: 0 });
    expect(Object.is(canceled.years, 0)).toBe(true);
    expect(Object.is(canceled.minutes, 0)).toBe(true);
    expect(Object.is(canceled.milliseconds, 0)).toBe(true);

    // Non-dyadic decimal cancellation still collapses to +0 via fallback path
    const decZero = Duration.fromObject(
      { hours: 1, seconds: -3600.1, milliseconds: 100 },
      { conversionAccuracy: "longterm" }
    ).shiftTo("hours", "milliseconds");
    expect(decZero.toObject()).toEqual({ hours: 0, milliseconds: 0 });
    expect(Object.is(decZero.milliseconds, 0)).toBe(true);
  });
});
