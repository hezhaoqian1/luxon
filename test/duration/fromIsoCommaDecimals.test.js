/* global test expect describe */
import { DateTime, Duration, Interval } from "../../src/luxon";

describe("Duration.fromISO comma decimal separator support", () => {
  test("parses ISO 8601 comma decimals on all duration units", () => {
    expect(Duration.fromISO("P1,5Y").toObject()).toEqual({ years: 1.5 });
    expect(Duration.fromISO("P1,5M").toObject()).toEqual({ months: 1.5 });
    expect(Duration.fromISO("P1,5W").toObject()).toEqual({ weeks: 1.5 });
    expect(Duration.fromISO("P1,5D").toObject()).toEqual({ days: 1.5 });
    expect(Duration.fromISO("PT1,5H").toObject()).toEqual({ hours: 1.5 });
    expect(Duration.fromISO("PT1,5M").toObject()).toEqual({ minutes: 1.5 });
    expect(Duration.fromISO("PT1,5S").toObject()).toEqual({ seconds: 1, milliseconds: 500 });
    expect(Duration.fromISO("PT0,25S").toObject()).toEqual({ seconds: 0, milliseconds: 250 });
  });

  test("handles negative signs with comma decimals identically to dot decimals", () => {
    expect(Duration.fromISO("-P1,5Y").toObject()).toEqual({ years: -1.5 });
    expect(Duration.fromISO("P-1,5Y").toObject()).toEqual({ years: -1.5 });
    expect(Duration.fromISO("-P-1,5Y").toObject()).toEqual({ years: 1.5 });
    expect(Duration.fromISO("-PT1,5H").toObject()).toEqual({ hours: -1.5 });
    expect(Duration.fromISO("PT-1,5M").toObject()).toEqual({ minutes: -1.5 });
    expect(Duration.fromISO("-P0,5D").toObject()).toEqual({ days: -0.5 });
    expect(Duration.fromISO("P-0,5D").toObject()).toEqual({ days: -0.5 });
    expect(Duration.fromISO("PT-0,5S").toObject()).toEqual({ seconds: 0, milliseconds: -500 });
    expect(Duration.fromISO("-PT0,5S").toObject()).toEqual({ seconds: 0, milliseconds: -500 });
    expect(Duration.fromISO("PT-00,5S").toObject()).toEqual({ seconds: 0, milliseconds: -500 });
    expect(Duration.fromISO("-PT-1,5S").toObject()).toEqual({ seconds: 1, milliseconds: 500 });
    expect(Duration.fromISO("-PT-0,5S").toObject()).toEqual({ seconds: 0, milliseconds: 500 });
    expect(Duration.fromISO("-PT-1.5S").toObject()).toEqual({ seconds: 1, milliseconds: 500 });
    expect(Duration.fromISO("-PT-0.5S").toObject()).toEqual({ seconds: 0, milliseconds: 500 });
    expect(Duration.fromISO("-PT-00,5S").toObject()).toEqual({ seconds: 0, milliseconds: 500 });
    expect(Object.is(Duration.fromISO("PT-00,5S").seconds, 0)).toBe(true);
    expect(Object.is(Duration.fromISO("-PT-0,5S").seconds, 0)).toBe(true);
  });

  test("normalizes signed zeros and zero-truncated fractions to +0 without -0 leakage", () => {
    const zeroCases = [
      ["PT-0,000S", { seconds: 0, milliseconds: 0 }],
      ["PT-0.000S", { seconds: 0, milliseconds: 0 }],
      ["PT-0,0001S", { seconds: 0, milliseconds: 0 }],
      ["-PT0,000S", { seconds: 0, milliseconds: 0 }],
      ["-PT-0,000S", { seconds: 0, milliseconds: 0 }],
      ["P-0,0Y", { years: 0 }],
      ["P-0,0D", { days: 0 }],
      ["PT-0,0H", { hours: 0 }],
      ["-P-0,0Y", { years: 0 }],
      ["P-0Y", { years: 0 }],
      ["PT-00S", { seconds: 0 }],
    ];
    for (const [iso, expected] of zeroCases) {
      const obj = Duration.fromISO(iso).toObject();
      expect(obj).toEqual(expected);
      for (const val of Object.values(obj)) {
        expect(Object.is(val, 0)).toBe(true);
      }
    }
  });

  test("parses combined, mixed, high-precision, and Interval ISO strings with comma decimals", () => {
    expect(Duration.fromISO("P1,5Y2,5M3,5W4,5DT5,5H6,5M7,5S").toObject()).toEqual({
      years: 1.5,
      months: 2.5,
      weeks: 3.5,
      days: 4.5,
      hours: 5.5,
      minutes: 6.5,
      seconds: 7,
      milliseconds: 500,
    });
    expect(Duration.fromISO("P1.5YT2,5H").toObject()).toEqual({ years: 1.5, hours: 2.5 });
    expect(Duration.fromISO("-P1,25DT2,5H3,75M").toObject()).toEqual({
      days: -1.25,
      hours: -2.5,
      minutes: -3.75,
    });

    const frac21 = Duration.fromISO("P-0,000030000000000000004M");
    expect(frac21.isValid).toBe(true);
    expect(frac21.months).toBe(-0.000030000000000000004);

    const tiny = Duration.fromISO(`P0,${"0".repeat(323)}5D`);
    expect(tiny.isValid).toBe(true);
    expect(tiny.days).toBe(Number.MIN_VALUE);

    const interval = Interval.fromISO("2024-01-01T00:00:00Z/PT1,5H");
    expect(interval.isValid).toBe(true);
    expect(interval.toDuration("minutes").minutes).toBe(90);

    // DST spring-forward, fall-back, Southern Hemisphere, historical dateline skip, and RFC 9557 numeric zone
    const nySpring = Interval.fromISO("2024-03-10T01:00:00[America/New_York]/PT1,5H", {
      setZone: true,
    });
    expect(nySpring.isValid).toBe(true);
    expect(nySpring.end.toISO()).toBe("2024-03-10T03:30:00.000-04:00");
    expect(nySpring.length("minutes")).toBe(90);

    const nySpringRev = Interval.fromISO("PT1,5H/2024-03-10T03:30:00[America/New_York]", {
      setZone: true,
    });
    expect(nySpringRev.isValid).toBe(true);
    expect(nySpringRev.start.toISO()).toBe("2024-03-10T01:00:00.000-05:00");

    const lordHowe = Interval.fromISO("2024-10-06T01:30:00[Australia/Lord_Howe]/PT1,5H", {
      setZone: true,
    });
    expect(lordHowe.isValid).toBe(true);
    expect(lordHowe.end.toISO()).toBe("2024-10-06T03:30:00.000+11:00");
    expect(lordHowe.length("minutes")).toBe(90);

    const santiago = Interval.fromISO("2024-09-07T23:30:00[America/Santiago]/PT1,5H", {
      setZone: true,
    });
    expect(santiago.isValid).toBe(true);
    expect(santiago.end.toISO()).toBe("2024-09-08T02:00:00.000-03:00");

    const apia = Interval.fromISO("2011-12-29T23:00:00[Pacific/Apia]/PT2,5H", {
      setZone: true,
    });
    expect(apia.isValid).toBe(true);
    expect(apia.end.toISO()).toBe("2011-12-31T01:30:00.000+14:00");
    expect(apia.length("minutes")).toBe(150);

    const fixedOffsetZone = Interval.fromISO("2024-03-10T01:00:00[+05:30]/PT1,5H", {
      setZone: true,
    });
    expect(fixedOffsetZone.isValid).toBe(true);
    expect(fixedOffsetZone.end.toISO()).toBe("2024-03-10T02:30:00.000+05:30");

    const durComma = Duration.fromISO("P1,5DT2,5H");
    const durDot = Duration.fromISO("P1.5DT2.5H");
    for (const dt of [
      DateTime.fromISO("2024-03-09T12:00:00", { zone: "America/New_York" }),
      DateTime.fromISO("2024-11-02T12:00:00", { zone: "America/New_York" }),
      DateTime.fromISO("2024-10-05T12:00:00", { zone: "Australia/Lord_Howe" }),
      DateTime.fromISO("2024-09-07T12:00:00", { zone: "America/Santiago" }),
      DateTime.fromISO("2011-12-29T12:00:00", { zone: "Pacific/Apia" }),
    ]) {
      expect(dt.plus(durComma).toISO()).toBe(dt.plus(durDot).toISO());
      expect(dt.minus(durComma).toISO()).toBe(dt.minus(durDot).toISO());
    }
  });

  test("rejects malformed comma decimal strings and numeric overflow", () => {
    for (const bad of [
      "P1,,5Y",
      "P1,.5Y",
      "P1.,5Y",
      "P,5Y",
      "P1,Y",
      "PT1,H",
      "PT,5M",
      "PT1,-5H",
      "PT1,-5M",
      "P1,-5D",
      "P1,-5Y",
      "PT1,-5S",
      "P1,5,5D",
      "P1,5S",
      "P1,5T",
      `P${"9".repeat(309)},5Y`,
      `P0,${"0".repeat(326)}5D`,
    ]) {
      const dur = Duration.fromISO(bad);
      expect(dur.isValid).toBe(false);
      expect(dur.invalidReason).toBe("unparsable");
    }
  });
});
