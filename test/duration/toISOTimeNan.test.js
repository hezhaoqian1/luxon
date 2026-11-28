/* global test expect describe */

import { DateTime, Duration, Settings } from "../../src/luxon";

const DAY_MS = 86400000;
const MAX_DATE = 8640000000000000;
const MAX_LT_DAY_MS = DAY_MS - 2 ** -26; // Largest IEEE-754 double strictly < 86400000

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const TO_ISO_TIME_OPTIONS = [
  undefined,
  {},
  null,
  { suppressMilliseconds: true },
  { suppressSeconds: true },
  { suppressMilliseconds: true, suppressSeconds: true },
  { includePrefix: true },
  { format: "basic" },
  { format: "basic", suppressMilliseconds: true, includePrefix: true },
  { format: "basic", suppressSeconds: true, includePrefix: true },
  { includeOffset: true },
  { precision: "minutes" },
];

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldZone = Settings.defaultZone;
  const oldLocale = Settings.defaultLocale;
  const oldNu = Settings.defaultNumberingSystem;
  const oldCal = Settings.defaultOutputCalendar;
  const oldWeek = Settings.defaultWeekSettings;
  const oldCutoff = Settings.twoDigitCutoffYear;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldZone;
    Settings.defaultLocale = oldLocale;
    Settings.defaultNumberingSystem = oldNu;
    Settings.defaultOutputCalendar = oldCal;
    Settings.defaultWeekSettings = oldWeek;
    Settings.twoDigitCutoffYear = oldCutoff;
    Settings.throwOnInvalid = oldThrow;
    Settings.resetCaches();
  }
}

function withThrowOnInvalid(val, fn) {
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
    Settings.resetCaches();
  }
}

function withFromMillisCallCounter(fn) {
  const origFromMillis = DateTime.fromMillis;
  let calls = 0;
  DateTime.fromMillis = (...args) => {
    calls += 1;
    return origFromMillis.apply(DateTime, args);
  };
  try {
    fn(() => calls);
  } finally {
    DateTime.fromMillis = origFromMillis;
  }
}

describe("Duration#toISOTime() NaN, non-finite, and boundary safety", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("returns null without invoking DateTime.fromMillis or leaking InvalidDateTimeError when toMillis() is NaN under throwOnInvalid = false and true", () => {
        withFrozenNow(nowTs, () => {
          const posInfMs = Duration.fromObject({ milliseconds: 1e308 }).plus({
            milliseconds: 1e308,
          });
          const nanDurations = [
            Duration.fromObject({ years: 1e308, months: -1e308 }),
            Duration.fromObject(
              { years: 1e308, months: -1e308 },
              { conversionAccuracy: "longterm" }
            ),
            Duration.fromObject({ years: 1e308, days: -1e308 }),
            Duration.fromObject({ seconds: 1e306, minutes: -1e306 }),
            posInfMs.minus(posInfMs),
            Duration.fromObject({ years: 1e308, months: -1e308 }).shiftTo("milliseconds"),
            Duration.fromObject({ hours: 1 }, { matrix: { hours: { milliseconds: NaN } } }),
            Duration.fromObject({ hours: 1 }, { matrix: { hours: {} } }),
            Duration.fromObject(
              { hours: 1, minutes: -1 },
              {
                matrix: {
                  hours: { milliseconds: Infinity },
                  minutes: { milliseconds: Infinity },
                },
              }
            ),
          ];

          for (const dur of nanDurations) {
            expect(dur.isValid).toBe(true);
            expect(Number.isNaN(dur.toMillis())).toBe(true);
          }

          withFromMillisCallCounter((getCalls) => {
            for (const throwMode of [false, true]) {
              withThrowOnInvalid(throwMode, () => {
                for (const dur of nanDurations) {
                  for (const opts of TO_ISO_TIME_OPTIONS) {
                    let result;
                    expect(() => {
                      result = dur.toISOTime(opts);
                    }).not.toThrow();
                    expect(result).toBeNull();
                  }
                }
              });
            }
            expect(getCalls()).toBe(0);
          });
        });
      });

      test("returns null safely for +/-Infinity, out-of-range finite values, and invalid Durations under both throwOnInvalid modes", () => {
        withFrozenNow(nowTs, () => {
          let invalidExplicit;
          let invalidFromISO;
          withThrowOnInvalid(false, () => {
            invalidExplicit = Duration.invalid("because", "explicit invalid");
            invalidFromISO = Duration.fromISO("not-a-duration");
          });

          const posInfOverflow = Duration.fromObject({ milliseconds: 1e308 }).plus({
            milliseconds: 1e308,
          });
          const negInfOverflow = Duration.fromObject({ milliseconds: -1e308 }).plus({
            milliseconds: -1e308,
          });

          const infCases = [
            [Duration.fromObject({ years: 1e308, days: 1e308 }), Infinity],
            [Duration.fromObject({ years: -1e308, days: -1e308 }), -Infinity],
            [posInfOverflow, Infinity],
            [negInfOverflow, -Infinity],
            [
              Duration.fromObject({ hours: 1 }, { matrix: { hours: { milliseconds: Infinity } } }),
              Infinity,
            ],
            [
              Duration.fromObject({ hours: 1 }, { matrix: { hours: { milliseconds: -Infinity } } }),
              -Infinity,
            ],
          ];

          for (const [dur, expected] of infCases) {
            expect(dur.isValid).toBe(true);
            expect(dur.toMillis()).toBe(expected);
          }

          const outOfRangeCases = [
            Duration.fromMillis(-1),
            Duration.fromMillis(-0.001),
            Duration.fromMillis(-Number.MIN_VALUE),
            Duration.fromMillis(DAY_MS),
            Duration.fromObject({ hours: 24 }),
            Duration.fromObject({ days: 1 }),
            Duration.fromMillis(DAY_MS + 0.001),
            Duration.fromMillis(MAX_DATE + 1),
            Duration.fromMillis(-MAX_DATE - 1),
            invalidExplicit,
            invalidFromISO,
          ];

          const allNullCases = [...infCases.map(([d]) => d), ...outOfRangeCases];

          for (const throwMode of [false, true]) {
            withThrowOnInvalid(throwMode, () => {
              withFromMillisCallCounter((getCalls) => {
                for (const dur of allNullCases) {
                  for (const opts of TO_ISO_TIME_OPTIONS) {
                    let result;
                    expect(() => {
                      result = dur.toISOTime(opts);
                    }).not.toThrow();
                    expect(result).toBeNull();
                  }
                }
                expect(getCalls()).toBe(0);
              });
            });
          }
        });
      });

      test("preserves exact [0, 86400000) boundary behavior including 0, -0, and sub-millisecond upper limits", () => {
        withFrozenNow(nowTs, () => {
          const negZeroMillis = Duration.fromMillis(-0);
          const negZeroObj = Duration.fromObject({ milliseconds: -0 });
          expect(Object.is(negZeroMillis.toMillis(), -0)).toBe(true);
          expect(Object.is(negZeroObj.toMillis(), -0)).toBe(true);

          for (const throwMode of [false, true]) {
            withThrowOnInvalid(throwMode, () => {
              // Lower boundary: 0, -0, empty, tiny positive sub-ms
              expect(Duration.fromMillis(0).toISOTime()).toBe("00:00:00.000");
              expect(negZeroMillis.toISOTime()).toBe("00:00:00.000");
              expect(negZeroObj.toISOTime()).toBe("00:00:00.000");
              expect(Duration.fromObject({}).toISOTime()).toBe("00:00:00.000");
              expect(Duration.fromMillis(Number.MIN_VALUE).toISOTime()).toBe("00:00:00.000");
              expect(Duration.fromMillis(0.999).toISOTime()).toBe("00:00:00.000");
              expect(Duration.fromMillis(1).toISOTime()).toBe("00:00:00.001");

              // Lower boundary options
              expect(negZeroMillis.toISOTime({ suppressMilliseconds: true })).toBe("00:00:00");
              expect(negZeroMillis.toISOTime({ suppressSeconds: true })).toBe("00:00");
              expect(
                negZeroMillis.toISOTime({
                  format: "basic",
                  suppressSeconds: true,
                  includePrefix: true,
                })
              ).toBe("T0000");

              // Upper boundary: 86399999, 86399999.9, 86400000 - 0.001, largest double < 86400000
              expect(Duration.fromMillis(DAY_MS - 1).toISOTime()).toBe("23:59:59.999");
              expect(Duration.fromMillis(86399999.9).toISOTime()).toBe("23:59:59.999");
              expect(Duration.fromMillis(DAY_MS - 0.001).toISOTime()).toBe("23:59:59.999");
              expect(Duration.fromMillis(MAX_LT_DAY_MS).toISOTime()).toBe("23:59:59.999");
              expect(
                Duration.fromMillis(86399999.9).toISOTime({
                  suppressMilliseconds: true,
                  includePrefix: true,
                })
              ).toBe("T23:59:59.999");
              expect(Duration.fromMillis(86399999.9).toISOTime({ format: "basic" })).toBe(
                "235959.999"
              );

              // Normal values & option forwarding (includeOffset remains forced false)
              const hh = Duration.fromObject({ hours: 11 });
              expect(hh.toISOTime({ includeOffset: true })).toBe("11:00:00.000");
              expect(hh.toISOTime({ suppressMilliseconds: true })).toBe("11:00:00");
              expect(hh.toISOTime({ suppressSeconds: true })).toBe("11:00");
              expect(hh.toISOTime({ includePrefix: true })).toBe("T11:00:00.000");

              // Hostile global Settings (invalid defaultZone, non-Latin defaultLocale)
              const prevZone = Settings.defaultZone;
              const prevLocale = Settings.defaultLocale;
              try {
                Settings.defaultZone = "Invalid/Zone";
                Settings.defaultLocale = "ar-EG";
                Settings.resetCaches();

                expect(
                  Duration.fromObject({ years: 1e308, months: -1e308 }).toISOTime()
                ).toBeNull();
                expect(Duration.fromMillis(86399999.9).toISOTime()).toBe("23:59:59.999");
                expect(negZeroMillis.toISOTime()).toBe("00:00:00.000");
              } finally {
                Settings.defaultZone = prevZone;
                Settings.defaultLocale = prevLocale;
                Settings.resetCaches();
              }
            });
          }
        });
      });
    });
  }
});
