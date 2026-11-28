/* global test expect describe */

import { DateTime, Duration, Interval, Settings } from "../../src/luxon";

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

describe("Duration#equals cross-type and nullish guards", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    test(`returns false safely for null, undefined, and non-Duration or spoofed objects (${season})`, () => {
      withFrozenNow(nowTs, () => {
        Settings.throwOnInvalid = false;
        const invDur = Duration.invalid("bad-dur");

        const dur = Duration.fromObject({ hours: 1 });
        const dt = DateTime.utc(2024, 1, 1);
        const iv = Interval.fromDateTimes(dt, dt.plus({ hours: 1 }));

        const nonDurations = [
          null,
          undefined,
          dt,
          iv,
          { isValid: true },
          { isValid: true, loc: dur.loc, values: dur.values },
          { hours: 1 },
          0,
          "PT1H",
          true,
          false,
          NaN,
        ];

        for (const other of nonDurations) {
          expect(() => dur.equals(other)).not.toThrow();
          expect(dur.equals(other)).toBe(false);
          expect(() => invDur.equals(other)).not.toThrow();
          expect(invDur.equals(other)).toBe(false);
        }

        // Valid and invalid Duration comparisons remain intact
        expect(dur.equals(Duration.fromObject({ hours: 1 }))).toBe(true);
        expect(dur.equals(Duration.fromObject({ hours: 1, minutes: 0 }))).toBe(true);
        expect(dur.equals(Duration.fromObject({ hours: 2 }))).toBe(false);
        expect(dur.equals(invDur)).toBe(false);
        expect(invDur.equals(dur)).toBe(false);
        expect(invDur.equals(invDur)).toBe(false);
      });
    });
  }
});
