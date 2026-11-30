/* global test expect describe */

import { DateTime, FixedOffsetZone, IANAZone, Interval } from "../../src/luxon";

describe("FixedOffsetZone extendedZone RFC 9557 serialization and parsing", () => {
  const baseUtc = DateTime.utc(2025, 1, 15, 12, 30, 45, 123);

  const nonWholeHourCases = [
    [330, "+05:30", "UTC+5:30"], // India
    [570, "+09:30", "UTC+9:30"], // Adelaide
    [-210, "-03:30", "UTC-3:30"], // Newfoundland
    [630, "+10:30", "UTC+10:30"], // Lord Howe
    [765, "+12:45", "UTC+12:45"], // Chatham
    [345, "+05:45", "UTC+5:45"], // Nepal
    [210, "+03:30", "UTC+3:30"], // Iran
    [390, "+06:30", "UTC+6:30"], // Myanmar
    [525, "+08:45", "UTC+8:45"], // Eucla
    [-570, "-09:30", "UTC-9:30"], // Marquesas
    [30, "+00:30", "UTC+0:30"],
    [-30, "-00:30", "UTC-0:30"],
    [5, "+00:05", "UTC+0:05"],
    [-9, "-00:09", "UTC-0:09"],
    [65, "+01:05", "UTC+1:05"],
    [-186, "-03:06", "UTC-3:06"],
  ];

  const outOfEtcRangeCases = [
    [900, "+15:00", "UTC+15"],
    [960, "+16:00", "UTC+16"],
    [1380, "+23:00", "UTC+23"],
    [1439, "+23:59", "UTC+23:59"],
    [-780, "-13:00", "UTC-13"],
    [-840, "-14:00", "UTC-14"],
    [-1380, "-23:00", "UTC-23"],
    [-1439, "-23:59", "UTC-23:59"],
  ];

  test("emits RFC 9557 [±HH:MM] and round-trips for non-whole-hour and out-of-range FixedOffsetZones", () => {
    for (const [offsetMin, expectedBracket, expectedZoneName] of [
      ...nonWholeHourCases,
      ...outOfEtcRangeCases,
    ]) {
      const dt = baseUtc.setZone(FixedOffsetZone.instance(offsetMin));
      const iso = dt.toISO({ extendedZone: true });
      const isoNoOffset = dt.toISO({ includeOffset: false, extendedZone: true });
      const isoBasic = dt.toISO({ format: "basic", extendedZone: true });
      const isoTime = dt.toISOTime({ extendedZone: true });
      const isoTimeNoOffset = dt.toISOTime({ includeOffset: false, extendedZone: true });

      expect(iso.endsWith(`${expectedBracket}[${expectedBracket}]`)).toBe(true);
      expect(isoNoOffset.endsWith(`[${expectedBracket}]`)).toBe(true);
      expect(isoNoOffset).not.toContain(`${expectedBracket}[`);
      expect(isoBasic.endsWith(`[${expectedBracket}]`)).toBe(true);
      expect(isoTime.endsWith(`${expectedBracket}[${expectedBracket}]`)).toBe(true);
      expect(isoTimeNoOffset.endsWith(`[${expectedBracket}]`)).toBe(true);

      // Round-trip through DateTime.fromISO
      for (const serialized of [iso, isoNoOffset, isoBasic]) {
        const parsed = DateTime.fromISO(serialized, { setZone: true });
        expect(parsed.isValid).toBe(true);
        expect(parsed.toMillis()).toBe(dt.toMillis());
        expect(parsed.offset).toBe(offsetMin);
        expect(parsed.zone.type).toBe("fixed");
        expect(parsed.zoneName).toBe(expectedZoneName);
        expect(parsed.toISO({ extendedZone: true })).toBe(iso);
      }

      // Bare time round-trip
      const parsedTime = DateTime.fromISO(isoTime, { setZone: true });
      expect(parsedTime.isValid).toBe(true);
      expect(parsedTime.offset).toBe(offsetMin);
      expect(parsedTime.zone.type).toBe("fixed");
      expect(parsedTime.hour).toBe(dt.hour);
      expect(parsedTime.minute).toBe(dt.minute);
      expect(parsedTime.second).toBe(dt.second);
      expect(parsedTime.millisecond).toBe(dt.millisecond);

      const parsedTimeNoOffset = DateTime.fromISO(isoTimeNoOffset, { setZone: true });
      expect(parsedTimeNoOffset.isValid).toBe(true);
      expect(parsedTimeNoOffset.offset).toBe(offsetMin);
      expect(parsedTimeNoOffset.hour).toBe(dt.hour);
      expect(parsedTimeNoOffset.minute).toBe(dt.minute);

      // Cross-check against Temporal (when runtime supports Temporal)
      if (typeof Temporal !== "undefined") {
        for (const serialized of [iso, isoNoOffset, isoBasic]) {
          const zdt = Temporal.ZonedDateTime.from(serialized);
          expect(zdt.epochMilliseconds).toBe(dt.toMillis());
          expect(zdt.offset).toBe(expectedBracket);
          expect(zdt.timeZoneId).toBe(expectedBracket);
        }
      }
    }
  });

  test("preserves [Etc/UTC] and valid whole-hour [Etc/GMT±N] for -12h..+14h FixedOffsetZones", () => {
    expect(baseUtc.toISO({ extendedZone: true })).toBe("2025-01-15T12:30:45.123+00:00[Etc/UTC]");
    expect(baseUtc.toISO({ includeOffset: false, extendedZone: true })).toBe(
      "2025-01-15T12:30:45.123[Etc/UTC]"
    );
    expect(baseUtc.setZone("UTC+6").toISO({ extendedZone: true })).toBe(
      "2025-01-15T18:30:45.123+06:00[Etc/GMT-6]"
    );
    expect(baseUtc.setZone("UTC+14").toISO({ extendedZone: true })).toBe(
      "2025-01-16T02:30:45.123+14:00[Etc/GMT-14]"
    );
    expect(baseUtc.setZone("UTC-12").toISO({ extendedZone: true })).toBe(
      "2025-01-15T00:30:45.123-12:00[Etc/GMT+12]"
    );

    for (let h = -12; h <= 14; h++) {
      const dt = baseUtc.setZone(FixedOffsetZone.instance(h * 60));
      const iso = dt.toISO({ extendedZone: true });
      const expectedZone = h === 0 ? "Etc/UTC" : `Etc/GMT${h > 0 ? "-" : "+"}${Math.abs(h)}`;
      expect(IANAZone.isValidZone(expectedZone)).toBe(true);
      expect(iso.endsWith(`[${expectedZone}]`)).toBe(true);

      const parsed = DateTime.fromISO(iso, { setZone: true });
      expect(parsed.isValid).toBe(true);
      expect(parsed.toMillis()).toBe(dt.toMillis());
      expect(parsed.offset).toBe(h * 60);

      if (typeof Temporal !== "undefined") {
        const zdt = Temporal.ZonedDateTime.from(iso);
        expect(zdt.epochMilliseconds).toBe(dt.toMillis());
      }
    }
  });

  test("preserves IANA names for IANAZone with non-whole-hour offsets", () => {
    const kolkata = baseUtc.setZone("Asia/Kolkata");
    expect(kolkata.toISO({ extendedZone: true })).toBe(
      "2025-01-15T18:00:45.123+05:30[Asia/Kolkata]"
    );

    const chatham = baseUtc.setZone("Pacific/Chatham");
    expect(chatham.toISO({ extendedZone: true })).toBe(
      "2025-01-16T02:15:45.123+13:45[Pacific/Chatham]"
    );
  });

  test("parses RFC 9557 numeric offset annotations across Z[±HH:MM], date-only, setZone: false, and Interval.fromISO", () => {
    // Z[±HH:MM] and z[±HH:MM] convert UTC instant to target fixed offset
    const zPlus = DateTime.fromISO("2025-01-15T12:30:00Z[+05:30]", { setZone: true });
    expect(zPlus.isValid).toBe(true);
    expect(zPlus.toMillis()).toBe(Date.UTC(2025, 0, 15, 12, 30, 0));
    expect(zPlus.offset).toBe(330);
    expect(zPlus.zone.type).toBe("fixed");
    expect(zPlus.toISO({ extendedZone: true })).toBe("2025-01-15T18:00:00.000+05:30[+05:30]");

    const zMinus = DateTime.fromISO("2025-01-15T12:30:00z[-03:30]", { setZone: true });
    expect(zMinus.isValid).toBe(true);
    expect(zMinus.toMillis()).toBe(Date.UTC(2025, 0, 15, 12, 30, 0));
    expect(zMinus.offset).toBe(-210);
    expect(zMinus.toISO({ extendedZone: true })).toBe("2025-01-15T09:00:00.000-03:30[-03:30]");

    // +00:00 and -00:00 bracket annotations normalize to UTC without -0
    for (const s of [
      "2025-01-15T12:30:00+00:00[+00:00]",
      "2025-01-15T12:30:00-00:00[-00:00]",
      "2025-01-15T12:30:00[+00:00]",
      "2025-01-15T12:30:00[-00:00]",
    ]) {
      const dt = DateTime.fromISO(s, { setZone: true });
      expect(dt.isValid).toBe(true);
      expect(dt.offset).toBe(0);
      expect(Object.is(dt.offset, 0)).toBe(true);
      expect(dt.zoneName).toBe("UTC");
    }

    // setZone: false converts to target zone while preserving exact instant
    const converted = DateTime.fromISO("2025-01-15T18:00:00+05:30[+05:30]", {
      setZone: false,
      zone: "utc",
    });
    expect(converted.isValid).toBe(true);
    expect(converted.zoneName).toBe("UTC");
    expect(converted.toISO()).toBe("2025-01-15T12:30:00.000Z");

    // Date-only with extendedZone (precision: "day")
    const dayDt = DateTime.utc(2025, 1, 15).setZone(FixedOffsetZone.instance(330));
    const dayIso = dayDt.toISO({ precision: "day", extendedZone: true });
    expect(dayIso).toBe("2025-01-15+05:30[+05:30]");
    const parsedDay = DateTime.fromISO(dayIso, { setZone: true });
    expect(parsedDay.isValid).toBe(true);
    expect(parsedDay.offset).toBe(330);
    expect(parsedDay.year).toBe(2025);
    expect(parsedDay.month).toBe(1);
    expect(parsedDay.day).toBe(15);

    const parsedDateOnlyNoOffset = DateTime.fromISO("2025-01-15[+05:30]", { setZone: true });
    expect(parsedDateOnlyNoOffset.isValid).toBe(true);
    expect(parsedDateOnlyNoOffset.offset).toBe(330);
    expect(parsedDateOnlyNoOffset.toISO({ extendedZone: true })).toBe(
      "2025-01-15T00:00:00.000+05:30[+05:30]"
    );

    // Interval.fromISO round-trip
    const iv = Interval.fromISO(
      "2025-01-15T18:00:00+05:30[+05:30]/2025-01-16T18:00:00+05:30[+05:30]",
      { setZone: true }
    );
    expect(iv.isValid).toBe(true);
    expect(iv.length("hours")).toBe(24);
    expect(iv.start.offset).toBe(330);
    expect(iv.end.offset).toBe(330);
  });

  test("rejects malformed or out-of-range numeric offset annotations", () => {
    const invalidInputs = [
      "2025-01-15T18:00:00[+24:00]",
      "2025-01-15T18:00:00[-24:00]",
      "2025-01-15T18:00:00[+05:60]",
      "2025-01-15T18:00:00[-05:60]",
      "2025-01-15T18:00:00[+0500]",
      "2025-01-15T18:00:00[-0500]",
      "2025-01-15T18:00:00[+05]",
      "2025-01-15T18:00:00[+5:30]",
      "2025-01-15T18:00:00[+05:30:00]",
    ];

    for (const bad of invalidInputs) {
      const dt = DateTime.fromISO(bad, { setZone: true });
      expect(dt.isValid).toBe(false);
      expect(dt.invalidReason).toBe("unparsable");
    }
  });
});
