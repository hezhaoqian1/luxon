/* global test expect describe */

import { DateTime, Interval } from "../../src/luxon";

describe("Interval#hasSame cross-zone sub-millisecond fractional timestamps", () => {
  test("does not step backward across unit boundaries when cross-zone endpoints have fractional ms", () => {
    // Two different zero-offset zones at exact midnight + sub-ms fraction:
    // plusNoThrow(e, -1) erroneously truncated .8 before subtracting 1ms, landing on the previous day.
    const midnight = Date.UTC(2024, 4, 14, 0, 0, 0);
    const s1 = DateTime.fromMillis(midnight + 0.2, { zone: "UTC" });
    const e1 = DateTime.fromMillis(midnight + 0.8, { zone: "Atlantic/Reykjavik" });
    const iv1 = Interval.fromDateTimes(s1, e1);
    expect(iv1.hasSame("millisecond")).toBe(true);
    expect(iv1.hasSame("second")).toBe(true);
    expect(iv1.hasSame("minute")).toBe(true);
    expect(iv1.hasSame("hour")).toBe(true);
    expect(iv1.hasSame("day")).toBe(true);

    // Cross-offset zones where start is May 14 in UTC and end is May 15 00:00:00.0008 in UTC+1:
    // the half-open interval contains only May 15 in end's zone, so hasSame("day") must be false.
    const utc23 = Date.UTC(2024, 4, 14, 23, 0, 0);
    const s2 = DateTime.fromMillis(utc23 + 0.2, { zone: "UTC" });
    const e2 = DateTime.fromMillis(utc23 + 0.8, { zone: "UTC+1" });
    expect(Interval.fromDateTimes(s2, e2).hasSame("day")).toBe(false);

    // Fractional interval genuinely straddling midnight vs ending exactly at midnight
    const beforeMidnight = DateTime.fromMillis(midnight - 0.2, { zone: "UTC" });
    const atMidnight = DateTime.fromMillis(midnight, { zone: "Atlantic/Reykjavik" });
    const afterMidnight = DateTime.fromMillis(midnight + 0.2, { zone: "Atlantic/Reykjavik" });
    expect(Interval.fromDateTimes(beforeMidnight, atMidnight).hasSame("day")).toBe(true);
    expect(Interval.fromDateTimes(beforeMidnight, afterMidnight).hasSame("day")).toBe(false);

    // Integer cross-zone intervals still respect the half-open [start, end) boundary
    const s3 = DateTime.utc(2024, 5, 14, 0, 0, 0);
    const e3 = DateTime.fromISO("2024-05-15T00:00:00.000+02:00", { setZone: true });
    expect(Interval.fromDateTimes(s3, e3).hasSame("day")).toBe(true);

    const e4 = DateTime.fromISO("2024-05-15T00:00:00.001+02:00", { setZone: true });
    expect(Interval.fromDateTimes(s3, e4).hasSame("day")).toBe(false);
  });

  test("handles cross-zone fractional pieces produced by Interval#divideEqually(7)", () => {
    // 10ms spanning midnight divided into 7 pieces (~1.428ms each) produces fractional timestamps
    const midnight = Date.UTC(2024, 4, 14, 0, 0, 0);
    const pieces = Interval.fromDateTimes(
      DateTime.fromMillis(midnight, { zone: "UTC" }),
      DateTime.fromMillis(midnight + 10, { zone: "UTC" })
    ).divideEqually(7);

    // Re-wrap the first piece [midnight, midnight + 10/7) across UTC -> Atlantic/Reykjavik:
    // both endpoints lie on May 14 (00:00:00.000..00:00:00.001), never May 13.
    const crossFirst = Interval.fromDateTimes(
      pieces[0].start,
      pieces[0].end.setZone("Atlantic/Reykjavik")
    );
    expect(Number.isInteger(crossFirst.end.ts)).toBe(false);
    expect(crossFirst.hasSame("day")).toBe(true);
    expect(crossFirst.hasSame("hour")).toBe(true);
    expect(crossFirst.hasSame("second")).toBe(true);
    expect(crossFirst.hasSame("millisecond")).toBe(false);

    // A 1ms interval divided into 7 pieces stays within a single millisecond across zones
    const subMsPieces = Interval.fromDateTimes(
      DateTime.fromMillis(midnight, { zone: "UTC" }),
      DateTime.fromMillis(midnight + 1, { zone: "UTC" })
    ).divideEqually(7);
    for (const p of subMsPieces) {
      const crossPiece = Interval.fromDateTimes(p.start, p.end.setZone("Atlantic/Reykjavik"));
      expect(crossPiece.hasSame("millisecond")).toBe(true);
      expect(crossPiece.hasSame("day")).toBe(true);
    }
  });

  test("preserves useLocaleWeeks and start locale on cross-zone divideEqually(7) fractional intervals across DST transition weekends", () => {
    // 1. America/New_York fall-back weekend: Sun 2024-11-03T00:00:00-04:00 (2024-11-03T04:00:00Z),
    //    which is Sun 2024-11-03T15:00:00+11:00 in Australia/Sydney.
    //    Both endpoints lie on Sunday Nov 3; stepping end back across midnight would land on Sat Nov 2.
    const nyDstSunday = DateTime.fromISO("2024-11-03T00:00:00.000-04:00", {
      zone: "America/New_York",
    });
    const nyPieces = Interval.fromDateTimes(nyDstSunday, nyDstSunday.plus(1)).divideEqually(7);
    for (const p of nyPieces.slice(1, 6)) {
      expect(Number.isInteger(p.start.ts)).toBe(false);
      expect(Number.isInteger(p.end.ts)).toBe(false);

      const enStart = p.start.setZone("Australia/Sydney").setLocale("en-US");
      const deEnd = p.end.setZone("America/New_York").setLocale("de-DE");
      const ivEn = Interval.fromDateTimes(enStart, deEnd);
      expect(ivEn.hasSame("week", { useLocaleWeeks: true })).toBe(true);
      expect(ivEn.hasSame("week")).toBe(true);
      expect(ivEn.hasSame("day")).toBe(true);

      const deStart = p.start.setZone("Australia/Sydney").setLocale("de-DE");
      const enEnd = p.end.setZone("America/New_York").setLocale("en-US");
      const ivDe = Interval.fromDateTimes(deStart, enEnd);
      expect(ivDe.hasSame("week", { useLocaleWeeks: true })).toBe(true);
      expect(ivDe.hasSame("week")).toBe(true);
    }

    // 2. Australia/Sydney fall-back weekend: Sun 2024-04-07T00:00:00+11:00 (2024-04-06T13:00:00Z),
    //    which is Sat 2024-04-06T09:00:00-04:00 in America/New_York.
    //    Start is Sat Apr 6 (NY) and end is Sun Apr 7 (Sydney):
    //    - en-US (Sunday-start): different locale weeks -> false (ISO -> true)
    //    - de-DE (Monday-start): same locale week -> true (proving start.loc is respected)
    //    Without fractional boundary handling, stepping end back lands on Sat Apr 6 and breaks en-US.
    const sydDstSunday = DateTime.fromISO("2024-04-07T00:00:00.000+11:00", {
      zone: "Australia/Sydney",
    });
    const sydPieces = Interval.fromDateTimes(sydDstSunday, sydDstSunday.plus(1)).divideEqually(7);
    for (const p of sydPieces.slice(1, 6)) {
      expect(Number.isInteger(p.start.ts)).toBe(false);
      expect(Number.isInteger(p.end.ts)).toBe(false);

      const enStart = p.start.setZone("America/New_York").setLocale("en-US");
      const deEnd = p.end.setZone("Australia/Sydney").setLocale("de-DE");
      const ivEn = Interval.fromDateTimes(enStart, deEnd);
      expect(ivEn.hasSame("day")).toBe(false);
      expect(ivEn.hasSame("week")).toBe(true);
      expect(ivEn.hasSame("week", { useLocaleWeeks: true })).toBe(false);

      const deStart = p.start.setZone("America/New_York").setLocale("de-DE");
      const enEnd = p.end.setZone("Australia/Sydney").setLocale("en-US");
      const ivDe = Interval.fromDateTimes(deStart, enEnd);
      expect(ivDe.hasSame("week")).toBe(true);
      expect(ivDe.hasSame("week", { useLocaleWeeks: true })).toBe(true);
    }
  });
});
