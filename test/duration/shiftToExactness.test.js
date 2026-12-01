/* global test expect describe */

import { Duration } from "../../src/luxon";

describe("Duration#shiftTo exactness via Dekker TwoProduct and accurateMatrix rational certificates", () => {
  test("preserves small non-zero remainders on exact longterm (accurateMatrix) rational multiples", () => {
    const cases = [
      [{ years: 400, days: -146097, milliseconds: 0.005 }, ["days", "milliseconds"], 0.005],
      [{ years: 400, weeks: -20871, milliseconds: 0.005 }, ["weeks", "milliseconds"], 0.005],
      [{ years: 50, hours: -438291, milliseconds: 0.001 }, ["hours", "milliseconds"], 0.001],
      [
        { years: 2.5, minutes: -1314873, milliseconds: 0.00005 },
        ["minutes", "milliseconds"],
        0.00005,
      ],
      [{ quarters: 1600, days: -146097, milliseconds: 0.005 }, ["days", "milliseconds"], 0.005],
      [{ quarters: 1600, weeks: -20871, milliseconds: 0.005 }, ["weeks", "milliseconds"], 0.005],
      [{ quarters: 200, hours: -438291, milliseconds: 0.001 }, ["hours", "milliseconds"], 0.001],
      [
        { quarters: 10, minutes: -1314873, milliseconds: 0.00005 },
        ["minutes", "milliseconds"],
        0.00005,
      ],
      [{ months: 1600, days: -48699, milliseconds: 0.002 }, ["days", "milliseconds"], 0.002],
      [{ months: 30400, weeks: -132183, milliseconds: 0.02 }, ["weeks", "milliseconds"], 0.02],
      [{ months: 200, hours: -146097, milliseconds: 0.0005 }, ["hours", "milliseconds"], 0.0005],
      [
        { months: 10, minutes: -438291, milliseconds: 0.00002 },
        ["minutes", "milliseconds"],
        0.00002,
      ],
    ];

    for (const [input, units, expectedMs] of cases) {
      const shifted = Duration.fromObject(input, { conversionAccuracy: "longterm" }).shiftTo(
        ...units
      );
      expect(shifted.get(units[0])).toBe(0);
      expect(shifted.get("milliseconds")).toBeCloseTo(expectedMs, 10);
      expect(shifted.get("milliseconds")).not.toBe(0);
    }
  });

  test("preserves exact dyadic products via Dekker TwoProduct for custom dyadic factors and large inputs (> 2^32)", () => {
    const julian = Duration.fromObject(
      { years: 4000, days: -1461000, milliseconds: 0.05 },
      { matrix: { years: { days: 365.25 }, days: { milliseconds: 86400000 } } }
    ).shiftTo("days", "milliseconds");
    expect(julian.toObject()).toEqual({ days: 0, milliseconds: 0.05 });

    const largeHalfDay = Duration.fromObject({
      days: 5000000000.5,
      hours: -120000000012,
      milliseconds: 100,
    }).shiftTo("hours", "milliseconds");
    expect(largeHalfDay.toObject()).toEqual({ hours: 0, milliseconds: 100 });
  });

  test("bounds non-dyadic input representation error by half-ULP without wiping genuine small remainders", () => {
    const rem = Duration.fromObject({
      days: 100000,
      seconds: -8640000000.1,
      milliseconds: 100.003,
    }).shiftTo("seconds", "milliseconds");
    expect(rem.seconds).toBe(0);
    expect(rem.milliseconds).toBeGreaterThan(0.002);
    expect(rem.milliseconds).toBeLessThan(0.0035);

    // True decimal cancellation still collapses cleanly to exact +0, including 4-decimal values
    // whose bottom 8 mantissa bits happen to be zero (e.g. 3600.0098, 86400.0011, 60.0018, 8640000000.0083)
    const zeroCases = [
      [{ hours: 1, seconds: -3600.1, milliseconds: 100 }, ["hours", "milliseconds"]],
      [{ hours: 1, seconds: -3600.0098, milliseconds: 9.8 }, ["hours", "milliseconds"]],
      [{ hours: 1, seconds: -3600.0098, milliseconds: 9.8 }, ["seconds", "milliseconds"]],
      [{ days: 1, seconds: -86400.0011, milliseconds: 1.1 }, ["days", "milliseconds"]],
      [{ minutes: 1, seconds: -60.0018, milliseconds: 1.8 }, ["minutes", "milliseconds"]],
      [{ days: 100000, seconds: -8640000000.0083, milliseconds: 8.3 }, ["seconds", "milliseconds"]],
    ];
    for (const [input, units] of zeroCases) {
      const zero = Duration.fromObject(input).shiftTo(...units);
      const expected = Object.fromEntries(units.map((u) => [u, 0]));
      expect(zero.toObject()).toEqual(expected);
      for (const u of units) {
        expect(Object.is(zero.get(u), 0)).toBe(true);
      }
    }
  });

  test("never falsely certifies an underflowed zero product in Dekker TwoProduct on sub-1 custom matrices", () => {
    // In Pass 2b, hours (-1) pushes -1e-200 into minutes, which then pushes
    // (-1e-200) * 1e-200 = -0 (IEEE-754 underflow) into seconds.
    // Without the `if (converted === 0) return false` guard in isExactScaledInteger,
    // Dekker TwoProduct underflows all partial products to 0 and falsely certifies
    // the inexact product, leaving lastUnitTouchedByConversion false.
    const underflowMatrix = {
      hours: { minutes: 1e-200 },
      minutes: { seconds: 1e-200 },
    };
    const shifted = Duration.fromObject(
      { hours: -1, seconds: 1e-201 },
      { matrix: underflowMatrix }
    ).shiftTo("hours", "minutes", "seconds");
    expect(shifted.toObject()).toEqual({ hours: 0, minutes: 0, seconds: 0 });
    expect(Object.is(shifted.seconds, 0)).toBe(true);
  });
});
