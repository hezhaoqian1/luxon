/* global test expect describe */

import { DateTime, Duration, Interval } from "../../src/luxon";

describe("toISO and toISOTime with precision: 'second' and suppressSeconds: true", () => {
  const zeroSecWithMs = DateTime.utc(1982, 5, 25, 9, 23, 0, 123);
  const zeroSecZeroMs = DateTime.utc(1982, 5, 25, 9, 23, 0, 0);
  const nonZeroSecWithMs = DateTime.utc(1982, 5, 25, 9, 23, 54, 123);
  const nonZeroSecZeroMs = DateTime.utc(1982, 5, 25, 9, 23, 54, 0);

  test("DateTime#toISO suppresses :00 when precision is 'second' and millisecond is nonzero", () => {
    for (const precision of ["second", "seconds", "SECONDS"]) {
      expect(zeroSecWithMs.toISO({ precision, suppressSeconds: true })).toBe("1982-05-25T09:23Z");
      expect(
        zeroSecWithMs.toISO({ precision, suppressSeconds: true, suppressMilliseconds: true })
      ).toBe("1982-05-25T09:23Z");
      expect(
        zeroSecWithMs.toISO({ precision, suppressSeconds: true, suppressMilliseconds: false })
      ).toBe("1982-05-25T09:23Z");
      expect(zeroSecWithMs.toISO({ precision, suppressSeconds: true, format: "basic" })).toBe(
        "19820525T0923Z"
      );
      expect(zeroSecWithMs.toISO({ precision, suppressSeconds: false })).toBe(
        "1982-05-25T09:23:00Z"
      );
      expect(zeroSecWithMs.toISO({ precision, suppressSeconds: false, format: "basic" })).toBe(
        "19820525T092300Z"
      );
    }

    expect(
      zeroSecWithMs.set({ millisecond: 1 }).toISO({ precision: "second", suppressSeconds: true })
    ).toBe("1982-05-25T09:23Z");
    expect(
      zeroSecWithMs.set({ millisecond: 999 }).toISO({ precision: "second", suppressSeconds: true })
    ).toBe("1982-05-25T09:23Z");
    expect(zeroSecZeroMs.toISO({ precision: "second", suppressSeconds: true })).toBe(
      "1982-05-25T09:23Z"
    );
    expect(nonZeroSecWithMs.toISO({ precision: "second", suppressSeconds: true })).toBe(
      "1982-05-25T09:23:54Z"
    );
    expect(
      nonZeroSecWithMs.toISO({ precision: "second", suppressSeconds: true, format: "basic" })
    ).toBe("19820525T092354Z");
    expect(nonZeroSecZeroMs.toISO({ precision: "second", suppressSeconds: true })).toBe(
      "1982-05-25T09:23:54Z"
    );

    const ny = zeroSecWithMs.setZone("America/New_York");
    const nyExt = ny.toISO({ precision: "second", suppressSeconds: true, extendedZone: true });
    expect(nyExt).toBe("1982-05-25T05:23-04:00[America/New_York]");
    expect(DateTime.fromISO(nyExt, { setZone: true }).toISO()).toBe(
      "1982-05-25T05:23:00.000-04:00"
    );
    expect(ny.toISO({ precision: "second", suppressSeconds: true, includeOffset: false })).toBe(
      "1982-05-25T05:23"
    );
  });

  test("DateTime#toISOTime suppresses :00 when precision is 'second' and millisecond is nonzero", () => {
    expect(zeroSecWithMs.toISOTime({ precision: "second", suppressSeconds: true })).toBe("09:23Z");
    expect(zeroSecWithMs.toISOTime({ precision: "seconds", suppressSeconds: true })).toBe("09:23Z");
    expect(
      zeroSecWithMs.toISOTime({
        precision: "second",
        suppressSeconds: true,
        suppressMilliseconds: true,
      })
    ).toBe("09:23Z");
    expect(
      zeroSecWithMs.toISOTime({ precision: "second", suppressSeconds: true, format: "basic" })
    ).toBe("0923Z");
    expect(
      zeroSecWithMs.toISOTime({ precision: "second", suppressSeconds: true, includePrefix: true })
    ).toBe("T09:23Z");
    expect(
      zeroSecWithMs.toISOTime({
        precision: "second",
        suppressSeconds: true,
        format: "basic",
        includePrefix: true,
      })
    ).toBe("T0923Z");
    expect(
      zeroSecWithMs.toISOTime({ precision: "second", suppressSeconds: true, includeOffset: false })
    ).toBe("09:23");
    expect(
      zeroSecWithMs
        .setZone("America/New_York")
        .toISOTime({ precision: "second", suppressSeconds: true, extendedZone: true })
    ).toBe("05:23-04:00[America/New_York]");
    expect(
      zeroSecWithMs
        .setZone("UTC+5:30")
        .toISOTime({ precision: "second", suppressSeconds: true, format: "basic" })
    ).toBe("1453+0530");
    expect(nonZeroSecWithMs.toISOTime({ precision: "second", suppressSeconds: true })).toBe(
      "09:23:54Z"
    );
    expect(
      nonZeroSecWithMs.toISOTime({ precision: "second", suppressSeconds: true, format: "basic" })
    ).toBe("092354Z");
  });

  test("preserves behavior across all other precision values and suppressMilliseconds combinations", () => {
    for (const suppressMilliseconds of [false, true]) {
      // Millisecond precision (explicit or default) must keep :00 when millisecond is nonzero
      expect(
        zeroSecWithMs.toISO({
          suppressSeconds: true,
          suppressMilliseconds,
        })
      ).toBe("1982-05-25T09:23:00.123Z");
      expect(
        zeroSecWithMs.toISO({
          precision: "millisecond",
          suppressSeconds: true,
          suppressMilliseconds,
        })
      ).toBe("1982-05-25T09:23:00.123Z");
      expect(
        zeroSecWithMs.toISOTime({
          precision: "millisecond",
          suppressSeconds: true,
          suppressMilliseconds,
        })
      ).toBe("09:23:00.123Z");
      expect(
        zeroSecWithMs.toISOTime({
          precision: "millisecond",
          suppressSeconds: true,
          suppressMilliseconds,
          format: "basic",
        })
      ).toBe("092300.123Z");

      // Zero seconds and zero milliseconds still suppress both under millisecond precision
      expect(
        zeroSecZeroMs.toISOTime({
          precision: "millisecond",
          suppressSeconds: true,
          suppressMilliseconds,
        })
      ).toBe("09:23Z");

      // Coarser precisions remain unaffected
      expect(
        zeroSecWithMs.toISO({ precision: "minute", suppressSeconds: true, suppressMilliseconds })
      ).toBe("1982-05-25T09:23Z");
      expect(
        zeroSecWithMs.toISOTime({
          precision: "minute",
          suppressSeconds: true,
          suppressMilliseconds,
          format: "basic",
        })
      ).toBe("0923Z");
      expect(
        zeroSecWithMs.toISO({ precision: "hour", suppressSeconds: true, suppressMilliseconds })
      ).toBe("1982-05-25T09Z");
      expect(
        zeroSecWithMs.toISOTime({ precision: "hour", suppressSeconds: true, suppressMilliseconds })
      ).toBe("09Z");
      expect(
        zeroSecWithMs.toISO({ precision: "day", suppressSeconds: true, suppressMilliseconds })
      ).toBe("1982-05-25Z");
      expect(
        zeroSecWithMs.toISOTime({ precision: "day", suppressSeconds: true, suppressMilliseconds })
      ).toBe("Z");
      expect(
        zeroSecWithMs.toISO({ precision: "month", suppressSeconds: true, suppressMilliseconds })
      ).toBe("1982-05Z");
      expect(
        zeroSecWithMs.toISO({ precision: "year", suppressSeconds: true, suppressMilliseconds })
      ).toBe("1982Z");
    }

    // Nonzero seconds with zero milliseconds honors suppressMilliseconds only at millisecond precision
    expect(
      nonZeroSecZeroMs.toISOTime({
        precision: "millisecond",
        suppressSeconds: true,
        suppressMilliseconds: false,
      })
    ).toBe("09:23:54.000Z");
    expect(
      nonZeroSecZeroMs.toISOTime({
        precision: "millisecond",
        suppressSeconds: true,
        suppressMilliseconds: true,
      })
    ).toBe("09:23:54Z");
  });

  test("propagates to Interval#toISO, Interval#toISOTime, Duration#toISOTime, and returns null for invalid DateTime", () => {
    const iv = Interval.fromDateTimes(zeroSecWithMs, DateTime.utc(1982, 5, 25, 10, 45, 0, 999));
    expect(iv.toISO({ precision: "second", suppressSeconds: true })).toBe(
      "1982-05-25T09:23Z/1982-05-25T10:45Z"
    );
    expect(iv.toISOTime({ precision: "second", suppressSeconds: true })).toBe("09:23Z/10:45Z");

    const dur = Duration.fromObject({ hours: 9, minutes: 23, milliseconds: 123 });
    expect(dur.toISOTime({ precision: "second", suppressSeconds: true })).toBe("09:23");
    expect(dur.toISOTime({ precision: "second", suppressSeconds: true, format: "basic" })).toBe(
      "0923"
    );

    const invalid = DateTime.invalid("bad");
    expect(invalid.toISO({ precision: "second", suppressSeconds: true })).toBeNull();
    expect(invalid.toISOTime({ precision: "second", suppressSeconds: true })).toBeNull();
  });
});
