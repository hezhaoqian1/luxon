/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.resetCaches();
  }
}

function expectSameSignOrZero(obj, expectedSign) {
  for (const v of Object.values(obj)) {
    expect(Number.isFinite(v)).toBe(true);
    if (expectedSign > 0) expect(v).toBeGreaterThanOrEqual(0);
    else if (expectedSign < 0) expect(v).toBeLessThanOrEqual(0);
    else expect(v).toBe(0);
  }
}

describe("DateTime#diff DST, month-end, day-skip, and cross-zone edge cases", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("preserves original anchor for fractional diff('days') across spring-forward, fall-back, and sub-minute gaps", () => {
        withFrozenNow(nowTs, () => {
          // Spring-forward gap: 2020-03-07T02:00-05:00 + 1d => 2020-03-08T03:00-04:00 (gap),
          // + 2d => 2020-03-09T02:00-04:00 (23h after cursor, NOT 24h!).
          const nySpringA = DateTime.fromISO("2020-03-07T02:00:00-05:00[America/New_York]", {
            setZone: true,
          });
          const nySpringB = DateTime.fromISO("2020-03-08T15:00:00-04:00[America/New_York]", {
            setZone: true,
          });
          expect(nySpringB.diff(nySpringA, "days").days).toBeCloseTo(1 + 12 / 23, 12);
          expect(nySpringA.diff(nySpringB, "days").days).toBeCloseTo(-(1 + 12 / 23), 12);

          // Fall-back fold: 2020-10-31T01:30-04:00 + 1d => 2020-11-01T01:30-04:00,
          // + 2d => 2020-11-02T01:30-05:00 (25h after cursor); 13h elapsed => 1 + 13/25 = 1.52
          const nyFallA = DateTime.fromISO("2020-10-31T01:30:00-04:00[America/New_York]", {
            setZone: true,
          });
          const nyFallB = DateTime.fromISO("2020-11-01T13:30:00-05:00[America/New_York]", {
            setZone: true,
          });
          expect(nyFallB.diff(nyFallA, "days").days).toBeCloseTo(1 + 13 / 25, 12);
          expect(nyFallA.diff(nyFallB, "days").days).toBeCloseTo(-(1 + 13 / 25), 12);

          // Historical sub-minute spring-forward gap (America/Sao_Paulo 1914-01-01, 6m28s = 388s gap)
          const spA = DateTime.fromMillis(-1767300812000, { zone: "America/Sao_Paulo" });
          const spB = DateTime.fromMillis(-1767171212000, { zone: "America/Sao_Paulo" });
          expect(spB.diff(spA, "days").days).toBeCloseTo(1 + (12 * 3600) / (24 * 3600 - 388), 12);
        });
      });

      test("diff('months') and diff('years') remain monotonic across month-ends and leap days in UTC and IANA zones", () => {
        withFrozenNow(nowTs, () => {
          // Pure UTC leap year: Jan 31 -> Feb 29 23:59:59 < Mar 1 00:00:00
          const utcJan31 = DateTime.utc(2024, 1, 31, 12, 0, 0);
          const utcFeb29End = DateTime.utc(2024, 2, 29, 23, 59, 59);
          const utcMar1Start = DateTime.utc(2024, 3, 1, 0, 0, 0);

          const m1 = utcFeb29End.diff(utcJan31, "months").months;
          const m2 = utcMar1Start.diff(utcJan31, "months").months;
          expect(m1).toBeCloseTo(1 + (11 * 3600 + 59 * 60 + 59) / (31 * 86400), 12);
          expect(m2).toBeCloseTo(1 + (12 * 3600) / (31 * 86400), 12);
          expect(m2).toBeGreaterThan(m1);

          // Pure UTC non-leap year: Jan 31 -> Feb 28 23:59:59 < Mar 1 00:00:00
          const utc2023Jan31 = DateTime.utc(2023, 1, 31, 12, 0, 0);
          const utc2023Feb28End = DateTime.utc(2023, 2, 28, 23, 59, 59);
          const utc2023Mar1Start = DateTime.utc(2023, 3, 1, 0, 0, 0);
          expect(utc2023Mar1Start.diff(utc2023Jan31, "months").months).toBeGreaterThan(
            utc2023Feb28End.diff(utc2023Jan31, "months").months
          );

          // Pure UTC leap-day years monotonicity: 2024-02-29 -> 2025-02-28 23:59:59 < 2025-03-01 00:00:00
          const leapA = DateTime.utc(2024, 2, 29, 12, 0, 0);
          const leapB1 = DateTime.utc(2025, 2, 28, 23, 59, 59);
          const leapB2 = DateTime.utc(2025, 3, 1, 0, 0, 0);
          expect(leapB2.diff(leapA, "years").years).toBeGreaterThan(
            leapB1.diff(leapA, "years").years
          );

          // IANA sweep across Feb 28 -> Mar 1 in America/New_York
          const nyJan31 = DateTime.fromISO("2024-01-31T12:00:00[America/New_York]", {
            setZone: true,
          });
          const targets = [
            "2024-02-28T12:00:00",
            "2024-02-29T00:00:00",
            "2024-02-29T12:00:00",
            "2024-02-29T23:59:59",
            "2024-03-01T00:00:00",
            "2024-03-01T12:00:00",
          ].map((s) => DateTime.fromISO(`${s}[America/New_York]`, { setZone: true }));
          for (let i = 1; i < targets.length; i++) {
            expect(targets[i].diff(nyJan31, "months").months).toBeGreaterThan(
              targets[i - 1].diff(nyJan31, "months").months
            );
          }

          // Documented B2 preserved: Jan 31 -> Feb 28 is still { months: 1, days: 0 }
          const feb28 = DateTime.utc(2023, 2, 28, 12, 0, 0);
          const b2Diff = feb28.diff(utc2023Jan31, ["months", "days"]);
          expect(b2Diff.toObject()).toEqual({ months: 1, days: 0 });
          expect(utc2023Jan31.plus(b2Diff).toMillis()).toBe(feb28.toMillis());
        });
      });

      test("does not produce mixed-sign negative components on 00:01 AM discontinuous fall-back transitions", () => {
        withFrozenNow(nowTs, () => {
          // America/Moncton day boundary: 2006-10-29T00:00:59-03:00 -> 2006-10-28T23:01:01-04:00 (2s later)
          const monctonA = DateTime.fromMillis(1162090859000, { zone: "America/Moncton" });
          const monctonB = DateTime.fromMillis(1162090861000, { zone: "America/Moncton" });
          const dayUnits = ["days", "hours", "minutes", "seconds", "milliseconds"];

          const fwd = monctonB.diff(monctonA, dayUnits);
          expect(fwd.toObject()).toEqual({
            days: 0,
            hours: 0,
            minutes: 0,
            seconds: 2,
            milliseconds: 0,
          });
          expect(monctonA.diff(monctonB, dayUnits).toObject()).toEqual({
            days: 0,
            hours: 0,
            minutes: 0,
            seconds: -2,
            milliseconds: 0,
          });
          expect(monctonA.plus(fwd).toMillis()).toBe(monctonB.toMillis());

          // America/St_Johns month boundary: 2009-11-01T00:00:59-02:30 -> 2009-10-31T23:01:01-03:30 (2s later)
          const stJohnsA = DateTime.fromMillis(Date.UTC(2009, 10, 1, 2, 30, 59), {
            zone: "America/St_Johns",
          });
          const stJohnsB = DateTime.fromMillis(Date.UTC(2009, 10, 1, 2, 31, 1), {
            zone: "America/St_Johns",
          });
          const monthUnits = ["months", "days", "hours", "minutes", "seconds", "milliseconds"];
          const stFwd = stJohnsB.diff(stJohnsA, monthUnits);
          expect(stFwd.toObject()).toEqual({
            months: 0,
            days: 0,
            hours: 0,
            minutes: 0,
            seconds: 2,
            milliseconds: 0,
          });
          expect(stJohnsA.plus(stFwd).toMillis()).toBe(stJohnsB.toMillis());

          // America/Creston year boundary (1943/1944): 1944-01-01T00:00:59-06:00 -> 1943-12-31T23:01:01-07:00 (2s later)
          const crestonA = DateTime.fromMillis(-820519141000, { zone: "America/Creston" });
          const crestonB = DateTime.fromMillis(-820519139000, { zone: "America/Creston" });
          const yearUnits = [
            "years",
            "months",
            "days",
            "hours",
            "minutes",
            "seconds",
            "milliseconds",
          ];
          const crFwd = crestonB.diff(crestonA, yearUnits);
          expect(crFwd.toObject()).toEqual({
            years: 0,
            months: 0,
            days: 0,
            hours: 0,
            minutes: 0,
            seconds: 2,
            milliseconds: 0,
          });
          expect(crestonA.diff(crestonB, yearUnits).toObject()).toEqual({
            years: 0,
            months: 0,
            days: 0,
            hours: 0,
            minutes: 0,
            seconds: -2,
            milliseconds: 0,
          });
          expect(crestonA.plus(crFwd).toMillis()).toBe(crestonB.toMillis());
        });
      });

      test("cross-zone diff handles extreme 25h/26h offset spans and same-instant New Year's Eve cleanly", () => {
        withFrozenNow(nowTs, () => {
          const allUnits = [
            "years",
            "months",
            "days",
            "hours",
            "minutes",
            "seconds",
            "milliseconds",
          ];
          const dayUnits = ["days", "hours", "minutes", "seconds", "milliseconds"];

          // Modern NYE same-instant across America/New_York (-05:00, Dec 31) and Asia/Tokyo (+09:00, Jan 1)
          const ny = DateTime.utc(2024, 12, 31, 22, 0).setZone("America/New_York");
          const tyo = ny.setZone("Asia/Tokyo");
          expectSameSignOrZero(ny.diff(tyo, allUnits).toObject(), 0);
          expectSameSignOrZero(tyo.diff(ny, allUnits).toObject(), 0);

          // Pacific/Kiritimati (+14:00) vs Pacific/Niue (-11:00) => 25h offset span
          // Etc/GMT-14 (+14:00) vs Etc/GMT+12 (-12:00) => 26h offset span
          const pairs = [
            ["Pacific/Kiritimati", "Pacific/Niue"],
            ["Pacific/Niue", "Pacific/Kiritimati"],
            ["Etc/GMT-14", "Etc/GMT+12"],
            ["Etc/GMT+12", "Etc/GMT-14"],
          ];
          const baseTs = Date.UTC(2024, 2, 10, 6, 0, 0);

          for (const [tzA, tzB] of pairs) {
            const sameA = DateTime.fromMillis(baseTs, { zone: tzA });
            const sameB = DateTime.fromMillis(baseTs, { zone: tzB });
            expectSameSignOrZero(sameB.diff(sameA, allUnits).toObject(), 0);

            // Exact +24h => { days: 1, hours: 0, ... }, NOT { days: 0, hours: 24 }
            const plus24B = DateTime.fromMillis(baseTs + 24 * 3600_000, { zone: tzB });
            expect(plus24B.diff(sameA, dayUnits).toObject()).toEqual({
              days: 1,
              hours: 0,
              minutes: 0,
              seconds: 0,
              milliseconds: 0,
            });

            // Sweep across 1h..48h: always non-negative components with hours < 24
            for (const deltaH of [1, 6, 12, 23, 24, 25, 26, 36, 48]) {
              const laterB = DateTime.fromMillis(baseTs + deltaH * 3600_000, { zone: tzB });
              const fwdObj = laterB.diff(sameA, dayUnits).toObject();
              expectSameSignOrZero(fwdObj, 1);
              expect(fwdObj.hours).toBeLessThan(24);

              const revObj = sameA.diff(laterB, dayUnits).toObject();
              expectSameSignOrZero(revObj, -1);
              expect(revObj.hours).toBeGreaterThan(-24);
            }
          }
        });
      });

      test("handles America/Havana midnight DST and Pacific/Apia 24h dateline skip accurately", () => {
        withFrozenNow(nowTs, () => {
          // America/Havana midnight fall-back fold (2020-11-01 00:00 -04:00 -> -05:00)
          const fold1 = DateTime.fromISO("2020-11-01T00:30:00-04:00[America/Havana]", {
            setZone: true,
          });
          const fold2 = DateTime.fromISO("2020-11-01T00:30:00-05:00[America/Havana]", {
            setZone: true,
          });
          const foldDiff = fold2.diff(fold1, ["days", "hours", "minutes"]);
          expect(foldDiff.toObject()).toEqual({ days: 0, hours: 1, minutes: 0 });
          expect(fold1.plus(foldDiff).toMillis()).toBe(fold2.toMillis());

          // America/Havana midnight spring-forward gap (2020-03-08 00:00 -> 01:00)
          const gapA = DateTime.fromISO("2020-03-07T00:30:00-05:00[America/Havana]", {
            setZone: true,
          });
          const gapB = DateTime.fromISO("2020-03-08T13:30:00-04:00[America/Havana]", {
            setZone: true,
          });
          expect(gapB.diff(gapA, "days").days).toBeCloseTo(1 + 12 / 23, 12);

          // Pacific/Apia 24h day-skip: 2011-12-29T23:59:59-10:00 -> 2011-12-31T00:00:01+14:00 (2s apart)
          const apiaBefore = DateTime.fromISO("2011-12-29T23:59:59-10:00[Pacific/Apia]", {
            setZone: true,
          });
          const apiaAfter = DateTime.fromISO("2011-12-31T00:00:01+14:00[Pacific/Apia]", {
            setZone: true,
          });
          const apiaMulti = apiaAfter.diff(apiaBefore, [
            "days",
            "hours",
            "minutes",
            "seconds",
            "milliseconds",
          ]);
          expect(apiaMulti.toObject()).toEqual({
            days: 0,
            hours: 0,
            minutes: 0,
            seconds: 2,
            milliseconds: 0,
          });
          expect(apiaBefore.plus(apiaMulti).toMillis()).toBe(apiaAfter.toMillis());

          // Pacific/Apia noon-to-noon across skipped 2011-12-30 (24 elapsed hours, 2 calendar days)
          const apiaNoon1 = DateTime.fromISO("2011-12-29T12:00:00-10:00[Pacific/Apia]", {
            setZone: true,
          });
          const apiaNoon2 = DateTime.fromISO("2011-12-31T12:00:00+14:00[Pacific/Apia]", {
            setZone: true,
          });
          expect(apiaNoon2.diff(apiaNoon1, "days").days).toBe(2);
          expect(apiaNoon2.diff(apiaNoon1, ["days", "hours"]).toObject()).toEqual({
            days: 2,
            hours: 0,
          });

          // Antarctica/Casey 3h cross-midnight fall-back fold: under-step probe + B3 maximality
          const caseyA = DateTime.fromISO("2010-03-04T00:30:00+11:00[Antarctica/Casey]", {
            setZone: true,
          });
          const caseyB = DateTime.fromISO("2010-03-04T23:00:00+08:00[Antarctica/Casey]", {
            setZone: true,
          });
          const caseyDiff = caseyB.diff(caseyA, ["days", "hours", "minutes"]);
          expect(caseyDiff.toObject()).toEqual({ days: 1, hours: 1, minutes: 30 });
          expect(caseyA.plus(caseyDiff).equals(caseyB)).toBe(true);
        });
      });

      test("handles empty units, MAX_DATE boundary without NaN, conversionAccuracy, and invalid DateTimes", () => {
        withFrozenNow(nowTs, () => {
          const a = DateTime.utc(2024, 1, 1);
          const b = DateTime.utc(2024, 1, 2);

          // Empty units array returns valid empty Duration {}
          const emptyDur = b.diff(a, []);
          expect(emptyDur.isValid).toBe(true);
          expect(emptyDur.toObject()).toEqual({});

          // Near JS Date MAX_DATE (8,640,000,000,000,000 ms): must not emit NaN
          const MAX_MS = 8_640_000_000_000_000;
          const maxDt = DateTime.fromMillis(MAX_MS, { zone: "utc" });
          const maxMinus3d = DateTime.fromMillis(MAX_MS - 3 * 86_400_000, { zone: "utc" });
          const maxMinus12h = DateTime.fromMillis(MAX_MS - 12 * 3_600_000, { zone: "utc" });

          expect(maxDt.diff(maxMinus3d, "days").toObject()).toEqual({ days: 3 });
          expect(maxDt.diff(maxMinus12h, ["days", "hours"]).toObject()).toEqual({
            days: 0,
            hours: 12,
          });
          const maxFracDays = maxDt.diff(maxMinus12h, "days");
          expect(maxFracDays.isValid).toBe(true);
          expect(Number.isFinite(maxFracDays.days)).toBe(true);
          expect(maxFracDays.days).toBeGreaterThanOrEqual(0);
          expect(maxFracDays.days).toBeLessThanOrEqual(1);

          // Cross-zone MAX_DATE boundary: UTC+2 -> UTC (-26h) must yield { days: 1, hours: 2 } without throwing
          const maxCrossA = DateTime.fromMillis(MAX_MS - 26 * 3_600_000, { zone: "UTC+2" });
          const maxCrossB = DateTime.fromMillis(MAX_MS, { zone: "UTC" });
          expect(maxCrossB.diff(maxCrossA, ["days", "hours"]).toObject()).toEqual({
            days: 1,
            hours: 2,
          });

          // conversionAccuracy passthrough
          const longterm = b.diff(a, ["months", "days"], { conversionAccuracy: "longterm" });
          expect(longterm.conversionAccuracy).toBe("longterm");
          expect(longterm.toObject()).toEqual({ months: 0, days: 1 });

          const casual = b.diff(a, ["months", "days"], { conversionAccuracy: "casual" });
          expect(casual.conversionAccuracy).toBe("casual");

          // Invalid DateTimes preserve invalidity
          const invalid = DateTime.invalid("bad");
          expect(invalid.diff(a, ["days", "hours"]).isValid).toBe(false);
          expect(a.diff(invalid, ["days", "hours"]).isValid).toBe(false);
        });
      });
    });
  }
});
