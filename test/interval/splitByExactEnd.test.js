/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Duration, Interval, Settings } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, Interval, Settings } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
${body}
`;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldThrow = Settings.throwOnInvalid;
  const oldDefaultZone = Settings.defaultZone;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.throwOnInvalid = oldThrow;
    Settings.defaultZone = oldDefaultZone;
    Settings.resetCaches();
  }
}

function assertExactPartitionWithEndpoints(iv, chunks, expectedCount) {
  expect(chunks.length).toBe(expectedCount);
  expect(chunks[0].start.equals(iv.start)).toBe(true);
  expect(chunks[0].start).toBe(iv.start);
  const last = chunks[chunks.length - 1];
  expect(last.end.equals(iv.end)).toBe(true);
  expect(last.end.zoneName).toBe(iv.end.zoneName);
  expect(last.end.offset).toBe(iv.end.offset);
  expect(last.end.toISO()).toBe(iv.end.toISO());
  expect(last.end.locale).toBe(iv.end.locale);
  expect(last.end.outputCalendar).toBe(iv.end.outputCalendar);
  expect(last.end.numberingSystem).toBe(iv.end.numberingSystem);
  expect(last.end).toBe(iv.end);

  for (let i = 0; i < chunks.length; i++) {
    expect(chunks[i].isValid).toBe(true);
    expect(chunks[i].isEmpty()).toBe(false);
    expect(chunks[i].start.toMillis()).toBeLessThan(chunks[i].end.toMillis());
    if (i > 0) {
      expect(chunks[i - 1].end.toMillis()).toBe(chunks[i].start.toMillis());
      expect(chunks[i].start.zone.equals(iv.start.zone)).toBe(true);
      expect(chunks[i].start.locale).toBe(iv.start.locale);
      expect(chunks[i].start.outputCalendar).toBe(iv.start.outputCalendar);
      expect(chunks[i].start.numberingSystem).toBe(iv.start.numberingSystem);
    }
    if (i < chunks.length - 1) {
      expect(chunks[i].end.zone.equals(iv.start.zone)).toBe(true);
      expect(chunks[i].end.locale).toBe(iv.start.locale);
      expect(chunks[i].end.outputCalendar).toBe(iv.start.outputCalendar);
      expect(chunks[i].end.numberingSystem).toBe(iv.start.numberingSystem);
    }
  }

  const merged = Interval.merge(chunks);
  expect(merged.length).toBe(1);
  expect(merged[0].equals(iv)).toBe(true);
  expect(merged[0].start).toBe(iv.start);
  expect(merged[0].end).toBe(iv.end);
}

describe("Interval#splitBy preserves exact terminal endpoint when step lands on end", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("preserves numeric-offset end across DST fall-back and spring-forward for even and inexact steps", () => {
        withFrozenNow(nowTs, () => {
          const cases = [
            {
              name: "Australia/Sydney fall-back (+11:00 -> +10:00, 180m)",
              iso: "2026-04-05T01:00:00+11:00/2026-04-05T03:00:00+10:00",
              expectedEndISO: "2026-04-05T03:00:00.000+10:00",
              steps: [
                [{ hours: 1 }, 3],
                [{ hours: 3 }, 1],
                [{ hours: 2 }, 2],
                [{ minutes: 50 }, 4],
              ],
            },
            {
              name: "Australia/Sydney spring-forward (+10:00 -> +11:00, 120m)",
              iso: "2026-10-04T01:00:00+10:00/2026-10-04T04:00:00+11:00",
              expectedEndISO: "2026-10-04T04:00:00.000+11:00",
              steps: [
                [{ hours: 1 }, 2],
                [{ hours: 2 }, 1],
                [{ minutes: 45 }, 3],
              ],
            },
            {
              name: "Australia/Lord_Howe 30m fall-back (+11:00 -> +10:30, 120m)",
              iso: "2026-04-05T01:00:00+11:00/2026-04-05T02:30:00+10:30",
              expectedEndISO: "2026-04-05T02:30:00.000+10:30",
              steps: [
                [{ minutes: 30 }, 4],
                [{ hours: 1 }, 2],
                [{ hours: 2 }, 1],
                [{ minutes: 50 }, 3],
              ],
            },
            {
              name: "Australia/Lord_Howe 30m spring-forward (+10:30 -> +11:00, 90m)",
              iso: "2026-10-04T01:00:00+10:30/2026-10-04T03:00:00+11:00",
              expectedEndISO: "2026-10-04T03:00:00.000+11:00",
              steps: [
                [{ minutes: 30 }, 3],
                [{ minutes: 45 }, 2],
                [{ minutes: 90 }, 1],
                [{ hours: 1 }, 2],
              ],
            },
            {
              name: "Pacific/Chatham :45 fall-back (+13:45 -> +12:45, 180m)",
              iso: "2026-04-05T02:00:00+13:45/2026-04-05T04:00:00+12:45",
              expectedEndISO: "2026-04-05T04:00:00.000+12:45",
              steps: [
                [{ minutes: 45 }, 4],
                [{ hours: 1 }, 3],
                [{ hours: 3 }, 1],
                [{ hours: 2 }, 2],
              ],
            },
            {
              name: "Pacific/Chatham :45 spring-forward (+12:45 -> +13:45, 60m)",
              iso: "2026-09-27T02:00:00+12:45/2026-09-27T04:00:00+13:45",
              expectedEndISO: "2026-09-27T04:00:00.000+13:45",
              steps: [
                [{ minutes: 30 }, 2],
                [{ hours: 1 }, 1],
                [{ minutes: 45 }, 2],
              ],
            },
            {
              name: "America/Santiago midnight fall-back (-03:00 -> -04:00, 240m)",
              iso: "2026-04-04T22:00:00-03:00/2026-04-05T01:00:00-04:00",
              expectedEndISO: "2026-04-05T01:00:00.000-04:00",
              steps: [
                [{ hours: 1 }, 4],
                [{ hours: 2 }, 2],
                [{ hours: 4 }, 1],
                [{ hours: 3 }, 2],
              ],
            },
            {
              name: "America/Santiago midnight spring-forward (-04:00 -> -03:00, 120m)",
              iso: "2026-09-05T23:00:00-04:00/2026-09-06T02:00:00-03:00",
              expectedEndISO: "2026-09-06T02:00:00.000-03:00",
              steps: [
                [{ hours: 1 }, 2],
                [{ hours: 2 }, 1],
                [{ minutes: 50 }, 3],
              ],
            },
          ];

          for (const tc of cases) {
            const iv = Interval.fromISO(tc.iso, { setZone: true });
            expect(iv.isValid).toBe(true);
            for (const [step, expectedCount] of tc.steps) {
              const chunks = iv.splitBy(step);
              assertExactPartitionWithEndpoints(iv, chunks, expectedCount);
              expect(chunks[chunks.length - 1].end.toISO()).toBe(tc.expectedEndISO);
            }
          }
        });
      });

      test("preserves terminal IANA zone, offset, and locale on cross-zone intervals (Australia/Sydney -> America/Santiago)", () => {
        withFrozenNow(nowTs, () => {
          const start = DateTime.fromISO("2026-04-04T12:00:00", {
            zone: "Australia/Sydney",
            locale: "en-AU",
          });
          const end = start.plus({ hours: 37 }).setZone("America/Santiago").setLocale("es-CL");
          const iv = Interval.fromDateTimes(start, end);

          // Exact single-step (37h)
          const single = iv.splitBy({ hours: 37 });
          assertExactPartitionWithEndpoints(iv, single, 1);

          // Exact multi-step (1h across both Sydney and Santiago April DST fall-backs)
          const hourly = iv.splitBy({ hours: 1 });
          assertExactPartitionWithEndpoints(iv, hourly, 37);
          for (let i = 0; i < hourly.length - 1; i++) {
            expect(hourly[i].start.zoneName).toBe("Australia/Sydney");
            expect(hourly[i].end.zoneName).toBe("Australia/Sydney");
            expect(hourly[i].end.locale).toBe("en-AU");
          }
          expect(hourly[36].start.zoneName).toBe("Australia/Sydney");
          expect(hourly[36].end.zoneName).toBe("America/Santiago");
          expect(hourly[36].end.locale).toBe("es-CL");
          expect(hourly[36].end.offset).toBe(end.offset);

          // Inexact step (10h)
          const tenHourly = iv.splitBy({ hours: 10 });
          assertExactPartitionWithEndpoints(iv, tenHourly, 4);
        });
      });

      test("preserves terminal endpoint for exact calendar-unit hits (days, months, years) and mixed-sign steps", () => {
        withFrozenNow(nowTs, () => {
          // Cross-zone exact { days: 1 } crossing Sydney's 25-hour fall-back day
          const dayStart = DateTime.fromISO("2026-04-04T12:00:00", { zone: "Australia/Sydney" });
          const dayEnd = dayStart.plus({ days: 3 }).setZone("America/Santiago");
          const dayIv = Interval.fromDateTimes(dayStart, dayEnd);
          assertExactPartitionWithEndpoints(dayIv, dayIv.splitBy({ days: 1 }), 3);

          // Cross-zone exact { months: 1 } across month-end clamping and DST
          const monthStart = DateTime.fromISO("2026-01-31T10:00:00", { zone: "Australia/Sydney" });
          const monthEnd = monthStart.plus({ months: 3 }).setZone("America/Santiago");
          const monthIv = Interval.fromDateTimes(monthStart, monthEnd);
          assertExactPartitionWithEndpoints(monthIv, monthIv.splitBy({ months: 1 }), 3);

          // Cross-zone exact { years: 1 } starting on leap day
          const yearStart = DateTime.fromISO("2024-02-29T08:00:00", { zone: "Australia/Sydney" });
          const yearEnd = yearStart.plus({ years: 2 }).setZone("America/Santiago");
          const yearIv = Interval.fromDateTimes(yearStart, yearEnd);
          assertExactPartitionWithEndpoints(yearIv, yearIv.splitBy({ years: 1 }), 2);

          // Numeric-offset DST exact { days: 1 } (48h = 2 fixed-offset days)
          const fixedDayIv = Interval.fromISO(
            "2026-04-04T12:00:00+11:00/2026-04-06T11:00:00+10:00",
            { setZone: true }
          );
          assertExactPartitionWithEndpoints(fixedDayIv, fixedDayIv.splitBy({ days: 1 }), 2);

          // Numeric-offset DST exact { months: 1 } (2 fixed-offset months)
          const fixedMonthIv = Interval.fromISO(
            "2026-03-15T12:00:00+11:00/2026-05-15T11:00:00+10:00",
            { setZone: true }
          );
          assertExactPartitionWithEndpoints(fixedMonthIv, fixedMonthIv.splitBy({ months: 1 }), 2);

          // Numeric-offset DST exact { years: 1 } (1 fixed-offset year)
          const fixedYearIv = Interval.fromISO(
            "2025-04-05T01:00:00+11:00/2026-04-05T00:00:00+10:00",
            { setZone: true }
          );
          assertExactPartitionWithEndpoints(fixedYearIv, fixedYearIv.splitBy({ years: 1 }), 1);

          // Mixed-sign positive-net duration exact hit on numeric-offset DST fall-back (3 x 1h)
          const mixedIv = Interval.fromISO("2026-04-05T01:00:00+11:00/2026-04-05T03:00:00+10:00", {
            setZone: true,
          });
          assertExactPartitionWithEndpoints(mixedIv, mixedIv.splitBy({ days: 1, hours: -23 }), 3);
        });
      });

      test("preserves endpoint locale, outputCalendar, and numberingSystem with equals parity against divideEqually and splitAt", () => {
        withFrozenNow(nowTs, () => {
          const sameZoneStart = DateTime.fromISO("2026-06-10T08:00:00Z", {
            zone: "utc",
            locale: "en-US",
            outputCalendar: "iso8601",
            numberingSystem: "latn",
          });
          const sameZoneEnd = DateTime.fromISO("2026-06-10T12:00:00Z", {
            zone: "utc",
            locale: "ar-EG",
            outputCalendar: "islamic-umalqura",
            numberingSystem: "arab",
          });
          const iv = Interval.fromDateTimes(sameZoneStart, sameZoneEnd);

          const byHour = iv.splitBy({ hours: 1 });
          assertExactPartitionWithEndpoints(iv, byHour, 4);
          assertExactPartitionWithEndpoints(iv, iv.splitBy({ hours: 4 }), 1);
          assertExactPartitionWithEndpoints(iv, iv.splitBy({ hours: 3 }), 2);

          const equalParts = iv.divideEqually(4);
          const atParts = iv.splitAt(
            sameZoneStart.plus({ hours: 1 }),
            sameZoneStart.plus({ hours: 2 }),
            sameZoneStart.plus({ hours: 3 })
          );
          expect(equalParts.length).toBe(4);
          expect(atParts.length).toBe(4);
          for (let i = 0; i < 4; i++) {
            expect(byHour[i].equals(equalParts[i])).toBe(true);
            expect(byHour[i].equals(atParts[i])).toBe(true);
          }

          // Cross-zone + distinct locale/calendar/numberingSystem parity
          const crossStart = DateTime.fromISO("2026-06-10T08:00:00", {
            zone: "Australia/Sydney",
            locale: "fr-FR",
            outputCalendar: "gregory",
            numberingSystem: "latn",
          });
          const crossEnd = crossStart.plus({ hours: 4 }).setZone("Pacific/Chatham").reconfigure({
            locale: "ja-JP",
            outputCalendar: "japanese",
            numberingSystem: "hanidec",
          });
          const crossIv = Interval.fromDateTimes(crossStart, crossEnd);
          const crossByHour = crossIv.splitBy({ hours: 1 });
          const crossEqual = crossIv.divideEqually(4);
          const crossAt = crossIv.splitAt(
            crossStart.plus({ hours: 1 }),
            crossStart.plus({ hours: 2 }),
            crossStart.plus({ hours: 3 })
          );
          assertExactPartitionWithEndpoints(crossIv, crossByHour, 4);
          for (let i = 0; i < 4; i++) {
            expect(crossByHour[i].equals(crossEqual[i])).toBe(true);
            expect(crossByHour[i].equals(crossAt[i])).toBe(true);
          }
        });
      });

      test("preserves snapshot SystemZone offset on terminal slice after live process.env.TZ switch", () => {
        runTzSubprocess(`
const hadTz = Object.prototype.hasOwnProperty.call(process.env, "TZ");
const origTz = process.env.TZ;
const origNow = Settings.now;
const origDefaultZone = Settings.defaultZone;
try {
  Settings.now = () => ${nowTs};
  Settings.defaultZone = "system";
  Settings.resetCaches();

  process.env.TZ = "Australia/Lord_Howe";
  Settings.resetCaches();
  const startTs = Date.UTC(2026, 6, 1, 0, 0, 0);
  const endTs = Date.UTC(2026, 6, 1, 4, 0, 0);
  const start = DateTime.fromMillis(startTs);
  const end = DateTime.fromMillis(endTs);
  assert.strictEqual(start.offset, 630);
  assert.strictEqual(end.offset, 630);
  const iv = Interval.fromDateTimes(start, end);

  process.env.TZ = "America/Santiago";
  Settings.resetCaches();
  assert.strictEqual(DateTime.fromMillis(endTs).offset, -240);

  // Even divisor ({ hours: 2 })
  const evenParts = iv.splitBy({ hours: 2 });
  assert.strictEqual(evenParts.length, 2);
  assert.strictEqual(evenParts[0].start, iv.start);
  assert.strictEqual(evenParts[0].start.offset, 630);
  assert.strictEqual(evenParts[0].end.offset, -240);
  assert.strictEqual(evenParts[1].start.offset, -240);
  assert.strictEqual(evenParts[1].end.offset, 630);
  assert.strictEqual(evenParts[1].end.toISO(), end.toISO());
  assert.strictEqual(evenParts[1].end, iv.end);
  const mergedEven = Interval.merge(evenParts);
  assert.strictEqual(mergedEven.length, 1);
  assert.strictEqual(mergedEven[0].equals(iv), true);
  assert.strictEqual(mergedEven[0].start.offset, 630);
  assert.strictEqual(mergedEven[0].end.offset, 630);

  // Exact full span ({ hours: 4 })
  const fullParts = iv.splitBy({ hours: 4 });
  assert.strictEqual(fullParts.length, 1);
  assert.strictEqual(fullParts[0].start, iv.start);
  assert.strictEqual(fullParts[0].start.offset, 630);
  assert.strictEqual(fullParts[0].end.offset, 630);
  assert.strictEqual(fullParts[0].end.toISO(), end.toISO());
  assert.strictEqual(fullParts[0].end, iv.end);
  assert.strictEqual(fullParts[0].equals(iv), true);

  // Inexact step ({ hours: 3 })
  const oddParts = iv.splitBy({ hours: 3 });
  assert.strictEqual(oddParts.length, 2);
  assert.strictEqual(oddParts[0].start.offset, 630);
  assert.strictEqual(oddParts[0].end.offset, -240);
  assert.strictEqual(oddParts[1].end.offset, 630);
  assert.strictEqual(oddParts[1].end, iv.end);

  // Distinct snapshot SystemZone offsets on start (Lord_Howe +630) and end (Chatham +765)
  process.env.TZ = "Pacific/Chatham";
  Settings.resetCaches();
  const chathamEnd = DateTime.fromMillis(endTs);
  assert.strictEqual(chathamEnd.offset, 765);
  const mixedSnapIv = Interval.fromDateTimes(start, chathamEnd);

  process.env.TZ = "America/Santiago";
  Settings.resetCaches();
  const mixedSnapParts = mixedSnapIv.splitBy({ hours: 2 });
  assert.strictEqual(mixedSnapParts.length, 2);
  assert.strictEqual(mixedSnapParts[0].start.offset, 630);
  assert.strictEqual(mixedSnapParts[1].end.offset, 765);
  assert.strictEqual(mixedSnapParts[1].end, chathamEnd);
} finally {
  if (hadTz) {
    process.env.TZ = origTz;
  } else {
    delete process.env.TZ;
  }
  Settings.now = origNow;
  Settings.defaultZone = origDefaultZone;
  Settings.resetCaches();
}
`);
      });

      test("handles same-zone DST fall-back fold, empty cross-zone intervals, invalid durations, and +MAX_DATE bounds", () => {
        withFrozenNow(nowTs, () => {
          // Same-zone Australia/Sydney fall-back fold (02:00+11:00 repeated as 02:00+10:00)
          const foldStart = DateTime.fromISO("2026-04-05T01:00:00+11:00", {
            zone: "Australia/Sydney",
          });
          const firstTwo = DateTime.fromISO("2026-04-05T02:00:00+11:00", {
            zone: "Australia/Sydney",
          });
          const secondTwo = DateTime.fromISO("2026-04-05T02:00:00+10:00", {
            zone: "Australia/Sydney",
          });
          const afterFold = DateTime.fromISO("2026-04-05T03:00:00+10:00", {
            zone: "Australia/Sydney",
          });

          const toFirstTwo = Interval.fromDateTimes(foldStart, firstTwo);
          const toFirstTwoParts = toFirstTwo.splitBy({ hours: 1 });
          assertExactPartitionWithEndpoints(toFirstTwo, toFirstTwoParts, 1);
          expect(toFirstTwoParts[0].end.offset).toBe(660);

          const toSecondTwo = Interval.fromDateTimes(foldStart, secondTwo);
          const toSecondTwoParts = toSecondTwo.splitBy({ hours: 1 });
          assertExactPartitionWithEndpoints(toSecondTwo, toSecondTwoParts, 2);
          expect(toSecondTwoParts[0].end.offset).toBe(660);
          expect(toSecondTwoParts[1].end.offset).toBe(600);

          const acrossFold = Interval.fromDateTimes(foldStart, afterFold);
          const acrossFoldParts = acrossFold.splitBy({ hours: 1 });
          assertExactPartitionWithEndpoints(acrossFold, acrossFoldParts, 3);
          expect(acrossFoldParts.map((c) => c.toISO())).toEqual([
            "2026-04-05T01:00:00.000+11:00/2026-04-05T02:00:00.000+11:00",
            "2026-04-05T02:00:00.000+11:00/2026-04-05T02:00:00.000+10:00",
            "2026-04-05T02:00:00.000+10:00/2026-04-05T03:00:00.000+10:00",
          ]);

          // Zero-length intervals with identical timestamp across different zone/offset/locale
          const instant = DateTime.fromISO("2026-04-05T01:00:00+11:00", {
            zone: "Australia/Sydney",
            locale: "en-US",
          });
          const sameInstantOtherZone = instant.setZone("America/Santiago").setLocale("fr-FR");
          const emptyCross = Interval.fromDateTimes(instant, sameInstantOtherZone);
          expect(emptyCross.isEmpty()).toBe(true);
          expect(emptyCross.splitBy({ hours: 1 })).toEqual([]);

          const emptyFixedOffset = Interval.fromISO(
            "2026-04-05T01:00:00+11:00/2026-04-05T00:00:00+10:00",
            { setZone: true }
          );
          expect(emptyFixedOffset.isEmpty()).toBe(true);
          expect(emptyFixedOffset.splitBy({ minutes: 30 })).toEqual([]);

          // Non-positive, non-finite, and invalid durations
          expect(acrossFold.splitBy({ milliseconds: 0 })).toEqual([]);
          expect(acrossFold.splitBy({ hours: -1 })).toEqual([]);
          expect(acrossFold.splitBy(Duration.invalid("bad"))).toEqual([]);
          expect(acrossFold.splitBy(Duration.fromObject({ years: 1e308 }))).toEqual([]);

          // Exact hit and overflow clamp at +MAX_DATE with cross-zone endpoint (both throwOnInvalid modes)
          const MAX_DATE = 8.64e15;
          const HOUR_MS = 3600 * 1000;
          for (const throwFlag of [false, true]) {
            Settings.throwOnInvalid = throwFlag;
            const nearMaxStart = DateTime.fromMillis(MAX_DATE - HOUR_MS, { zone: "utc" });
            const maxEnd = DateTime.fromMillis(MAX_DATE, { zone: "UTC-4", locale: "es-CL" });
            const maxIv = Interval.fromDateTimes(nearMaxStart, maxEnd);

            assertExactPartitionWithEndpoints(maxIv, maxIv.splitBy({ hours: 1 }), 1);
            assertExactPartitionWithEndpoints(maxIv, maxIv.splitBy({ minutes: 30 }), 2);
            assertExactPartitionWithEndpoints(maxIv, maxIv.splitBy({ hours: 2 }), 1);
            assertExactPartitionWithEndpoints(maxIv, maxIv.splitBy({ days: 2 }), 1);
          }
        });
      });
    });
  }
});
