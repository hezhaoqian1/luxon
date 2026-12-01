/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Settings, SystemZone } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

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

describe("SystemZone#offset exact sub-minute LMT, +0 normalization, and +-MAX_DATE safety", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("preserves NaN for invalid timestamps and normalizes -0 to +0 while respecting getTimezoneOffset on whole-minute dates", () => {
        withFrozenSettings(nowTs, () => {
          const sampleTs = Date.UTC(2024, 0, 15, 12, 0, 0);

          expect(Number.isNaN(SystemZone.instance.offset(NaN))).toBe(true);
          expect(Number.isNaN(SystemZone.instance.offset(Infinity))).toBe(true);
          expect(Number.isNaN(SystemZone.instance.offset(-Infinity))).toBe(true);
          expect(Number.isNaN(SystemZone.instance.offset(8.64e15 + 1))).toBe(true);
          expect(Number.isNaN(SystemZone.instance.offset(-8.64e15 - 1))).toBe(true);
          expect(Number.isNaN(SystemZone.instance.offset(undefined))).toBe(true);

          const spy = jest.spyOn(Date.prototype, "getTimezoneOffset");
          try {
            spy.mockReturnValue(0);
            expect(Object.is(SystemZone.instance.offset(sampleTs), 0)).toBe(true);

            const dt = DateTime.fromMillis(sampleTs, { zone: "system" });
            expect(dt.isValid).toBe(true);
            expect(Object.is(dt.offset, 0)).toBe(true);

            spy.mockReturnValue(-0);
            expect(Object.is(SystemZone.instance.offset(sampleTs), 0)).toBe(true);

            spy.mockReturnValue(300);
            expect(SystemZone.instance.offset(sampleTs)).toBe(-300);

            spy.mockReturnValue(-540);
            expect(SystemZone.instance.offset(sampleTs)).toBe(540);

            spy.mockReturnValue(-330);
            expect(SystemZone.instance.offset(sampleTs)).toBe(330);

            spy.mockReturnValue(NaN);
            expect(Number.isNaN(SystemZone.instance.offset(sampleTs))).toBe(true);
          } finally {
            spy.mockRestore();
          }
        });
      });
    });
  }

  test("matches IANAZone exact sub-minute LMT offsets, day boundaries, getPossibleOffsets, +0, and +-MAX_DATE in real TZ processes", () => {
    const script = `
import assert from "assert";
const { DateTime, IANAZone, SystemZone } = await import(${JSON.stringify(LUXON_ENTRY_URL)});

const MAX_DATE = 8.64e15;

// 1. Pre-1973 sub-minute LMT day-flip and calendar parity with IANAZone and toLocaleString
const lmtCases = [
  {
    tz: "Australia/Sydney",
    ts: Date.UTC(1895, 0, 30, 13, 55, 30),
    expectedIso: "1895-01-31T00:00:22.000+10:04",
    expectedDay: 31,
  },
  {
    tz: "Asia/Riyadh",
    ts: Date.UTC(1947, 0, 14, 20, 53, 30),
    expectedIso: "1947-01-15T00:00:22.000+03:06",
    expectedDay: 15,
  },
  {
    tz: "Africa/Monrovia",
    ts: Date.UTC(1971, 5, 15, 0, 44, 15),
    expectedIso: "1971-06-14T23:59:45.000-00:44",
    expectedDay: 14,
  },
  {
    tz: "Africa/Monrovia",
    ts: Date.UTC(1972, 0, 7, 0, 44, 29),
    expectedIso: "1972-01-06T23:59:59.000-00:44",
    expectedDay: 6,
  },
  {
    tz: "America/New_York",
    ts: Date.UTC(1883, 10, 18, 16, 58, 0),
    expectedIso: "1883-11-18T12:01:58.000-04:56",
    expectedDay: 18,
  },
  {
    tz: "Europe/Paris",
    ts: Date.UTC(1911, 2, 10, 23, 46, 0),
    expectedIso: "1911-03-10T23:55:21.000+00:09",
    expectedDay: 10,
  },
];

for (const { tz, ts, expectedIso, expectedDay } of lmtCases) {
  process.env.TZ = tz;
  const sysOff = SystemZone.instance.offset(ts);
  const ianaOff = IANAZone.create(tz).offset(ts);
  assert.strictEqual(
    Object.is(sysOff, ianaOff),
    true,
    \`Offset mismatch for \${tz} at \${ts}: sys=\${sysOff}, iana=\${ianaOff}\`
  );

  const sysDt = DateTime.fromMillis(ts, { zone: "system", locale: "en-US" });
  const ianaDt = DateTime.fromMillis(ts, { zone: tz, locale: "en-US" });
  assert.strictEqual(sysDt.toISO(), expectedIso, \`ISO mismatch for \${tz}\`);
  assert.strictEqual(sysDt.toISO(), ianaDt.toISO(), \`System vs IANA ISO mismatch for \${tz}\`);
  assert.strictEqual(sysDt.day, expectedDay, \`Day mismatch for \${tz}\`);
  assert.strictEqual(
    sysDt.toLocaleString(DateTime.DATETIME_FULL_WITH_SECONDS),
    ianaDt.toLocaleString(DateTime.DATETIME_FULL_WITH_SECONDS),
    \`Locale string mismatch for \${tz}\`
  );

  // Fractional ms timestamp preserves exact sub-minute offset
  const fracOff = SystemZone.instance.offset(ts + 0.7);
  assert.strictEqual(Object.is(fracOff, ianaOff), true, \`Fractional offset mismatch for \${tz}\`);
}

// 2. America/New_York 1883-11-18 fold getPossibleOffsets() matches IANAZone exactly
process.env.TZ = "America/New_York";
for (const second of [57, 58, 59]) {
  const sysDt = DateTime.fromObject(
    { year: 1883, month: 11, day: 18, hour: 12, minute: 3, second },
    { zone: "system" }
  );
  const ianaDt = DateTime.fromObject(
    { year: 1883, month: 11, day: 18, hour: 12, minute: 3, second },
    { zone: "America/New_York" }
  );
  const sysPossible = sysDt.getPossibleOffsets().map((d) => [d.toMillis(), d.offset]);
  const ianaPossible = ianaDt.getPossibleOffsets().map((d) => [d.toMillis(), d.offset]);
  assert.deepStrictEqual(sysPossible, ianaPossible, \`getPossibleOffsets mismatch at 12:03:\${second}\`);
}

// 3. Africa/Monrovia negative epoch ms (-1) and transition to UTC+0 (+0, never -0)
process.env.TZ = "Africa/Monrovia";
assert.strictEqual(Object.is(SystemZone.instance.offset(-1), -44.5), true);
assert.strictEqual(Object.is(SystemZone.instance.offset(Date.UTC(1972, 0, 7, 0, 44, 30)), 0), true);

// 4. Years 0..99 (no 1900 bug)
for (const tz of ["Africa/Monrovia", "America/New_York", "Australia/Sydney", "UTC"]) {
  process.env.TZ = tz;
  const iana = IANAZone.create(tz);
  for (const y of [0, 50, 99]) {
    const d = new Date(0);
    d.setUTCFullYear(y, 5, 15);
    const ts = d.getTime();
    assert.strictEqual(
      Object.is(SystemZone.instance.offset(ts), iana.offset(ts)),
      true,
      \`Year \${y} offset mismatch for \${tz}\`
    );
  }
}

// 5. +0 (never -0) in zero-offset TZ environments
const WINTER = Date.UTC(2024, 0, 15, 12, 0, 0);
const SUMMER = Date.UTC(2024, 6, 15, 12, 0, 0);
for (const [tz, ts, expected] of [
  ["UTC", WINTER, 0],
  ["UTC", SUMMER, 0],
  ["Europe/London", WINTER, 0],
  ["Europe/London", SUMMER, 60],
  ["America/New_York", WINTER, -300],
  ["America/New_York", SUMMER, -240],
]) {
  process.env.TZ = tz;
  const off = SystemZone.instance.offset(ts);
  assert.strictEqual(
    Object.is(off, expected),
    true,
    \`Zero/modern offset mismatch for \${tz} at \${ts}: got \${Object.is(off, -0) ? "-0" : off}\`
  );
  const dt = DateTime.fromMillis(ts, { zone: "system" });
  assert.strictEqual(Object.is(dt.offset, expected), true);
}

// 6. +-MAX_DATE never overflows to NaN even in extreme positive/negative/sub-minute zones
for (const tz of ["Asia/Tokyo", "Pacific/Kiritimati", "America/New_York", "Africa/Monrovia", "UTC"]) {
  process.env.TZ = tz;
  const minOff = SystemZone.instance.offset(-MAX_DATE);
  const maxOff = SystemZone.instance.offset(MAX_DATE);
  assert.strictEqual(Number.isFinite(minOff), true, \`-MAX_DATE overflow for \${tz}: \${minOff}\`);
  assert.strictEqual(Number.isFinite(maxOff), true, \`+MAX_DATE overflow for \${tz}: \${maxOff}\`);
  assert.strictEqual(Object.is(minOff, -0), false);
  assert.strictEqual(Object.is(maxOff, -0), false);
  assert.strictEqual(Number.isNaN(SystemZone.instance.offset(-MAX_DATE - 1)), true);
  assert.strictEqual(Number.isNaN(SystemZone.instance.offset(MAX_DATE + 1)), true);
}
`;

    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "pipe",
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC" },
    });
  });
});
