/* global test expect describe */

import { Duration } from "../../src/luxon";

describe("Duration longterm (accurateMatrix) exact rational constants", () => {
  test("produces exact integer milliseconds and matches as('milliseconds') for years, quarters, and months", () => {
    const oneYear = Duration.fromObject({ years: 1 }, { conversionAccuracy: "longterm" });
    const oneQuarter = Duration.fromObject({ quarters: 1 }, { conversionAccuracy: "longterm" });
    const oneMonth = Duration.fromObject({ months: 1 }, { conversionAccuracy: "longterm" });
    const fourHundredYears = Duration.fromObject(
      { years: 400 },
      { conversionAccuracy: "longterm" }
    );

    expect(oneYear.toMillis()).toBe(31556952000);
    expect(oneYear.valueOf()).toBe(31556952000);
    expect(oneYear.as("milliseconds")).toBe(31556952000);
    expect(oneYear.as("seconds")).toBe(31556952);

    expect(oneQuarter.toMillis()).toBe(7889238000);
    expect(oneQuarter.valueOf()).toBe(7889238000);
    expect(oneQuarter.as("milliseconds")).toBe(7889238000);
    expect(oneQuarter.as("seconds")).toBe(7889238);

    expect(oneMonth.toMillis()).toBe(2629746000);
    expect(oneMonth.as("milliseconds")).toBe(2629746000);
    expect(oneMonth.as("seconds")).toBe(2629746);

    expect(fourHundredYears.toMillis()).toBe(146097 * 86400000);
    expect(fourHundredYears.as("milliseconds")).toBe(146097 * 86400000);
  });

  test("compares equivalent longterm durations as equal and yields exact 0 millis and valid toISOTime", () => {
    const oneYear = Duration.fromObject({ years: 1 }, { conversionAccuracy: "longterm" });
    const twelveMonths = Duration.fromObject({ months: 12 }, { conversionAccuracy: "longterm" });
    const fourQuarters = Duration.fromObject({ quarters: 4 }, { conversionAccuracy: "longterm" });
    const oneQuarter = Duration.fromObject({ quarters: 1 }, { conversionAccuracy: "longterm" });
    const threeMonths = Duration.fromObject({ months: 3 }, { conversionAccuracy: "longterm" });

    expect(oneYear < twelveMonths).toBe(false);
    expect(oneYear > twelveMonths).toBe(false);
    expect(+oneYear).toBe(+twelveMonths);
    expect(+oneYear).toBe(+fourQuarters);

    expect(oneQuarter < threeMonths).toBe(false);
    expect(oneQuarter > threeMonths).toBe(false);
    expect(+oneQuarter).toBe(+threeMonths);

    for (const input of [
      { years: 1, months: -12 },
      { years: 1, quarters: -4 },
      { quarters: 1, months: -3 },
      { years: 400, days: -146097 },
      { quarters: 1600, days: -146097 },
      { months: 4800, days: -146097 },
    ]) {
      const zero = Duration.fromObject(input, { conversionAccuracy: "longterm" });
      expect(Object.is(zero.toMillis(), 0)).toBe(true);
      expect(zero.toISOTime()).toBe("00:00:00.000");
    }
  });

  test("preserves exact integer millisecond and second residuals in shiftTo and toFormat", () => {
    const yPlus1ms = Duration.fromObject(
      { years: 1, milliseconds: -31556951999 },
      { conversionAccuracy: "longterm" }
    );
    expect(yPlus1ms.toMillis()).toBe(1);
    expect(yPlus1ms.shiftTo("milliseconds").toObject()).toEqual({ milliseconds: 1 });
    expect(yPlus1ms.shiftTo("years", "milliseconds").toObject()).toEqual({
      years: 0,
      milliseconds: 1,
    });
    expect(yPlus1ms.toFormat("S")).toBe("1");

    const qPlus1ms = Duration.fromObject(
      { quarters: 1, milliseconds: -7889237999 },
      { conversionAccuracy: "longterm" }
    );
    expect(qPlus1ms.toMillis()).toBe(1);
    expect(qPlus1ms.shiftTo("milliseconds").toObject()).toEqual({ milliseconds: 1 });
    expect(qPlus1ms.toFormat("S")).toBe("1");

    const y1000Plus1s = Duration.fromObject(
      { years: 1000, seconds: -31556951999 },
      { conversionAccuracy: "longterm" }
    );
    expect(y1000Plus1s.shiftTo("seconds").toObject()).toEqual({ seconds: 1 });
    expect(y1000Plus1s.toFormat("s")).toBe("1");

    const q4000Plus1s = Duration.fromObject(
      { quarters: 4000, seconds: -31556951999 },
      { conversionAccuracy: "longterm" }
    );
    expect(q4000Plus1s.shiftTo("seconds").toObject()).toEqual({ seconds: 1 });
    expect(q4000Plus1s.toFormat("s")).toBe("1");

    const c400Plus1ms = Duration.fromObject(
      { years: 400, days: -146097, milliseconds: 1 },
      { conversionAccuracy: "longterm" }
    );
    expect(c400Plus1ms.toMillis()).toBe(1);
    expect(c400Plus1ms.shiftTo("milliseconds").toObject()).toEqual({ milliseconds: 1 });

    // Negation antisymmetry within safe-integer millisecond range (100000y = 3.1556952e15 < 2^53)
    const large = Duration.fromObject(
      { years: 100000, milliseconds: -1 },
      { conversionAccuracy: "longterm" }
    );
    expect(large.toMillis()).toBe(3155695199999999);
    expect(large.shiftTo("milliseconds").milliseconds).toBe(3155695199999999);
    expect(large.negate().shiftTo("milliseconds").negate().milliseconds).toBe(3155695199999999);
  });

  test("avoids double rounding in longterm months-to-weeks conversion", () => {
    const oneMonth = Duration.fromObject({ months: 1 }, { conversionAccuracy: "longterm" });
    expect(oneMonth.as("weeks")).toBe(4.348125);
  });
});
