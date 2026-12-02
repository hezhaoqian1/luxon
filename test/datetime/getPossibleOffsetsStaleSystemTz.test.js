/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, FixedOffsetZone, IANAZone, Settings } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, Settings, SystemZone } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
${body}
`;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "system";
    Settings.defaultLocale = "en-US";
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("DateTime#getPossibleOffsets after live process.env.TZ switches", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("does not fabricate bogus fold instants when stale wall time collides with live TZ fold", () => {
        runTzSubprocess(`
Settings.now = () => ${nowTs};
Settings.defaultZone = "system";
Settings.resetCaches();

// 1. NY -> Australia/Sydney: NY 02:30 on 2024-04-07 is 06:30Z = 16:30+10 in Sydney (unambiguous!)
process.env.TZ = "America/New_York";
const nyWallAtSydFold = DateTime.fromISO("2024-04-07T02:30:00");
assert.strictEqual(nyWallAtSydFold.toMillis(), Date.UTC(2024, 3, 7, 6, 30, 0));
assert.strictEqual(nyWallAtSydFold.offset, -240);

process.env.TZ = "Australia/Sydney";
const sydUnambig = nyWallAtSydFold.getPossibleOffsets();
assert.strictEqual(sydUnambig.length, 1);
assert.strictEqual(sydUnambig[0].toMillis(), Date.UTC(2024, 3, 7, 6, 30, 0));
assert.strictEqual(sydUnambig[0].offset, 600);
assert.strictEqual(sydUnambig[0].toISO(), "2024-04-07T16:30:00.000+10:00");

// 2. NY -> America/Chicago on shared US fall-back date: NY 01:30-04 (05:30Z) is 00:30-05 in Chicago (unambiguous!)
process.env.TZ = "America/New_York";
const nyFold = DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0));
assert.strictEqual(nyFold.toISO(), "2024-11-03T01:30:00.000-04:00");

process.env.TZ = "America/Chicago";
const chiUnambig = nyFold.getPossibleOffsets();
assert.strictEqual(chiUnambig.length, 1);
assert.strictEqual(chiUnambig[0].toMillis(), Date.UTC(2024, 10, 3, 5, 30, 0));
assert.strictEqual(chiUnambig[0].offset, -300);
assert.strictEqual(chiUnambig[0].toISO(), "2024-11-03T00:30:00.000-05:00");
`);
      });

      test("detects both live fold occurrences across Southern Hemisphere, half-hour, midnight, and 2h DST", () => {
        runTzSubprocess(`
Settings.now = () => ${nowTs};
Settings.defaultZone = "system";
Settings.resetCaches();

const foldCases = [
  // [initialTZ, liveTZ, foldTs1, foldTs2, expectedO1, expectedO2]
  ["America/New_York", "Australia/Sydney", Date.UTC(2024, 3, 6, 15, 30, 0), Date.UTC(2024, 3, 6, 16, 30, 0), 660, 600],
  ["America/New_York", "Australia/Lord_Howe", Date.UTC(2024, 3, 6, 14, 45, 0), Date.UTC(2024, 3, 6, 15, 15, 0), 660, 630],
  ["America/New_York", "Pacific/Chatham", Date.UTC(2024, 3, 6, 13, 30, 0), Date.UTC(2024, 3, 6, 14, 30, 0), 825, 765],
  ["Australia/Sydney", "America/Santiago", Date.UTC(2024, 3, 7, 2, 30, 0), Date.UTC(2024, 3, 7, 3, 30, 0), -180, -240],
  ["Australia/Sydney", "America/Havana", Date.UTC(2024, 10, 3, 4, 30, 0), Date.UTC(2024, 10, 3, 5, 30, 0), -240, -300],
  ["America/New_York", "Antarctica/Troll", Date.UTC(2024, 9, 26, 23, 30, 0), Date.UTC(2024, 9, 27, 1, 30, 0), 120, 0],
  ["America/New_York", "Europe/Dublin", Date.UTC(2024, 9, 27, 0, 30, 0), Date.UTC(2024, 9, 27, 1, 30, 0), 60, 0],
  ["America/New_York", "Africa/Casablanca", Date.UTC(2024, 2, 10, 1, 30, 0), Date.UTC(2024, 2, 10, 2, 30, 0), 60, 0],
  ["Australia/Sydney", "America/St_Johns", Date.UTC(2010, 10, 7, 2, 30, 30), Date.UTC(2010, 10, 7, 3, 30, 30), -150, -210],
];

for (const [tz1, tz2, ts1, ts2, o1, o2] of foldCases) {
  process.env.TZ = tz1;
  const stale1 = DateTime.fromMillis(ts1);
  const stale2 = DateTime.fromMillis(ts2);

  process.env.TZ = tz2;
  for (const stale of [stale1, stale2]) {
    const poss = stale.getPossibleOffsets();
    assert.deepStrictEqual(
      poss.map((d) => [d.toMillis(), d.offset]),
      [[ts1, o1], [ts2, o2]],
      \`mismatch for \${tz1} -> \${tz2}\`
    );
    assert.strictEqual(poss[0].hour, poss[1].hour);
    assert.strictEqual(poss[0].minute, poss[1].minute);
    assert.strictEqual(poss[0].second, poss[1].second);
  }
}
`);
      });

      test("preserves exact identity when TZ has not changed and handles +-MAX_DATE safely with throwOnInvalid", () => {
        withFrozenSettings(nowTs, () => {
          const dt = DateTime.fromMillis(Date.UTC(2024, 5, 15, 12, 0, 0), { zone: "local" });
          const res = dt.getPossibleOffsets();
          expect(res).toHaveLength(1);
          expect(res[0]).toBe(dt);

          const fixed = DateTime.fromMillis(Date.UTC(2024, 5, 15, 12, 0, 0), {
            zone: FixedOffsetZone.instance(330),
          });
          expect(fixed.getPossibleOffsets()).toEqual([fixed]);

          const iana = DateTime.fromMillis(Date.UTC(2024, 3, 6, 15, 30, 0), {
            zone: IANAZone.create("Australia/Sydney"),
          });
          expect(iana.getPossibleOffsets().map((d) => d.offset)).toEqual([660, 600]);
        });

        runTzSubprocess(`
Settings.now = () => ${nowTs};
Settings.defaultZone = "system";
Settings.throwOnInvalid = true;
Settings.resetCaches();

// Near +MAX_DATE in UTC, switching to +14:00 overflows local wall clock -> returns [this] without throwing
process.env.TZ = "UTC";
const nearMax = DateTime.fromMillis(8.64e15 - 1000);
process.env.TZ = "Pacific/Kiritimati";
const res = nearMax.getPossibleOffsets();
assert.strictEqual(res.length, 1);
assert.strictEqual(res[0], nearMax);
`);
      });
    });
  }
});
