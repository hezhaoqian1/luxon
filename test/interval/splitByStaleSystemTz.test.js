/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Interval, Settings, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.throwOnInvalid = oldThrow;
    Settings.resetCaches();
  }
}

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

describe("Interval#splitBy after live process.env.TZ switches", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("matches fresh live-TZ partitioning for mixed-sign durations across month-end and DST spring-forward", () => {
        runTzSubprocess(`
Settings.now = () => ${nowTs};
Settings.defaultZone = "system";
Settings.resetCaches();

const cases = [
  // Leap year 2024: 2024-03-01T02:00Z is Mar 1 in Sydney (31-day month), Feb 29 in NY (29-day month crossing Mar 10 DST)
  [
    "Australia/Sydney",
    "America/New_York",
    Date.UTC(2024, 2, 1, 2, 0, 0),
    Date.UTC(2024, 5, 1, 0, 0, 0),
    { months: 1, hours: -695.5 },
  ],
  // Non-leap year 2025: 2025-03-01T02:00Z is Mar 1 in Sydney (31-day month), Feb 28 in NY (28-day month crossing Mar 9 DST)
  [
    "Australia/Sydney",
    "America/New_York",
    Date.UTC(2025, 2, 1, 2, 0, 0),
    Date.UTC(2025, 5, 1, 0, 0, 0),
    { months: 1, hours: -671.5 },
  ],
  // Southern Hemisphere spring-forward: America/New_York -> Australia/Sydney
  [
    "America/New_York",
    "Australia/Sydney",
    Date.UTC(2024, 9, 5, 14, 0, 0),
    Date.UTC(2024, 9, 6, 14, 0, 0),
    { days: 1, hours: -23.5 },
  ],
  // Half-hour Southern Hemisphere DST: America/New_York -> Australia/Lord_Howe
  [
    "America/New_York",
    "Australia/Lord_Howe",
    Date.UTC(2024, 9, 5, 14, 0, 0),
    Date.UTC(2024, 9, 6, 14, 0, 0),
    { days: 1, hours: -23.75 },
  ],
  // Skipped calendar day: America/New_York -> Pacific/Apia (2011-12-30 skipped)
  [
    "America/New_York",
    "Pacific/Apia",
    Date.UTC(2011, 11, 29, 10, 0, 0),
    Date.UTC(2011, 11, 31, 10, 0, 0),
    { days: 2, hours: -47 },
  ],
];

for (const [tz1, tz2, startUtc, endUtc, dur] of cases) {
  process.env.TZ = tz1;
  const ivStale = Interval.fromDateTimes(DateTime.fromMillis(startUtc), DateTime.fromMillis(endUtc));

  process.env.TZ = tz2;
  const ivFresh = Interval.fromDateTimes(DateTime.fromMillis(startUtc), DateTime.fromMillis(endUtc));

  const staleParts = ivStale.splitBy(dur);
  const freshParts = ivFresh.splitBy(dur);

  assert.ok(freshParts.length > 0, \`expected non-empty freshParts for \${tz1} -> \${tz2}\`);
  assert.deepStrictEqual(
    staleParts.map((p) => [p.start.toMillis(), p.end.toMillis()]),
    freshParts.map((p) => [p.start.toMillis(), p.end.toMillis()]),
    \`splitBy mismatch for \${tz1} -> \${tz2} with \${JSON.stringify(dur)}\`
  );
  assert.strictEqual(staleParts[0].start.equals(ivStale.start), true);
  assert.strictEqual(staleParts[staleParts.length - 1].end.equals(ivStale.end), true);
}
`);
      });

      test("matches fresh live-TZ partitioning for calendar days and handles +-MAX_DATE live upperLimit and overflow", () => {
        runTzSubprocess(`
Settings.now = () => ${nowTs};
Settings.defaultZone = "system";
Settings.resetCaches();

// Calendar day split across Sydney fall-back after switching from NY
process.env.TZ = "America/New_York";
const sUtc = Date.UTC(2024, 3, 6, 14, 0, 0);
const eUtc = Date.UTC(2024, 3, 9, 14, 0, 0);
const ivStale = Interval.fromDateTimes(DateTime.fromMillis(sUtc), DateTime.fromMillis(eUtc));

process.env.TZ = "Australia/Sydney";
const ivFresh = Interval.fromDateTimes(DateTime.fromMillis(sUtc), DateTime.fromMillis(eUtc));
assert.deepStrictEqual(
  ivStale.splitBy({ days: 1 }).map((p) => [p.start.toMillis(), p.end.toMillis()]),
  ivFresh.splitBy({ days: 1 }).map((p) => [p.start.toMillis(), p.end.toMillis()])
);

Settings.throwOnInvalid = true;
const MAX_DATE = 8.64e15;
const HOUR_MS = 3600 * 1000;

// Discriminating live upperLimit test:
// s = MAX_DATE - 18h (NY) + 4h = MAX_DATE - 14h === live Kiritimati upperLimit (< e = MAX_DATE - 10h).
// Stale NY upperLimit (MAX_DATE) would falsely return [], while live Kiritimati upperLimit returns [iv].
process.env.TZ = "America/New_York";
const nearStart = DateTime.fromMillis(MAX_DATE - 18 * HOUR_MS);
const nearEnd = DateTime.fromMillis(MAX_DATE - 10 * HOUR_MS, { zone: "utc" });
const nearIvStale = Interval.fromDateTimes(nearStart, nearEnd);

process.env.TZ = "Pacific/Kiritimati";
const nearIvFresh = Interval.fromDateTimes(
  DateTime.fromMillis(MAX_DATE - 18 * HOUR_MS),
  DateTime.fromMillis(MAX_DATE - 10 * HOUR_MS, { zone: "utc" })
);
const durNear = { days: 1, hours: -20 };
const nearStaleParts = nearIvStale.splitBy(durNear);
const nearFreshParts = nearIvFresh.splitBy(durNear);
assert.strictEqual(nearFreshParts.length, 1);
assert.deepStrictEqual(
  nearStaleParts.map((p) => [p.start.toMillis(), p.end.toMillis()]),
  [[MAX_DATE - 18 * HOUR_MS, MAX_DATE - 10 * HOUR_MS]]
);
assert.deepStrictEqual(
  nearStaleParts.map((p) => [p.start.toMillis(), p.end.toMillis()]),
  nearFreshParts.map((p) => [p.start.toMillis(), p.end.toMillis()])
);

// When refreshed start overflows +MAX_DATE under live positive offset (+14h),
// upperLimit still uses live +14h (MAX_DATE - 14h) and stepBase remains valid for negPart and pure-time splits.
process.env.TZ = "UTC";
const overIv = Interval.fromDateTimes(
  DateTime.fromMillis(MAX_DATE - 2000),
  DateTime.fromMillis(MAX_DATE - 1000)
);
const midOverIv = Interval.fromDateTimes(
  DateTime.fromMillis(MAX_DATE - 5 * HOUR_MS),
  DateTime.fromMillis(MAX_DATE - 1 * HOUR_MS)
);
process.env.TZ = "Pacific/Kiritimati";
for (const dur of [{ hours: 1 }, { days: 1, hours: -23 }, { hours: 16, minutes: -900 }]) {
  const overParts = overIv.splitBy(dur);
  assert.deepStrictEqual(
    overParts.map((p) => [p.start.toMillis(), p.end.toMillis()]),
    [[MAX_DATE - 2000, MAX_DATE - 1000]],
    \`overIv mismatch for \${JSON.stringify(dur)}\`
  );
}
for (const dur of [{ days: 1, hours: -23 }, { hours: 16, minutes: -900 }]) {
  const midParts = midOverIv.splitBy(dur);
  assert.deepStrictEqual(
    midParts.map((p) => [p.start.toMillis(), p.end.toMillis()]),
    [[MAX_DATE - 5 * HOUR_MS, MAX_DATE - 1 * HOUR_MS]],
    \`midOverIv mismatch for \${JSON.stringify(dur)}\`
  );
}

// When refreshed start underflows -MAX_DATE under live negative offset (-5h),
// pure-time and mixed-sign pure-time splits into the valid range still partition accurately.
process.env.TZ = "UTC";
const negIv = Interval.fromDateTimes(
  DateTime.fromMillis(-MAX_DATE + 1 * HOUR_MS),
  DateTime.fromMillis(-MAX_DATE + 12 * HOUR_MS)
);
process.env.TZ = "America/New_York";
for (const dur of [{ hours: 6 }, { hours: 10, minutes: -240 }]) {
  const negParts = negIv.splitBy(dur);
  assert.deepStrictEqual(
    negParts.map((p) => [p.start.toMillis(), p.end.toMillis()]),
    [
      [-MAX_DATE + 1 * HOUR_MS, -MAX_DATE + 7 * HOUR_MS],
      [-MAX_DATE + 7 * HOUR_MS, -MAX_DATE + 12 * HOUR_MS],
    ],
    \`negIv mismatch for \${JSON.stringify(dur)}\`
  );
}
`);
      });

      test("preserves pure-time splits and safe upperLimit when a custom type='system' zone returns non-finite offset at start", () => {
        withFrozenNow(nowTs, () => {
          const HOUR_MS = 3600 * 1000;
          const MAX_DATE = 8.64e15;
          const startTs = Date.UTC(2024, 0, 1, 0, 0, 0);

          for (const throwFlag of [false, true]) {
            Settings.throwOnInvalid = throwFlag;

            for (const badOffset of [NaN, Infinity, -Infinity]) {
              let failAt = null;
              class FlakySystemZone extends Zone {
                get type() {
                  return "system";
                }
                get name() {
                  return "flaky-system";
                }
                get isUniversal() {
                  return false;
                }
                get isValid() {
                  return true;
                }
                offsetName() {
                  return "FLK";
                }
                formatOffset() {
                  return "+00:00";
                }
                offset(ts) {
                  return failAt !== null && ts === failAt ? badOffset : 0;
                }
                equals(other) {
                  return other === this;
                }
              }

              const zone = new FlakySystemZone();
              const iv = Interval.fromDateTimes(
                DateTime.fromMillis(startTs, { zone }),
                DateTime.fromMillis(startTs + 4 * HOUR_MS, { zone })
              );
              const maxIv = Interval.fromDateTimes(
                DateTime.fromMillis(MAX_DATE - 30 * 60 * 1000, { zone }),
                DateTime.fromMillis(MAX_DATE, { zone })
              );

              failAt = startTs;
              for (const dur of [{ hours: 1 }, { hours: 2, minutes: -60 }]) {
                const parts = iv.splitBy(dur);
                expect(parts.map((p) => [p.start.toMillis(), p.end.toMillis()])).toEqual([
                  [startTs, startTs + 1 * HOUR_MS],
                  [startTs + 1 * HOUR_MS, startTs + 2 * HOUR_MS],
                  [startTs + 2 * HOUR_MS, startTs + 3 * HOUR_MS],
                  [startTs + 3 * HOUR_MS, startTs + 4 * HOUR_MS],
                ]);
              }
              // Non-finite liveO must not corrupt upperLimit (e.g. Infinity -> -Infinity)
              expect(iv.splitBy({ days: 1, hours: -23 })).toEqual([]);

              // Pure-time mixed-sign overflow at +MAX_DATE keeps finite startO fallback
              failAt = MAX_DATE - 30 * 60 * 1000;
              const maxParts = maxIv.splitBy({ hours: 2, minutes: -60 });
              expect(maxParts.map((p) => [p.start.toMillis(), p.end.toMillis()])).toEqual([
                [MAX_DATE - 30 * 60 * 1000, MAX_DATE],
              ]);
            }
          }
        });
      });

      test("preserves existing behavior and avoids extra zone.offset calls for non-system zones", () => {
        withFrozenNow(nowTs, () => {
          const s = DateTime.fromISO("2024-03-01T02:00:00Z", { zone: "America/New_York" });
          const e = DateTime.fromISO("2024-06-01T00:00:00Z", { zone: "America/New_York" });
          const parts = Interval.fromDateTimes(s, e).splitBy({ months: 1, hours: -695.5 });
          expect(parts.length).toBe(58);
          expect(parts[0].start.toMillis()).toBe(s.toMillis());
          expect(parts[parts.length - 1].end.toMillis()).toBe(e.toMillis());

          const startTs = Date.UTC(2024, 0, 1, 0, 0, 0);
          const HOUR_MS = 3600 * 1000;
          const seenTs = [];
          class CountingZone extends Zone {
            get type() {
              return "custom";
            }
            get name() {
              return "counting-custom";
            }
            get isUniversal() {
              return false;
            }
            get isValid() {
              return true;
            }
            offsetName() {
              return "CNT";
            }
            formatOffset() {
              return "+00:00";
            }
            offset(ts) {
              seenTs.push(ts);
              return 0;
            }
            equals(other) {
              return other === this;
            }
          }

          const customZone = new CountingZone();
          const customStart = DateTime.fromMillis(startTs, { zone: customZone });
          const customIv = Interval.fromDateTimes(
            customStart,
            DateTime.fromMillis(startTs + 2 * HOUR_MS, { zone: customZone })
          );
          seenTs.length = 0;
          customStart.plus({ hours: 1 });
          customStart.plus({ hours: 2 });
          const baselineCalls = seenTs.slice();

          seenTs.length = 0;
          const customParts = customIv.splitBy({ hours: 1 });
          expect(customParts.length).toBe(2);
          expect(seenTs).toEqual(baselineCalls);
        });
      });
    });
  }
});
