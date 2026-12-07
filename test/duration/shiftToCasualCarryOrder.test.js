/* global test expect describe */
import { Duration, Settings } from "../../src/luxon";
import { casualMatrix } from "../../src/duration";

function compareTuples(a, b, units) {
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const va = a[u] || 0;
    const vb = b[u] || 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

function assertNoNegZero(obj) {
  for (const val of Object.values(obj)) {
    expect(Object.is(val, -0)).toBe(false);
  }
}

describe("Duration#shiftTo bottom-up Pass 4a carry ordering in casual and non-transitive matrices", () => {
  test("avoids dropping days across non-transitive casual carry thresholds", () => {
    // 1) years/months/days/hours: +24h must advance days: 4 -> 5, not drop to 0
    expect(
      Duration.fromObject({ months: 11, days: 29, hours: 120 })
        .shiftTo("years", "months", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, months: 0, days: 4, hours: 0 });
    expect(
      Duration.fromObject({ months: 11, days: 29, hours: 144 })
        .shiftTo("years", "months", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, months: 0, days: 5, hours: 0 });

    // 2) Exact low-order equivalence (29d + 144h === 35d; 59d + 144h === 65d)
    expect(
      Duration.fromObject({ months: 11, days: 35 }).shiftTo("years", "months", "days").toObject()
    ).toEqual({ years: 1, months: 0, days: 5 });
    expect(
      Duration.fromObject({ months: 11, days: 29, hours: 144 })
        .shiftTo("years", "months", "days")
        .toObject()
    ).toEqual({ years: 1, months: 0, days: 5 });
    expect(
      Duration.fromObject({ months: 10, days: 65 }).shiftTo("years", "months", "days").toObject()
    ).toEqual({ years: 1, months: 0, days: 5 });
    expect(
      Duration.fromObject({ months: 10, days: 59, hours: 144 })
        .shiftTo("years", "months", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, months: 0, days: 5, hours: 0 });

    // 3) rescale() weeks/days/hours
    expect(Duration.fromObject({ weeks: 3, days: 6, hours: 48 }).rescale().toObject()).toEqual({
      months: 1,
      days: 1,
    });
    expect(Duration.fromObject({ weeks: 3, days: 6, hours: 72 }).rescale().toObject()).toEqual({
      months: 1,
      days: 2,
    });

    // 4) years/months/weeks/days
    expect(
      Duration.fromObject({ months: 11, weeks: 3, days: 11 })
        .shiftTo("years", "months", "weeks", "days")
        .toObject()
    ).toEqual({ years: 1, months: 0, weeks: 0, days: 4 });
    expect(
      Duration.fromObject({ months: 11, weeks: 3, days: 12 })
        .shiftTo("years", "months", "weeks", "days")
        .toObject()
    ).toEqual({ years: 1, months: 0, weeks: 0, days: 5 });

    // 5) years/weeks/days/hours
    expect(
      Duration.fromObject({ weeks: 51, days: 6, hours: 24 })
        .shiftTo("years", "weeks", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, weeks: 0, days: 0, hours: 0 });
    expect(
      Duration.fromObject({ weeks: 51, days: 6, hours: 48 })
        .shiftTo("years", "weeks", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, weeks: 0, days: 1, hours: 0 });

    // 6) years/quarters/months/days/hours and years/quarters/months/weeks/days
    expect(
      Duration.fromObject({ quarters: 3, months: 2, days: 29, hours: 24 })
        .shiftTo("years", "quarters", "months", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, quarters: 0, months: 0, days: 0, hours: 0 });
    expect(
      Duration.fromObject({ quarters: 3, months: 2, days: 29, hours: 48 })
        .shiftTo("years", "quarters", "months", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, quarters: 0, months: 0, days: 1, hours: 0 });
    expect(
      Duration.fromObject({ quarters: 3, months: 2, days: 29, hours: 72 })
        .shiftTo("years", "quarters", "months", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, quarters: 0, months: 0, days: 2, hours: 0 });
    expect(
      Duration.fromObject({ quarters: 3, months: 2, days: 29, hours: 96 })
        .shiftTo("years", "quarters", "months", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, quarters: 0, months: 0, days: 3, hours: 0 });
    expect(
      Duration.fromObject({ quarters: 3, months: 2, weeks: 3, days: 10 })
        .shiftTo("years", "quarters", "months", "weeks", "days")
        .toObject()
    ).toEqual({ years: 1, quarters: 0, months: 0, weeks: 0, days: 3 });
    expect(
      Duration.fromObject({ quarters: 3, months: 2, weeks: 3, days: 12 })
        .shiftTo("years", "quarters", "months", "weeks", "days")
        .toObject()
    ).toEqual({ years: 1, quarters: 0, months: 0, weeks: 0, days: 5 });

    // 7) toFormat() reflects bottom-up carry ordering
    expect(
      Duration.fromObject({ months: 11, days: 29, hours: 120 }).toFormat("y'y' M'm' d'd'")
    ).toBe("1y 0m 4d");
    expect(
      Duration.fromObject({ months: 11, days: 29, hours: 144 }).toFormat("y'y' M'm' d'd'")
    ).toBe("1y 0m 5d");
    expect(Duration.fromObject({ months: 11, days: 35 }).toFormat("y'y' M'm' d'd'")).toBe(
      "1y 0m 5d"
    );

    // 8) Accumulated days reaching 30 across sub-week inputs requires bottom-up Pass 4a (days -> weeks -> months)
    expect(
      Duration.fromObject({
        days: 6,
        hours: 6 * 24,
        minutes: 6 * 1440,
        seconds: 6 * 86400,
        milliseconds: 5 * 86400000,
      })
        .rescale()
        .toObject()
    ).toEqual({ months: 1, days: 1 });
    expect(
      Duration.fromObject({
        days: 6,
        hours: 6 * 24,
        minutes: 6 * 1440,
        seconds: 6 * 86400,
        milliseconds: 6 * 86400000,
      })
        .rescale()
        .toObject()
    ).toEqual({ months: 1, days: 2 });

    // 9) Chained multi-step carry (minutes -> hours -> days -> months -> years)
    expect(
      Duration.fromObject({ months: 11, days: 29, hours: 143, minutes: 60 })
        .shiftTo("years", "months", "days", "hours", "minutes")
        .toObject()
    ).toEqual({ years: 1, months: 0, days: 5, hours: 0, minutes: 0 });
  });

  test("preserves exact negative mirrors across normalize(), shiftTo(), and rescale() with no -0", () => {
    const negNorm = Duration.fromObject({
      years: 0,
      months: -11,
      days: -29,
      hours: -144,
    })
      .normalize()
      .toObject();
    expect(negNorm).toEqual({ years: -1, months: 0, days: -5, hours: 0 });
    assertNoNegZero(negNorm);

    const negShift = Duration.fromObject({ months: -11, days: -29, hours: -144 })
      .shiftTo("years", "months", "days")
      .toObject();
    expect(negShift).toEqual({ years: -1, months: 0, days: -5 });
    assertNoNegZero(negShift);

    const negRescale = Duration.fromObject({ weeks: -3, days: -6, hours: -72 })
      .rescale()
      .toObject();
    expect(negRescale).toEqual({ months: -1, days: -2 });
    assertNoNegZero(negRescale);

    const negWeeks = Duration.fromObject({ months: -11, weeks: -3, days: -12 })
      .shiftTo("years", "months", "weeks", "days")
      .toObject();
    expect(negWeeks).toEqual({ years: -1, months: 0, weeks: 0, days: -5 });
    assertNoNegZero(negWeeks);

    const negYearWeeks = Duration.fromObject({ weeks: -51, days: -6, hours: -48 })
      .shiftTo("years", "weeks", "days", "hours")
      .toObject();
    expect(negYearWeeks).toEqual({ years: -1, weeks: 0, days: -1, hours: 0 });
    assertNoNegZero(negYearWeeks);

    const negQuarters = Duration.fromObject({
      quarters: -3,
      months: -2,
      days: -29,
      hours: -72,
    })
      .shiftTo("years", "quarters", "months", "days", "hours")
      .toObject();
    expect(negQuarters).toEqual({ years: -1, quarters: 0, months: 0, days: -2, hours: 0 });
    assertNoNegZero(negQuarters);

    // Mixed-sign sub-millisecond borrow right at the 144h threshold
    expect(
      Duration.fromObject({
        years: 0,
        months: 11,
        days: 29,
        hours: 144,
        milliseconds: -0.5,
      })
        .normalize()
        .toObject()
    ).toEqual({ years: 1, months: 0, days: 4, hours: 23, milliseconds: 3599999.5 });
  });

  test("stays strictly monotonic across critical carry thresholds in casual and longterm modes", () => {
    const checkSweep = (values, buildDur, units, direction = 1) => {
      let prev = null;
      for (const v of values) {
        const cur = buildDur(v)
          .shiftTo(...units)
          .toObject();
        assertNoNegZero(cur);
        if (prev !== null) {
          expect(compareTuples(prev, cur, units) * direction).toBe(-1);
        }
        prev = cur;
      }
    };

    const hoursTo240 = [];
    for (let h = 0; h <= 240; h += 12) hoursTo240.push(h);
    const hoursTo720 = [];
    for (let h = 0; h <= 720; h += 24) hoursTo720.push(h);
    const daysTo28 = [];
    for (let d = 0; d <= 28; d++) daysTo28.push(d);

    for (const sign of [1, -1]) {
      checkSweep(
        hoursTo720,
        (h) => Duration.fromObject({ months: sign * 11, days: sign * 29, hours: sign * h }),
        ["years", "months", "days", "hours"],
        sign
      );
      checkSweep(
        hoursTo240,
        (h) => Duration.fromObject({ weeks: sign * 3, days: sign * 6, hours: sign * h }),
        ["years", "months", "weeks", "days", "hours"],
        sign
      );
      checkSweep(
        daysTo28,
        (d) => Duration.fromObject({ months: sign * 11, weeks: sign * 3, days: sign * d }),
        ["years", "months", "weeks", "days"],
        sign
      );
      checkSweep(
        hoursTo240,
        (h) => Duration.fromObject({ weeks: sign * 51, days: sign * 6, hours: sign * h }),
        ["years", "weeks", "days", "hours"],
        sign
      );
      checkSweep(
        hoursTo240,
        (h) =>
          Duration.fromObject({
            quarters: sign * 3,
            months: sign * 2,
            days: sign * 29,
            hours: sign * h,
          }),
        ["years", "quarters", "months", "days", "hours"],
        sign
      );

      // longterm exact & fallback (> MAX_SAFE_INTEGER ms)
      checkSweep(
        hoursTo240,
        (h) =>
          Duration.fromObject(
            { months: sign * 11, days: sign * 29, hours: sign * h },
            { conversionAccuracy: "longterm" }
          ),
        ["years", "months", "days", "hours"],
        sign
      );
      checkSweep(
        hoursTo240,
        (h) =>
          Duration.fromObject(
            { years: sign * 1e6, months: sign * 11, days: sign * 29, hours: sign * h },
            { conversionAccuracy: "longterm" }
          ),
        ["years", "months", "days", "hours"],
        sign
      );
    }
  });

  test("preserves combined multi-unit carries in longterm and transitive custom matrices as well as #1620", () => {
    expect(
      Duration.fromObject(
        { years: 0, weeks: 52, days: 1, hours: 5.82 },
        { conversionAccuracy: "longterm" }
      )
        .normalize()
        .toObject()
    ).toEqual({ years: 1, weeks: 0, days: 0, hours: 0 });

    expect(
      Duration.fromObject(
        { quarters: 0, weeks: 13, days: 1, hours: 7.455 },
        { conversionAccuracy: "longterm" }
      )
        .normalize()
        .toObject()
    ).toEqual({ quarters: 1, weeks: 0, days: 1, hours: 0 });

    expect(
      Duration.fromObject(
        { years: 1e6, weeks: 52, days: 1, hours: 5.82 },
        { conversionAccuracy: "longterm" }
      )
        .normalize()
        .toObject()
    ).toEqual({ years: 1000001, weeks: 0, days: 0, hours: 0 });

    const rollover = Duration.fromObject(
      { months: -15, quarters: -15, seconds: 30, hours: -9, milliseconds: -24 },
      { conversionAccuracy: "longterm" }
    ).shiftTo("years", "weeks", "hours", "days");
    expect(rollover.years).toBe(-5);
    expect(rollover.weeks).toBe(0);
    expect(rollover.days).toBe(0);
    expect(rollover.hours).toBeCloseTo(-8.9916733333, 5);

    const transitiveJulian = {
      years: { weeks: 365.25 / 7, days: 365.25 },
      weeks: { days: 7 },
    };
    expect(
      Duration.fromObject({ years: 0, weeks: 52, days: 1.25 }, { matrix: transitiveJulian })
        .normalize()
        .toObject()
    ).toEqual({ years: 1, weeks: 0, days: 0 });

    // Upstream #1620 direct Pass 1 single-unit conversion remains intact
    expect(
      Duration.fromObject({ months: 12, days: 730 }).shiftTo("years", "months", "days").toObject()
    ).toEqual({ years: 3, months: 0, days: 0 });
  });

  test("handles sub-additive and super-additive non-transitive custom matrices and Settings.throwOnInvalid", () => {
    const subMatrix = {
      years: { months: 10, days: 105, hours: 1050 },
      months: { days: 10, hours: 100 },
      days: { hours: 10 },
    };
    expect(
      Duration.fromObject({ months: 9, days: 9, hours: 50 }, { matrix: subMatrix })
        .shiftTo("years", "months", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, months: 0, days: 4, hours: 0 });
    expect(
      Duration.fromObject({ months: 9, days: 9, hours: 60 }, { matrix: subMatrix })
        .shiftTo("years", "months", "days", "hours")
        .toObject()
    ).toEqual({ years: 1, months: 0, days: 5, hours: 0 });

    const businessMatrix = {
      ...casualMatrix,
      months: { weeks: 4, days: 22, hours: 22 * 7 },
      weeks: { days: 5, hours: 5 * 7 },
      days: { hours: 7 },
    };
    expect(
      Duration.fromObject({ months: 0, weeks: 3, days: 4, hours: 21 }, { matrix: businessMatrix })
        .normalize()
        .toObject()
    ).toEqual({ months: 1, weeks: 0, days: 2, hours: 0 });

    const superMatrix = {
      years: { months: 12, days: 365 },
      months: { days: 31 },
    };
    let prev = null;
    for (let d = 22; d <= 33; d++) {
      const cur = Duration.fromObject({ months: 11, days: d }, { matrix: superMatrix })
        .shiftTo("years", "months", "days")
        .toObject();
      if (prev !== null) {
        expect(compareTuples(prev, cur, ["years", "months", "days"])).toBe(-1);
      }
      prev = cur;
    }
    expect(
      Duration.fromObject({ months: 11, days: 30 }, { matrix: superMatrix })
        .shiftTo("years", "months", "days")
        .toObject()
    ).toEqual({ years: 0, months: 11, days: 30 });
    expect(
      Duration.fromObject({ months: 11, days: 31 }, { matrix: superMatrix })
        .shiftTo("years", "months", "days")
        .toObject()
    ).toEqual({ years: 1, months: 0, days: 0 });

    // Settings.throwOnInvalid sanity
    const prevThrow = Settings.throwOnInvalid;
    try {
      Settings.throwOnInvalid = true;
      expect(
        Duration.fromObject({ months: 11, days: 29, hours: 144 })
          .shiftTo("years", "months", "days", "hours")
          .toObject()
      ).toEqual({ years: 1, months: 0, days: 5, hours: 0 });
      expect(() => Duration.fromObject({ months: 11 }).shiftTo("invalidUnit")).toThrow();

      Settings.throwOnInvalid = false;
      const inv = Duration.invalid("bad").shiftTo("years", "months", "days");
      expect(inv.isValid).toBe(false);
      expect(inv.invalidReason).toBe("bad");
    } finally {
      Settings.throwOnInvalid = prevThrow;
    }
  });
});
