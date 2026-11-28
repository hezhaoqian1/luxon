/* global test expect describe */

import { DateTime, Duration, Interval, Settings } from "../../src/luxon";
import { InvalidDurationError } from "../../src/errors";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const DIFF_INVALID_REASON = "created by diffing an invalid DateTime";

function withFrozenSettings(ts, fn) {
  const oldNow = Settings.now;
  const oldDefaultZone = Settings.defaultZone;
  const oldDefaultLocale = Settings.defaultLocale;
  const oldDefaultNumberingSystem = Settings.defaultNumberingSystem;
  const oldDefaultOutputCalendar = Settings.defaultOutputCalendar;
  const oldDefaultWeekSettings = Settings.defaultWeekSettings;
  const oldTwoDigitCutoffYear = Settings.twoDigitCutoffYear;
  const oldThrowOnInvalid = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldDefaultZone.type === "system" ? "system" : oldDefaultZone;
    Settings.defaultLocale = oldDefaultLocale;
    Settings.defaultNumberingSystem = oldDefaultNumberingSystem;
    Settings.defaultOutputCalendar = oldDefaultOutputCalendar;
    Settings.defaultWeekSettings = oldDefaultWeekSettings;
    Settings.twoDigitCutoffYear = oldTwoDigitCutoffYear;
    Settings.throwOnInvalid = oldThrowOnInvalid;
    Settings.resetCaches();
  }
}

function withThrowOnInvalid(val, fn) {
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    return fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
  }
}

function buildCrossTypeInputs(dt) {
  return [
    ["null", null],
    ["undefined", undefined],
    ["Duration.fromObject({ hours: 1 })", Duration.fromObject({ hours: 1 })],
    ["Duration.fromMillis(0)", Duration.fromMillis(0)],
    ["Interval.fromDateTimes(...)", Interval.fromDateTimes(dt, dt.plus({ hours: 1 }))],
    ["new Date()", new Date(dt.valueOf())],
    ["{ isValid: true }", { isValid: true }],
    [
      "duck-typed DateTime-like object",
      {
        isValid: true,
        valueOf: () => dt.valueOf(),
        zone: dt.zone,
        loc: dt.loc,
      },
    ],
    ["number (0)", 0],
    ["number (timestamp)", dt.valueOf()],
    ["number (NaN)", NaN],
    ["string (empty)", ""],
    ["string (ISO)", dt.toISO()],
    ["boolean (true)", true],
    ["boolean (false)", false],
  ];
}

function expectInvalidDiffDuration(result) {
  expect(Duration.isDuration(result)).toBe(true);
  expect(result.isValid).toBe(false);
  expect(result.invalidReason).toBe(DIFF_INVALID_REASON);
}

describe("DateTime#equals and DateTime#diff cross-type guards", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("DateTime#equals returns false without throwing for all cross-type inputs on valid and invalid receivers", () => {
        withFrozenSettings(nowTs, () => {
          const dt = DateTime.now();
          const dtSame = DateTime.fromMillis(nowTs);
          const dtUtc = DateTime.utc(2024, 1, 1);
          const dtUtcSame = DateTime.utc(2024, 1, 1);
          const dtDiffZone = dtUtc.setZone("America/New_York");
          const dtDiffLocale = dtUtc.setLocale("fr");
          const invalidDt = withThrowOnInvalid(false, () => DateTime.invalid("preexisting"));
          const badInputs = buildCrossTypeInputs(dt);

          // Valid control group remains accurate
          expect(dt.equals(dt)).toBe(true);
          expect(dt.equals(dtSame)).toBe(true);
          expect(dtUtc.equals(dtUtcSame)).toBe(true);
          expect(dtUtc.equals(dtDiffZone)).toBe(false);
          expect(dtUtc.equals(dtDiffLocale)).toBe(false);
          expect(dt.equals(invalidDt)).toBe(false);
          expect(invalidDt.equals(dt)).toBe(false);
          expect(invalidDt.equals(invalidDt)).toBe(false);

          for (const throwFlag of [false, true]) {
            withThrowOnInvalid(throwFlag, () => {
              for (const [, bad] of badInputs) {
                expect(() => dt.equals(bad)).not.toThrow();
                expect(dt.equals(bad)).toBe(false);
                expect(() => invalidDt.equals(bad)).not.toThrow();
                expect(invalidDt.equals(bad)).toBe(false);
              }
            });
          }
        });
      });

      test("DateTime#diff returns invalid Duration for cross-type inputs under throwOnInvalid = false", () => {
        withFrozenSettings(nowTs, () => {
          const dt = DateTime.now();
          const dtUtc = DateTime.utc(2024, 1, 1);
          const badInputs = buildCrossTypeInputs(dt);

          withThrowOnInvalid(false, () => {
            // Explicit regression for silent ~54-year valid Duration when diffing a Duration
            const dur = Duration.fromObject({ hours: 1 });
            expectInvalidDiffDuration(dtUtc.diff(dur));
            expectInvalidDiffDuration(dtUtc.diff(dur, ["years", "days"]));

            for (const [, bad] of badInputs) {
              let defaultResult;
              expect(() => {
                defaultResult = dt.diff(bad);
              }).not.toThrow();
              expectInvalidDiffDuration(defaultResult);

              let multiUnitResult;
              expect(() => {
                multiUnitResult = dt.diff(bad, ["years", "days"]);
              }).not.toThrow();
              expectInvalidDiffDuration(multiUnitResult);
            }

            // Valid control group still computes accurate durations
            const validDiff = DateTime.utc(2026, 1, 16).diff(DateTime.utc(2024, 1, 1), [
              "years",
              "days",
            ]);
            expect(Duration.isDuration(validDiff)).toBe(true);
            expect(validDiff.isValid).toBe(true);
            expect(validDiff.toObject()).toEqual({ years: 2, days: 15 });
          });
        });
      });

      test("DateTime#diff throws InvalidDurationError for cross-type inputs under throwOnInvalid = true", () => {
        withFrozenSettings(nowTs, () => {
          const dt = DateTime.now();
          const dtUtc = DateTime.utc(2024, 1, 1);
          const badInputs = buildCrossTypeInputs(dt);

          withThrowOnInvalid(true, () => {
            expect(() => dtUtc.diff(Duration.fromObject({ hours: 1 }))).toThrow(
              InvalidDurationError
            );
            expect(() => dtUtc.diff(Duration.fromObject({ hours: 1 }), ["years", "days"])).toThrow(
              InvalidDurationError
            );

            for (const [, bad] of badInputs) {
              expect(() => dt.diff(bad)).toThrow(InvalidDurationError);
              expect(() => dt.diff(bad, ["years", "days"])).toThrow(InvalidDurationError);
            }
          });
        });
      });

      test("invalid DateTime#diff behaves consistently with valid DateTime and cross-type arguments", () => {
        withFrozenSettings(nowTs, () => {
          const dt = DateTime.now();
          const invalidDt = withThrowOnInvalid(false, () => DateTime.invalid("preexisting"));
          const badInputs = buildCrossTypeInputs(dt);

          withThrowOnInvalid(false, () => {
            expectInvalidDiffDuration(invalidDt.diff(dt));
            expectInvalidDiffDuration(invalidDt.diff(dt, ["years", "days"]));
            expectInvalidDiffDuration(dt.diff(invalidDt));
            expectInvalidDiffDuration(dt.diff(invalidDt, ["years", "days"]));
            expectInvalidDiffDuration(invalidDt.diff(null));
            expectInvalidDiffDuration(invalidDt.diff(null, ["years", "days"]));

            for (const [, bad] of badInputs) {
              expectInvalidDiffDuration(invalidDt.diff(bad));
              expectInvalidDiffDuration(invalidDt.diff(bad, ["years", "days"]));
            }
          });

          withThrowOnInvalid(true, () => {
            expect(() => invalidDt.diff(dt)).toThrow(InvalidDurationError);
            expect(() => invalidDt.diff(dt, ["years", "days"])).toThrow(InvalidDurationError);
            expect(() => dt.diff(invalidDt)).toThrow(InvalidDurationError);
            expect(() => dt.diff(invalidDt, ["years", "days"])).toThrow(InvalidDurationError);
            expect(() => invalidDt.diff(null)).toThrow(InvalidDurationError);
            expect(() => invalidDt.diff(null, ["years", "days"])).toThrow(InvalidDurationError);

            for (const [, bad] of badInputs) {
              expect(() => invalidDt.diff(bad)).toThrow(InvalidDurationError);
              expect(() => invalidDt.diff(bad, ["years", "days"])).toThrow(InvalidDurationError);
            }
          });
        });
      });
    });
  }
});
