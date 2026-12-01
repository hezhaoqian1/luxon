/* global test expect describe */

import { DateTime, Interval } from "../../src/luxon";

function assertExactPartition(iv, chunks) {
  expect(chunks.length).toBeGreaterThan(0);
  expect(+chunks[0].start).toBe(+iv.start);
  expect(+chunks[chunks.length - 1].end).toBe(+iv.end);
  for (let i = 0; i < chunks.length; i++) {
    expect(chunks[i].isValid).toBe(true);
    expect(+chunks[i].end).toBeGreaterThan(+chunks[i].start);
    if (i > 0) {
      expect(+chunks[i].start).toBe(+chunks[i - 1].end);
    }
  }
}

describe("Interval#splitBy across DST spring-forward offset jumps and transient calendar dips", () => {
  test("partitions across fractional-day DST spring-forward dip (America/New_York)", () => {
    const iv = Interval.fromDateTimes(
      DateTime.fromISO("2024-03-09T03:00", { zone: "America/New_York" }),
      DateTime.fromISO("2024-03-11T03:00", { zone: "America/New_York" })
    );
    const chunks = iv.splitBy({ days: 1 / 48 });
    assertExactPartition(iv, chunks);
  });

  test("partitions across fractional-day dateline-skip dip (Pacific/Apia 2011-12-30)", () => {
    const iv = Interval.fromDateTimes(
      DateTime.fromISO("2011-12-29T12:00", { zone: "Pacific/Apia" }),
      DateTime.fromISO("2012-01-02T12:00", { zone: "Pacific/Apia" })
    );
    const chunks = iv.splitBy({ days: 0.5 });
    assertExactPartition(iv, chunks);
  });

  test("partitions across month-end clamping dips for fractional month steps", () => {
    const iv = Interval.fromDateTimes(DateTime.utc(2023, 1, 31), DateTime.utc(2023, 4, 1));
    assertExactPartition(iv, iv.splitBy({ months: 0.05 }));
    assertExactPartition(iv, iv.splitBy({ months: 1 / 30 }));
  });

  test("partitions positive-net mixed-sign durations across DST spring-forward while still rejecting genuinely backwards steps", () => {
    const ny = Interval.fromDateTimes(
      DateTime.fromISO("2024-03-09T02:00", { zone: "America/New_York" }),
      DateTime.fromISO("2024-03-11T05:00", { zone: "America/New_York" })
    );
    assertExactPartition(ny, ny.splitBy({ days: 1, hours: -23.5 }));
    assertExactPartition(ny, ny.splitBy({ days: 1, hours: -23, minutes: -30 }));

    // Genuinely backwards mixed-sign duration in UTC / Feb must still return []
    const feb2023 = Interval.fromDateTimes(DateTime.utc(2023, 2, 1), DateTime.utc(2023, 3, 1));
    expect(feb2023.splitBy({ months: 1, days: -29 })).toEqual([]);
  });
});
