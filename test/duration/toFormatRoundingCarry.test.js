/* global test expect describe jest */
import { Duration, Settings } from "../../src/luxon";

describe("Duration#toFormat rounding carry", () => {
  test("carries rounded overflow from seconds into higher units", () => {
    expect(Duration.fromObject({ seconds: 59.9999 }).toFormat("mm:ss", { floor: false })).toBe(
      "01:00"
    );
    expect(
      Duration.fromObject({ minutes: 59, seconds: 59.9999 }).toFormat("hh:mm:ss", { floor: false })
    ).toBe("01:00:00");
    expect(
      Duration.fromObject({ hours: 23, minutes: 59, seconds: 59.9999 }).toFormat("d:hh:mm:ss", {
        floor: false,
      })
    ).toBe("1:00:00:00");
    expect(
      Duration.fromObject({ days: 6, hours: 23, minutes: 59, seconds: 59.9999 }).toFormat(
        "w:d:hh:mm:ss",
        { floor: false }
      )
    ).toBe("1:0:00:00:00");
    expect(Duration.fromObject({ seconds: 59.9999 }).toFormat("mm:ss", { round: false })).toBe(
      "01:00"
    );
  });

  test("respects maximumFractionDigits and minimumFractionDigits boundaries", () => {
    expect(
      Duration.fromObject({ seconds: 59.6 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
      })
    ).toBe("01:00");
    expect(
      Duration.fromObject({ seconds: 59.5 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
      })
    ).toBe("01:00");
    expect(
      Duration.fromObject({ seconds: 59.49 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
      })
    ).toBe("00:59");
    expect(Duration.fromObject({ seconds: 59.9995 }).toFormat("mm:ss", { floor: false })).toBe(
      "01:00"
    );
    expect(Duration.fromObject({ seconds: 59.9994 }).toFormat("mm:ss", { floor: false })).toBe(
      "00:59.999"
    );
    expect(
      Duration.fromObject({ seconds: 59.95 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 1,
      })
    ).toBe("01:00");
    expect(
      Duration.fromObject({ seconds: 59.94 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 1,
      })
    ).toBe("00:59.9");
    expect(
      Duration.fromObject({ seconds: 59.9999 }).toFormat("mm:ss", {
        floor: false,
        minimumFractionDigits: 4,
      })
    ).toBe("00.0000:59.9999");
    expect(
      Duration.fromObject({ seconds: 59.99999 }).toFormat("mm:ss", {
        floor: false,
        minimumFractionDigits: 4,
      })
    ).toBe("01.0000:00.0000");
  });

  test("carries milliseconds into seconds and higher units", () => {
    expect(
      Duration.fromObject({ milliseconds: 59999.9 }).toFormat("mm:ss.SSS", {
        floor: false,
        maximumFractionDigits: 0,
      })
    ).toBe("01:00.000");
    expect(
      Duration.fromObject({ milliseconds: 59999.9999 }).toFormat("mm:ss.SSS", { floor: false })
    ).toBe("01:00.000");
    expect(
      Duration.fromObject({ milliseconds: 59999.9994 }).toFormat("mm:ss.SSS", { floor: false })
    ).toBe("00:59.999.999");
  });

  test("carries across non-adjacent and reversed units", () => {
    expect(Duration.fromObject({ seconds: 3599.9999 }).toFormat("hh:ss", { floor: false })).toBe(
      "01:00"
    );
    expect(Duration.fromObject({ seconds: 86399.9999 }).toFormat("d:ss", { floor: false })).toBe(
      "1:00"
    );
    expect(Duration.fromObject({ seconds: 59.9999 }).toFormat("ss:mm", { floor: false })).toBe(
      "00:01"
    );
    expect(
      Duration.fromObject({ months: 11, days: 29.9999 }).toFormat("y:M:d", { floor: false })
    ).toBe("1:0:0");
    expect(
      Duration.fromObject({ weeks: 3, days: 6.9999 }).toFormat("M:w:d", { floor: false })
    ).toBe("1:0:0");
  });

  test("handles negative durations across signModes including halfExpand ties", () => {
    expect(
      Duration.fromObject({ seconds: -59.9999 }).toFormat("mm:ss", {
        floor: false,
        signMode: "negativeLargestOnly",
      })
    ).toBe("-01:00");
    expect(
      Duration.fromObject({ minutes: -59, seconds: -59.9999 }).toFormat("hh:mm:ss", {
        floor: false,
        signMode: "negativeLargestOnly",
      })
    ).toBe("-01:00:00");
    expect(
      Duration.fromObject({ seconds: -59.9999 }).toFormat("hh:mm:ss", {
        floor: false,
        signMode: "negativeLargestOnly",
      })
    ).toBe("-00:01:00");
    expect(Duration.fromObject({ seconds: -59.9999 }).toFormat("mm:ss", { floor: false })).toBe(
      "-01:00"
    );
    expect(Duration.fromObject({ seconds: -59.9995 }).toFormat("mm:ss", { floor: false })).toBe(
      "-01:00"
    );
    expect(Duration.fromObject({ seconds: -59.9994 }).toFormat("mm:ss", { floor: false })).toBe(
      "00:-59.999"
    );
    expect(
      Duration.fromObject({ seconds: -59.5 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
      })
    ).toBe("-01:00");
    expect(
      Duration.fromObject({ seconds: -0.0001 }).toFormat("mm:ss", {
        floor: false,
        signMode: "negativeLargestOnly",
      })
    ).toBe("-00:00");
    expect(
      Duration.fromObject({ seconds: 59.9999 }).toFormat("mm:ss", {
        floor: false,
        signMode: "all",
      })
    ).toBe("+01:+00");
  });

  test("uses the duration's conversion matrix (longterm and custom)", () => {
    expect(
      Duration.fromObject({ days: 30.4368 }, { conversionAccuracy: "longterm" }).toFormat("M:d", {
        floor: false,
      })
    ).toBe("1:0");
    expect(
      Duration.fromObject({ days: 30.4364 }, { conversionAccuracy: "longterm" }).toFormat("M:d", {
        floor: false,
      })
    ).toBe("0:30.436");
    expect(
      Duration.fromObject(
        { months: 11, days: 30.4368 },
        { conversionAccuracy: "longterm" }
      ).toFormat("y:M:d", { floor: false })
    ).toBe("1:0:0");
    expect(
      Duration.fromObject({ days: 30.4368 }, { conversionAccuracy: "longterm" }).toFormat("M:w:d", {
        floor: false,
      })
    ).toBe("1:0:0");
    expect(
      Duration.fromObject({ days: 365.24249 }, { conversionAccuracy: "longterm" }).toFormat("y:d", {
        floor: false,
        maximumFractionDigits: 4,
      })
    ).toBe("1:0");

    const decimalMatrix = {
      days: { hours: 10, minutes: 100, seconds: 6000, milliseconds: 6000000 },
      hours: { minutes: 10, seconds: 600, milliseconds: 600000 },
      minutes: { seconds: 60, milliseconds: 60000 },
      seconds: { milliseconds: 1000 },
    };
    expect(
      Duration.fromObject({ hours: 9, minutes: 9.9999 }, { matrix: decimalMatrix }).toFormat(
        "d:hh:mm",
        { floor: false }
      )
    ).toBe("1:00:00");
  });

  test("works with non-Latin locales and Intl rounding options", () => {
    expect(
      Duration.fromObject({ seconds: 59.9999 }, { locale: "bn" }).toFormat("mm:ss", {
        floor: false,
      })
    ).toBe("০১:০০");
    expect(
      Duration.fromObject({ seconds: 59.9999 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
        roundingMode: "trunc",
      })
    ).toBe("00:59");
    expect(
      Duration.fromObject({ seconds: 59.1 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
        roundingMode: "ceil",
      })
    ).toBe("01:00");
    expect(
      Duration.fromObject({ seconds: 59.9 }).toFormat("mm:ss", {
        floor: false,
        maximumSignificantDigits: 2,
      })
    ).toBe("01:00");
    expect(
      Duration.fromObject({ seconds: -59.1 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
        roundingMode: "floor",
      })
    ).toBe("-01:00");
    expect(
      Duration.fromObject({ seconds: -59.1 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
        roundingMode: "ceil",
        signMode: "negativeLargestOnly",
      })
    ).toBe("-01:00");
    expect(
      Duration.fromObject({ seconds: -59.1 }).toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
        roundingMode: "floor",
        signMode: "negativeLargestOnly",
      })
    ).toBe("-00:59");
  });

  test("avoids roundingINFCache collisions on coerced/non-finite options, validates invalid options, and clears on Settings.resetCaches()", () => {
    const dur = Duration.fromObject({ seconds: 59.9999 });
    expect(
      dur.toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: { valueOf: () => 4 },
      })
    ).toBe("00:59.9999");
    expect(
      dur.toFormat("m:s", {
        floor: false,
        maximumFractionDigits: { valueOf: () => 0 },
      })
    ).toBe("1:0");

    const durCeil = Duration.fromObject({ seconds: 59.1 });
    expect(
      durCeil.toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: 0,
        roundingMode: { toString: () => "trunc" },
      })
    ).toBe("00:59");
    expect(
      durCeil.toFormat("m:s", {
        floor: false,
        maximumFractionDigits: 0,
        roundingMode: { toString: () => "ceil" },
      })
    ).toBe("1:0");

    expect(
      dur.toFormat("mm:ss", {
        floor: false,
        maximumFractionDigits: null,
      })
    ).toBe("01:00");
    expect(() =>
      dur.toFormat("m:s", {
        floor: false,
        maximumFractionDigits: NaN,
      })
    ).toThrow(RangeError);
    expect(() =>
      dur.toFormat("mm:ss", {
        floor: false,
        roundingMode: "bogus",
      })
    ).toThrow(RangeError);
    expect(() =>
      dur.toFormat("mm:ss", {
        floor: false,
        roundingIncrement: 3,
      })
    ).toThrow(RangeError);

    // Cache remains bounded and accurate across >100 distinct rounding option combinations
    const modes = ["ceil", "floor", "expand", "trunc", "halfExpand", "halfEven", "halfCeil"];
    for (let mfd = 0; mfd <= 15; mfd++) {
      for (const roundingMode of modes) {
        dur.toFormat("mm:ss", { floor: false, maximumFractionDigits: mfd, roundingMode });
      }
    }
    expect(dur.toFormat("mm:ss", { floor: false })).toBe("01:00");

    // Settings.resetCaches() clears roundingINFCache
    const deDur = Duration.fromObject({ seconds: 59.9999 }, { locale: "de-DE" });
    const cacheOpts = { floor: false, maximumFractionDigits: 1 };
    expect(deDur.toFormat("mm:ss", cacheOpts)).toBe("01:00");

    const infSpy = jest.spyOn(Intl, "NumberFormat");
    try {
      const countRoundingCacheMisses = () =>
        infSpy.mock.calls.filter(([loc]) => loc === "en-US").length;

      expect(deDur.toFormat("mm:ss", cacheOpts)).toBe("01:00");
      expect(countRoundingCacheMisses()).toBe(0);

      Settings.resetCaches();
      expect(deDur.toFormat("mm:ss", cacheOpts)).toBe("01:00");
      expect(countRoundingCacheMisses()).toBe(1);

      expect(deDur.toFormat("mm:ss", cacheOpts)).toBe("01:00");
      expect(countRoundingCacheMisses()).toBe(1);
    } finally {
      infSpy.mockRestore();
      Settings.resetCaches();
    }
  });

  test("carries default floor: true overflows from negative Math.floor and Intl rounding options", () => {
    // Under PolyNumberFormatter's Math.floor, negative fractional units floor away from zero (-59.6 -> -60)
    expect(Duration.fromObject({ seconds: -59.6 }).toFormat("mm:ss")).toBe("-01:00");
    expect(Duration.fromObject({ seconds: -3599.6 }).toFormat("hh:mm:ss")).toBe("-01:00:00");
    expect(Duration.fromObject({ milliseconds: -59999.1 }).toFormat("mm:ss.SSS")).toBe(
      "-01:00.000"
    );
    expect(Duration.fromObject({ seconds: -59.6 }).toFormat("hh:mm:ss")).toBe("00:-01:00");
    expect(Duration.fromObject({ seconds: -0.6 }).toFormat("mm:ss")).toBe("00:-01");
    expect(
      Duration.fromObject({ seconds: -59.6 }).toFormat("mm:ss", {
        signMode: "negativeLargestOnly",
      })
    ).toBe("-00:59");
    expect(Duration.fromObject({ seconds: -59.6 }).toFormat("ss")).toBe("-60");

    // Intl rounding options can round floored integer units past the unit boundary
    expect(
      Duration.fromObject({ seconds: 59.9 }).toFormat("mm:ss", { maximumSignificantDigits: 1 })
    ).toBe("01:00");
    expect(
      Duration.fromObject({ seconds: 59 }).toFormat("mm:ss", { maximumSignificantDigits: 1 })
    ).toBe("01:00");
    expect(
      Duration.fromObject({ seconds: -59.6 }).toFormat("mm:ss", {
        signMode: "negativeLargestOnly",
        maximumSignificantDigits: 1,
      })
    ).toBe("-01:00");
    expect(
      Duration.fromObject({ minutes: 4, seconds: 58.9 }).toFormat("mm:ss", {
        maximumFractionDigits: 0,
        roundingIncrement: 5,
      })
    ).toBe("05:00");
    expect(
      Duration.fromObject({ seconds: 59.9 }).toFormat("mm:ss", {
        maximumSignificantDigits: 1,
        roundingMode: "floor",
      })
    ).toBe("00:50");
    expect(
      Duration.fromObject({ seconds: 59.9 }).toFormat("mm:ss", {
        floor: false,
        maximumSignificantDigits: 1,
        roundingMode: "floor",
      })
    ).toBe("00:50");
  });

  test("cascades multi-unit intermediate carries under maximumSignificantDigits and roundingIncrement", () => {
    // Intermediate minutes carry under maximumSignificantDigits: 1
    expect(
      Duration.fromObject({ minutes: 58, seconds: 58 }).toFormat("hh:mm:ss", {
        maximumSignificantDigits: 1,
      })
    ).toBe("01:00:00");
    expect(
      Duration.fromObject({ minutes: 59, seconds: 0 }).toFormat("hh:mm:ss", {
        maximumSignificantDigits: 1,
      })
    ).toBe("01:00:00");
    expect(
      Duration.fromObject({ minutes: 59, seconds: 54 }).toFormat("hh:mm:ss", {
        maximumSignificantDigits: 1,
      })
    ).toBe("01:00:00");
    expect(
      Duration.fromObject({ minutes: 56, seconds: 0 }).toFormat("hh:mm:ss", {
        maximumSignificantDigits: 1,
        roundingMode: "ceil",
      })
    ).toBe("01:00:00");

    // Intermediate minutes carry under roundingIncrement: 5
    expect(
      Duration.fromObject({ hours: 4, minutes: 58, seconds: 58.9 }).toFormat("hh:mm:ss", {
        maximumFractionDigits: 0,
        roundingIncrement: 5,
      })
    ).toBe("05:00:00");
    expect(
      Duration.fromObject({ hours: 2, minutes: 58, seconds: 58.9 }).toFormat("hh:mm:ss", {
        maximumFractionDigits: 0,
        roundingIncrement: 5,
      })
    ).toBe("05:00:00");
    expect(
      Duration.fromObject({ minutes: 58, seconds: 58.9 }).toFormat("hh:mm:ss", {
        maximumFractionDigits: 0,
        roundingIncrement: 5,
      })
    ).toBe("00:00:00");
    expect(
      Duration.fromObject({ minutes: 58, seconds: 58.9 }).toFormat("hh:mm:ss", {
        maximumFractionDigits: 0,
        roundingIncrement: 5,
        roundingMode: "ceil",
      })
    ).toBe("05:00:00");
    expect(
      Duration.fromObject({ hours: 4, minutes: 56, seconds: 0 }).toFormat("hh:mm:ss", {
        maximumFractionDigits: 0,
        roundingIncrement: 5,
        roundingMode: "ceil",
      })
    ).toBe("05:00:00");

    // Deeper multi-unit cascades (days/weeks -> hours -> minutes -> seconds)
    expect(
      Duration.fromObject({ hours: 23, minutes: 59, seconds: 0 }).toFormat("d:hh:mm:ss", {
        maximumSignificantDigits: 1,
      })
    ).toBe("1:00:00:00");
    expect(
      Duration.fromObject({ hours: 23, minutes: 59, seconds: 59 }).toFormat("d:hh:mm:ss", {
        maximumSignificantDigits: 1,
      })
    ).toBe("1:00:00:00");
    expect(
      Duration.fromObject({ hours: 22, minutes: 58, seconds: 58 }).toFormat("d:hh:mm:ss", {
        maximumSignificantDigits: 1,
        roundingMode: "ceil",
      })
    ).toBe("1:00:00:00");
    expect(
      Duration.fromObject({ hours: 23, minutes: 0, seconds: 0 }).toFormat("d:hh:mm:ss", {
        maximumSignificantDigits: 1,
        roundingMode: "ceil",
      })
    ).toBe("1:00:00:00");
    expect(
      Duration.fromObject({ hours: 19, minutes: 59, seconds: 59 }).toFormat("d:hh:mm:ss", {
        maximumSignificantDigits: 1,
      })
    ).toBe("0:20:00:00");
    expect(
      Duration.fromObject({ days: 4, hours: 23, minutes: 0, seconds: 0 }).toFormat("d:hh:mm:ss", {
        maximumFractionDigits: 0,
        roundingIncrement: 5,
      })
    ).toBe("5:00:00:00");
    expect(
      Duration.fromObject({ days: 6, hours: 23, minutes: 59, seconds: 0 }).toFormat(
        "w:d:hh:mm:ss",
        { maximumSignificantDigits: 1 }
      )
    ).toBe("1:0:00:00:00");

    // Negative multi-unit cascades across signModes, floor: true/false, and asymmetric roundingModes
    expect(
      Duration.fromObject({ minutes: -58, seconds: -58 }).toFormat("hh:mm:ss", {
        maximumSignificantDigits: 1,
      })
    ).toBe("-01:00:00");
    expect(
      Duration.fromObject({ minutes: -58, seconds: -58 }).toFormat("hh:mm:ss", {
        floor: false,
        maximumSignificantDigits: 1,
      })
    ).toBe("-01:00:00");
    expect(
      Duration.fromObject({ minutes: -58, seconds: -58 }).toFormat("hh:mm:ss", {
        signMode: "negativeLargestOnly",
        maximumSignificantDigits: 1,
      })
    ).toBe("-01:00:00");
    expect(
      Duration.fromObject({ minutes: -58, seconds: -58.9 }).toFormat("hh:mm:ss", {
        floor: false,
        signMode: "negativeLargestOnly",
        maximumSignificantDigits: 1,
      })
    ).toBe("-01:00:00");
    expect(
      Duration.fromObject({ hours: -4, minutes: -58, seconds: -58.9 }).toFormat("hh:mm:ss", {
        signMode: "negativeLargestOnly",
        maximumFractionDigits: 0,
        roundingIncrement: 5,
      })
    ).toBe("-05:00:00");
    expect(
      Duration.fromObject({ minutes: -59, seconds: 0 }).toFormat("hh:mm:ss", {
        signMode: "negativeLargestOnly",
        maximumSignificantDigits: 1,
        roundingMode: "floor",
      })
    ).toBe("-00:50:00");
    expect(
      Duration.fromObject({ minutes: -59, seconds: 0 }).toFormat("hh:mm:ss", {
        signMode: "negativeLargestOnly",
        maximumSignificantDigits: 1,
        roundingMode: "ceil",
      })
    ).toBe("-01:00:00");
    expect(
      Duration.fromObject({ minutes: -59, seconds: 0 }).toFormat("hh:mm:ss", {
        maximumSignificantDigits: 1,
        roundingMode: "floor",
      })
    ).toBe("-01:00:00");
    expect(
      Duration.fromObject({ minutes: -59, seconds: 0 }).toFormat("hh:mm:ss", {
        maximumSignificantDigits: 1,
        roundingMode: "ceil",
      })
    ).toBe("00:-50:00");
    expect(
      Duration.fromObject({ minutes: 58, seconds: 58 }).toFormat("hh:mm:ss", {
        signMode: "all",
        maximumSignificantDigits: 1,
      })
    ).toBe("+01:+00:+00");

    // Non-overflowing intermediate rounding stays uncarried
    expect(
      Duration.fromObject({ minutes: 59, seconds: 0 }).toFormat("hh:mm:ss", {
        maximumSignificantDigits: 1,
        roundingMode: "floor",
      })
    ).toBe("00:50:00");
    expect(
      Duration.fromObject({ minutes: 55, seconds: 0 }).toFormat("hh:mm:ss", {
        maximumFractionDigits: 0,
        roundingIncrement: 5,
      })
    ).toBe("00:55:00");
  });

  test("leaves non-overflowing floor: true (default), single-unit, and literal-only formats untouched", () => {
    expect(Duration.fromObject({ seconds: 59.9999 }).toFormat("mm:ss")).toBe("00:59");
    expect(Duration.fromObject({ minutes: 59, seconds: 59.9999 }).toFormat("hh:mm:ss")).toBe(
      "00:59:59"
    );
    expect(Duration.fromObject({ milliseconds: 59999.9 }).toFormat("mm:ss.SSS")).toBe("00:59.999");
    expect(Duration.fromObject({ seconds: 59.9999 }).toFormat("ss", { floor: false })).toBe("60");
    expect(Duration.fromObject({ seconds: 59.9999 }).toFormat("'literal'", { floor: false })).toBe(
      "literal"
    );
    expect(Duration.fromObject({ seconds: 0 }).toFormat("mm:ss", { floor: false })).toBe("00:00");
  });

  test("handles non-finite higher units and invalid durations without throwing", () => {
    expect(
      Duration.fromObject({ years: 1e308, seconds: 59.9999 }).toFormat("hh:mm:ss", {
        floor: false,
      })
    ).toBe("∞:01:00");
    expect(Duration.fromObject({ years: -1e308, seconds: -59.6 }).toFormat("hh:mm:ss")).toBe(
      "-∞:-01:00"
    );
    expect(
      Duration.fromObject({ years: -1e308, seconds: -59.9999 }).toFormat("hh:mm:ss", {
        floor: false,
        signMode: "negativeLargestOnly",
      })
    ).toBe("-∞:01:00");
    expect(
      Duration.fromObject({ hours: 1e308, seconds: 59.9999 })
        .plus({ hours: 1e308 })
        .toFormat("hh:mm:ss", { floor: false })
    ).toBe("∞:01:00");
    expect(
      Duration.fromObject({ hours: 1e308, minutes: 59, seconds: 59.9999 })
        .plus({ hours: 1e308 })
        .toFormat("hh:mm:ss", { floor: false })
    ).toBe("∞:00:00");
    expect(
      Duration.fromObject({ hours: -1e308, minutes: -59, seconds: -59.6 })
        .plus({ hours: -1e308 })
        .toFormat("hh:mm:ss")
    ).toBe("-∞:00:00");
    expect(
      Duration.fromObject({ years: 1e308, seconds: 59.9999 }).toFormat("mm:ss", { floor: false })
    ).toBe("∞:60");

    // Carry that overflows a finite higher unit to Infinity skips the carry safely without throwing
    const overflowMatrix = {
      hours: { minutes: 1e-300, seconds: 60, milliseconds: 3600000 },
      minutes: { seconds: 60, milliseconds: 60000 },
      seconds: { milliseconds: 1000 },
    };
    const overflowDur = Duration.fromObject(
      { hours: Number.MAX_VALUE, minutes: 5e-301 },
      { matrix: overflowMatrix }
    );
    expect(
      overflowDur.toFormat("hh:mm", {
        floor: false,
        maximumFractionDigits: 0,
        roundingMode: "ceil",
      })
    ).toMatch(/^1797693.*:01$/);

    expect(Duration.invalid("bad").toFormat("hh:mm:ss")).toBe("Invalid Duration");
    expect(Duration.invalid("bad").toFormat("hh:mm:ss", { floor: false })).toBe("Invalid Duration");
  });
});
