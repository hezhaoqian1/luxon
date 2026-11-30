/* global test expect describe */

import { DateTime, Settings, Zone } from "../../src/luxon";

const HOUR_MS = 3600000;
const MAX_DATE = 8.64e15;

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldZone = Settings.defaultZone;
  const oldLocale = Settings.defaultLocale;
  const oldNu = Settings.defaultNumberingSystem;
  const oldCal = Settings.defaultOutputCalendar;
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
    Settings.throwOnInvalid = oldThrow;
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

class PartialDomainZone extends Zone {
  constructor(minValidTs, mode) {
    super();
    this._minValidTs = minValidTs;
    this._mode = mode;
  }
  get type() {
    return "partial";
  }
  get name() {
    return `Partial(${this._mode})`;
  }
  get isUniversal() {
    return false;
  }
  get isValid() {
    return true;
  }
  offset(ts) {
    if (ts < this._minValidTs) {
      if (this._mode === "throw") {
        throw new Error("out of domain");
      }
      return NaN;
    }
    return 0;
  }
  offsetName() {
    return "PD";
  }
  formatOffset() {
    return "+00:00";
  }
  equals(other) {
    return other === this;
  }
}

describe("DateTime#toRelativeCalendar cross-zone receiver-zone evaluation", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("explicit { base: DateTime.now() } matches omitted base across Northern, Southern, UTC, Fixed, and System zones", () => {
        withFrozenNow(nowTs, () => {
          const zones = [
            "UTC",
            "local",
            "America/New_York",
            "Europe/Paris",
            "Asia/Tokyo",
            "Pacific/Auckland",
            "Australia/Lord_Howe",
            "America/Santiago",
            "UTC+14",
            "UTC-11",
            "UTC+5:30",
            "UTC-3:30",
          ];
          const dayOffsets = [-400, -35, -8, -1, 0, 1, 8, 35, 400];
          const units = [undefined, "years", "months", "weeks", "days", "hours"];

          for (const defaultZone of ["America/New_York", "Pacific/Auckland", "UTC"]) {
            Settings.defaultZone = defaultZone;
            const now = DateTime.now();
            for (const zone of zones) {
              const targetNow = DateTime.fromMillis(nowTs, { zone, locale: "en-US" });
              for (const d of dayOffsets) {
                const target = targetNow.plus({ days: d });
                for (const unit of units) {
                  const omittedOpts = unit ? { unit } : {};
                  const explicitOpts = unit ? { base: now, unit } : { base: now };
                  expect(target.toRelativeCalendar(explicitOpts)).toBe(
                    target.toRelativeCalendar(omittedOpts)
                  );
                }
              }
            }
          }
        });
      });

      test("evaluates UTC vs America/New_York, Europe/Paris (1h), Pacific/Auckland (+13h), and extreme fixed offsets in receiver zone", () => {
        withFrozenNow(nowTs, () => {
          // 1. UTC vs America/New_York across New Year
          const nyEve = DateTime.fromISO("2025-12-31T12:00:00", {
            zone: "America/New_York",
            locale: "en-US",
          });
          const utcNewYear = DateTime.fromISO("2026-01-01T12:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          expect(utcNewYear.toRelativeCalendar({ base: nyEve })).toBe("next year");
          expect(utcNewYear.toRelativeCalendar({ base: nyEve, unit: "years" })).toBe("next year");
          expect(utcNewYear.toRelativeCalendar({ base: nyEve, unit: "months" })).toBe("next month");
          expect(utcNewYear.toRelativeCalendar({ base: nyEve, unit: "days" })).toBe("tomorrow");
          // Wed 2025-12-31 and Thu 2026-01-01 are in the same ISO week
          expect(utcNewYear.toRelativeCalendar({ base: nyEve, unit: "weeks" })).toBe("this week");
          expect(utcNewYear.toRelativeCalendar({ base: nyEve, unit: "hours" })).toBe("in 19 hours");
          expect(nyEve.toRelativeCalendar({ base: utcNewYear })).toBe("last year");
          expect(nyEve.toRelativeCalendar({ base: utcNewYear, unit: "days" })).toBe("yesterday");

          // 2. Europe/Paris vs UTC (even 1h offset previously collapsed next year/month/tomorrow -> today)
          const utcDec31 = DateTime.fromISO("2025-12-31T12:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          const parisJan1 = DateTime.fromISO("2026-01-01T12:00:00", {
            zone: "Europe/Paris",
            locale: "en-US",
          });
          expect(parisJan1.toRelativeCalendar({ base: utcDec31 })).toBe("next year");
          expect(parisJan1.toRelativeCalendar({ base: utcDec31, unit: "months" })).toBe(
            "next month"
          );
          expect(parisJan1.toRelativeCalendar({ base: utcDec31, unit: "days" })).toBe("tomorrow");
          expect(utcDec31.toRelativeCalendar({ base: parisJan1 })).toBe("last year");
          expect(utcDec31.toRelativeCalendar({ base: parisJan1, unit: "days" })).toBe("yesterday");

          const utcJan31 = DateTime.fromISO("2025-01-31T12:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          const parisFeb1 = DateTime.fromISO("2025-02-01T12:00:00", {
            zone: "Europe/Paris",
            locale: "en-US",
          });
          expect(parisFeb1.toRelativeCalendar({ base: utcJan31 })).toBe("next month");
          expect(parisFeb1.toRelativeCalendar({ base: utcJan31, unit: "days" })).toBe("tomorrow");

          const utcJan15 = DateTime.fromISO("2025-01-15T12:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          const parisJan16 = DateTime.fromISO("2025-01-16T12:00:00", {
            zone: "Europe/Paris",
            locale: "en-US",
          });
          expect(parisJan16.toRelativeCalendar({ base: utcJan15 })).toBe("tomorrow");

          // 3. Southern Hemisphere Pacific/Auckland (+13:00) vs UTC (+24.5h tomorrow)
          const utcBase = DateTime.fromISO("2025-01-15T00:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          const aklTomorrow = DateTime.fromISO("2025-01-16T13:30:00+13:00[Pacific/Auckland]", {
            setZone: true,
            locale: "en-US",
          });
          expect(aklTomorrow.toRelativeCalendar({ base: utcBase })).toBe("tomorrow");
          expect(aklTomorrow.toRelativeCalendar({ base: utcBase, unit: "days" })).toBe("tomorrow");
          expect(aklTomorrow.toRelativeCalendar({ base: utcBase, unit: "months" })).toBe(
            "this month"
          );
          expect(aklTomorrow.toRelativeCalendar({ base: utcBase, unit: "years" })).toBe(
            "this year"
          );
          expect(aklTomorrow.toRelativeCalendar({ base: utcBase, unit: "hours" })).toBe(
            "in 24 hours"
          );
          expect(utcBase.toRelativeCalendar({ base: aklTomorrow, unit: "days" })).toBe("yesterday");

          // 4. Extreme fixed offsets (+14:00 vs -11:00, +24h later)
          const p14 = DateTime.fromISO("2024-01-02T00:00:00+14:00", {
            setZone: true,
            locale: "en-US",
          });
          const m11 = DateTime.fromISO("2024-01-01T23:00:00-11:00", {
            setZone: true,
            locale: "en-US",
          });
          // p14 in UTC-11 is Sun 2023-12-31T23:00-11:00; m11 is Mon 2024-01-01T23:00-11:00
          expect(m11.toRelativeCalendar({ base: p14 })).toBe("next year");
          expect(m11.toRelativeCalendar({ base: p14, unit: "days" })).toBe("tomorrow");
          expect(m11.toRelativeCalendar({ base: p14, unit: "months" })).toBe("next month");
          expect(m11.toRelativeCalendar({ base: p14, unit: "weeks" })).toBe("next week");
          // m11 in UTC+14 is Wed 2024-01-03T00:00+14:00; p14 is Tue 2024-01-02T00:00+14:00
          expect(p14.toRelativeCalendar({ base: m11 })).toBe("yesterday");
          expect(p14.toRelativeCalendar({ base: m11, unit: "days" })).toBe("yesterday");

          // 5. Cross-locale + cross-zone uses receiver's locale (or opts.locale override)
          const parisFr = DateTime.fromISO("2026-01-01T12:00:00", {
            zone: "Europe/Paris",
            locale: "fr",
          });
          const frNextYear = new Intl.RelativeTimeFormat("fr", { numeric: "auto" }).format(
            1,
            "years"
          );
          expect(parisFr.toRelativeCalendar({ base: utcDec31 })).toBe(frNextYear);
          expect(parisFr.toRelativeCalendar({ base: utcDec31, locale: "en-US" })).toBe("next year");
        });
      });

      test("exact same instant straddling midnight/year boundaries returns 'today' in both directions, while asymmetric pairs follow receiver calendar", () => {
        withFrozenNow(nowTs, () => {
          // Exact same instant straddling UTC midnight
          const ny = DateTime.fromISO("2025-01-15T23:00:00-05:00", {
            setZone: true,
            locale: "en-US",
          });
          const utc = DateTime.fromISO("2025-01-16T04:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          expect(+ny).toBe(+utc);

          for (const [target, base] of [
            [utc, ny],
            [ny, utc],
          ]) {
            expect(target.toRelativeCalendar({ base })).toBe("today");
            expect(target.toRelativeCalendar({ base, unit: "days" })).toBe("today");
            expect(target.toRelativeCalendar({ base, unit: "weeks" })).toBe("this week");
            expect(target.toRelativeCalendar({ base, unit: "months" })).toBe("this month");
            expect(target.toRelativeCalendar({ base, unit: "years" })).toBe("this year");
            expect(target.toRelativeCalendar({ base, unit: "hours" })).toBe("in 0 hours");
          }

          // Exact same instant straddling New Year across 3 zones (NY, UTC, Auckland)
          const nyNewYear = DateTime.fromISO("2025-12-31T23:30:00-05:00", {
            setZone: true,
            locale: "en-US",
          });
          const utcNewYear = DateTime.fromISO("2026-01-01T04:30:00Z", {
            setZone: true,
            locale: "en-US",
          });
          const aklNewYear = DateTime.fromISO("2026-01-01T17:30:00+13:00[Pacific/Auckland]", {
            setZone: true,
            locale: "en-US",
          });
          expect(+nyNewYear).toBe(+utcNewYear);
          expect(+utcNewYear).toBe(+aklNewYear);

          for (const a of [nyNewYear, utcNewYear, aklNewYear]) {
            for (const b of [nyNewYear, utcNewYear, aklNewYear]) {
              expect(a.toRelativeCalendar({ base: b })).toBe("today");
              expect(a.toRelativeCalendar({ base: b, unit: "days" })).toBe("today");
              expect(a.toRelativeCalendar({ base: b, unit: "years" })).toBe("this year");
            }
          }

          // Receiver-zone perspective: same UTC day (Jan 16), different NY days (Jan 15 vs Jan 16)
          const t1Ny = DateTime.fromISO("2025-01-15T21:00:00-05:00[America/New_York]", {
            setZone: true,
            locale: "en-US",
          }); // 2025-01-16T02:00Z
          const t2Utc = DateTime.fromISO("2025-01-16T06:00:00Z", {
            setZone: true,
            locale: "en-US",
          }); // 2025-01-16T01:00-05:00
          const t1Utc = t1Ny.setZone("UTC");
          const t2Ny = t2Utc.setZone("America/New_York");

          // Evaluated in UTC (receiver t2Utc): both are Jan 16 -> "today"
          expect(t2Utc.toRelativeCalendar({ base: t1Ny })).toBe("today");
          expect(t2Utc.toRelativeCalendar({ base: t1Ny, unit: "days" })).toBe("today");
          // Evaluated in NY (receiver t2Ny): Jan 15 -> Jan 16 -> "tomorrow"
          expect(t2Ny.toRelativeCalendar({ base: t1Utc })).toBe("tomorrow");
          expect(t2Ny.toRelativeCalendar({ base: t1Utc, unit: "days" })).toBe("tomorrow");
        });
      });

      test("handles cross-zone DST transition days (spring-forward, fall-back folds, midnight DST, and Pacific/Apia dateline)", () => {
        withFrozenNow(nowTs, () => {
          // 1. Spring-forward 23h day: America/New_York 2024-03-10 vs UTC
          const nySpringDay = DateTime.fromISO("2024-03-10T12:00:00[America/New_York]", {
            setZone: true,
            locale: "en-US",
          });
          const utcBeforeSpring = DateTime.fromISO("2024-03-09T17:00:00Z", {
            setZone: true,
            locale: "en-US",
          }); // 2024-03-09T12:00-05:00
          const utcAfterSpring = DateTime.fromISO("2024-03-11T16:00:00Z", {
            setZone: true,
            locale: "en-US",
          }); // 2024-03-11T12:00-04:00
          expect(nySpringDay.toRelativeCalendar({ base: utcBeforeSpring })).toBe("tomorrow");
          expect(nySpringDay.toRelativeCalendar({ base: utcAfterSpring })).toBe("yesterday");
          expect(nySpringDay.toRelativeCalendar({ base: utcBeforeSpring, unit: "hours" })).toBe(
            "in 23 hours"
          );

          // 2. Southern Hemisphere 23.5h spring-forward day: Australia/Lord_Howe 2024-10-06 vs UTC
          const lhSpring = DateTime.fromISO("2024-10-06T12:00:00+11:00[Australia/Lord_Howe]", {
            setZone: true,
            locale: "en-US",
          });
          const utcLhPrev = DateTime.fromISO("2024-10-05T01:30:00Z", {
            setZone: true,
            locale: "en-US",
          }); // 2024-10-05T12:00+10:30 in Lord Howe
          expect(lhSpring.toRelativeCalendar({ base: utcLhPrev })).toBe("tomorrow");
          expect(lhSpring.toRelativeCalendar({ base: utcLhPrev, unit: "days" })).toBe("tomorrow");

          // 3. Fall-back 25h day & fold hours: America/New_York 2024-11-03 vs UTC and America/Toronto
          const nyFold1 = DateTime.fromISO("2024-11-03T01:30:00-04:00[America/New_York]", {
            setZone: true,
            locale: "en-US",
          }); // 05:30Z
          const nyFold2 = DateTime.fromISO("2024-11-03T01:30:00-05:00[America/New_York]", {
            setZone: true,
            locale: "en-US",
          }); // 06:30Z
          const utcFold1 = DateTime.fromISO("2024-11-03T05:30:00Z", {
            setZone: true,
            locale: "en-US",
          });
          const torFold1 = DateTime.fromISO("2024-11-03T01:30:00-04:00[America/Toronto]", {
            setZone: true,
            locale: "en-US",
          });
          expect(nyFold2.toRelativeCalendar({ base: utcFold1, unit: "hours" })).toBe("in 1 hour");
          expect(nyFold2.toRelativeCalendar({ base: torFold1, unit: "hours" })).toBe("in 1 hour");
          expect(torFold1.toRelativeCalendar({ base: nyFold2, unit: "hours" })).toBe("1 hour ago");
          expect(nyFold2.toRelativeCalendar({ base: utcFold1, unit: "days" })).toBe("today");
          expect(nyFold1.toRelativeCalendar({ base: utcFold1, unit: "hours" })).toBe("in 0 hours");

          // 4. Midnight DST: America/Sao_Paulo 2018-11-04 (00:00 -> 01:00) vs UTC
          const spNov4 = DateTime.fromISO("2018-11-04T01:00:00-02:00[America/Sao_Paulo]", {
            setZone: true,
            locale: "en-US",
          }); // 2018-11-04T03:00Z
          const spNov5 = DateTime.fromISO("2018-11-05T00:00:00-02:00[America/Sao_Paulo]", {
            setZone: true,
            locale: "en-US",
          }); // 2018-11-05T02:00Z
          const utcSpNov4 = DateTime.fromISO("2018-11-04T03:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          expect(spNov5.toRelativeCalendar({ base: utcSpNov4 })).toBe("tomorrow");
          expect(spNov5.toRelativeCalendar({ base: utcSpNov4, unit: "days" })).toBe("tomorrow");
          expect(spNov4.toRelativeCalendar({ base: utcSpNov4 })).toBe("today");

          // 5. Midnight DST: America/Havana 2025-03-09 (00:00 -> 01:00) vs UTC
          const havMar10 = DateTime.fromISO("2025-03-10T00:30:00-04:00[America/Havana]", {
            setZone: true,
            locale: "en-US",
          });
          const utcHavMar9 = DateTime.fromISO("2025-03-09T05:30:00Z", {
            setZone: true,
            locale: "en-US",
          }); // 2025-03-09T01:30-04:00 in Havana
          expect(havMar10.toRelativeCalendar({ base: utcHavMar9 })).toBe("tomorrow");
          expect(havMar10.toRelativeCalendar({ base: utcHavMar9, unit: "days" })).toBe("tomorrow");

          // 6. Midnight DST: America/Santiago 2024-09-08 (00:00 -> 01:00) vs UTC
          const clSep8 = DateTime.fromISO("2024-09-08T01:30:00-03:00[America/Santiago]", {
            setZone: true,
            locale: "en-US",
          });
          const utcClSep7 = DateTime.fromISO("2024-09-08T03:30:00Z", {
            setZone: true,
            locale: "en-US",
          }); // 2024-09-07T23:30-04:00 in Santiago
          expect(clSep8.toRelativeCalendar({ base: utcClSep7 })).toBe("tomorrow");
          expect(clSep8.toRelativeCalendar({ base: utcClSep7, unit: "days" })).toBe("tomorrow");

          // 7. Dateline skip day: Pacific/Apia skipped 2011-12-30 (-10:00 -> +14:00)
          const apiaDec31 = DateTime.fromISO("2011-12-31T00:00:00+14:00[Pacific/Apia]", {
            setZone: true,
            locale: "en-US",
          }); // 2011-12-30T10:00:00Z
          const utcBeforeSkip = DateTime.fromISO("2011-12-30T09:00:00Z", {
            setZone: true,
            locale: "en-US",
          }); // 2011-12-29T23:00:00-10:00 in Apia
          const utcSameAsDec31 = DateTime.fromISO("2011-12-30T10:00:00Z", {
            setZone: true,
            locale: "en-US",
          }); // exact same instant as apiaDec31
          expect(apiaDec31.toRelativeCalendar({ base: utcBeforeSkip })).toBe("in 2 days");
          expect(apiaDec31.toRelativeCalendar({ base: utcSameAsDec31 })).toBe("today");
          expect(apiaDec31.toRelativeCalendar({ base: utcSameAsDec31, unit: "days" })).toBe(
            "today"
          );
        });
      });

      test("handles +-MAX_DATE projection overflow, partial/throwing custom zones, and invalid inputs without throwing under throwOnInvalid", () => {
        withFrozenNow(nowTs, () => {
          const minUtc = DateTime.fromMillis(-MAX_DATE, { zone: "UTC", locale: "en-US" });
          const maxUtc = DateTime.fromMillis(MAX_DATE, { zone: "UTC", locale: "en-US" });
          const base2024M5 = DateTime.fromISO("2024-01-01T00:00:00-05:00", {
            setZone: true,
            locale: "en-US",
          });
          const base2024P5 = DateTime.fromISO("2024-01-01T00:00:00+05:00", {
            setZone: true,
            locale: "en-US",
          });
          const invalidDt = DateTime.invalid("bad");

          const partialTs = Date.UTC(2024, 6, 15, 12, 0, 0);
          const minValidTs = Date.UTC(2023, 11, 1, 0, 0, 0);
          const nanZone = new PartialDomainZone(minValidTs, "nan");
          const throwingZone = new PartialDomainZone(minValidTs, "throw");
          const endNan = DateTime.fromMillis(partialTs, { zone: nanZone, locale: "en-US" });
          const endThrowing = DateTime.fromMillis(partialTs, {
            zone: throwingZone,
            locale: "en-US",
          });
          const farBaseUtc = DateTime.utc(2023, 6, 15, 12, { locale: "en-US" });

          for (const throwFlag of [false, true]) {
            withThrowOnInvalid(throwFlag, () => {
              // Projecting -MAX_DATE UTC into UTC-5 underflows -MAX_DATE; must fall back without throwing
              expect(base2024M5.toRelativeCalendar({ base: minUtc })).toBe("in 273845 years");
              const nearMinM5 = DateTime.fromMillis(-MAX_DATE + 34 * HOUR_MS, {
                zone: "UTC-5",
                locale: "en-US",
              });
              expect(nearMinM5.toRelativeCalendar({ base: minUtc, unit: "days" })).toBe("tomorrow");
              // Projecting +MAX_DATE UTC into UTC+5 overflows +MAX_DATE; must fall back without throwing
              expect(base2024P5.toRelativeCalendar({ base: maxUtc })).toBe("273736 years ago");
              const nearMaxP5 = DateTime.fromMillis(MAX_DATE - 10 * HOUR_MS, {
                zone: "UTC+5",
                locale: "en-US",
              });
              expect(nearMaxP5.toRelativeCalendar({ base: maxUtc, unit: "days" })).toBe(
                "yesterday"
              );

              // Receiver at +-MAX_DATE with cross-zone base
              const minP5 = DateTime.fromMillis(-MAX_DATE, { zone: "UTC+5", locale: "en-US" });
              const maxM5 = DateTime.fromMillis(MAX_DATE, { zone: "UTC-5", locale: "en-US" });
              const base2024Utc = DateTime.utc(2024, 1, 1, { locale: "en-US" });
              expect(minP5.toRelativeCalendar({ base: base2024Utc })).toBe("273845 years ago");
              // 2024-01-01T00:00:00Z projects to 2023-12-31T19:00:00-05:00 in UTC-5 (275760 - 2023 = 273737)
              expect(maxM5.toRelativeCalendar({ base: base2024Utc })).toBe("in 273737 years");

              // Custom zone returning NaN or throwing when projecting far base into receiver zone
              expect(endNan.toRelativeCalendar({ base: farBaseUtc })).toBe("next year");
              expect(endThrowing.toRelativeCalendar({ base: farBaseUtc })).toBe("next year");

              // Invalid receiver or invalid base returns null without throwing
              expect(invalidDt.toRelativeCalendar({ base: base2024Utc })).toBeNull();
              expect(base2024Utc.toRelativeCalendar({ base: invalidDt })).toBeNull();
            });
          }
        });
      });

      test("preserves DateTime#hasSame (#584) wall-clock contract and DateTime#toRelative() elapsed-time contract", () => {
        withFrozenNow(nowTs, () => {
          // #584: hasSame compares wall-clock fields across distinct zones
          const nyLate = DateTime.fromISO("2025-01-15T23:00:00-05:00", {
            setZone: true,
            locale: "en-US",
          });
          const utcSameInstant = DateTime.fromISO("2025-01-16T04:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          expect(nyLate.hasSame(utcSameInstant, "day")).toBe(false);
          expect(utcSameInstant.hasSame(nyLate, "day")).toBe(false);

          const nyNoon = DateTime.fromISO("2025-01-15T12:00:00-05:00", {
            setZone: true,
            locale: "en-US",
          });
          const utcNoon = DateTime.fromISO("2025-01-15T12:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          expect(nyNoon.hasSame(utcNoon, "day")).toBe(true);
          expect(nyNoon.hasSame(utcNoon, "hour")).toBe(true);

          const parisFold1 = DateTime.fromISO("2020-10-25T02:30:00+02:00", {
            zone: "Europe/Paris",
          });
          const berlinFold2 = DateTime.fromISO("2020-10-25T02:30:00+01:00", {
            zone: "Europe/Berlin",
          });
          expect(parisFold1.hasSame(berlinFold2, "hour")).toBe(true);
          expect(berlinFold2.hasSame(parisFold1, "hour")).toBe(true);

          // toRelative() remains strictly elapsed-time based and unaffected
          expect(utcSameInstant.toRelative({ base: nyLate })).toBe("in 0 seconds");
          expect(nyLate.toRelative({ base: utcSameInstant })).toBe("in 0 seconds");

          const nyEve = DateTime.fromISO("2025-12-31T12:00:00", {
            zone: "America/New_York",
            locale: "en-US",
          });
          const utcNewYear = DateTime.fromISO("2026-01-01T12:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          expect(utcNewYear.toRelative({ base: nyEve })).toBe("in 19 hours");
          expect(nyEve.toRelative({ base: utcNewYear })).toBe("19 hours ago");

          const utcBase = DateTime.fromISO("2025-01-15T00:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          const aklTomorrow = DateTime.fromISO("2025-01-16T13:30:00+13:00[Pacific/Auckland]", {
            setZone: true,
            locale: "en-US",
          });
          expect(aklTomorrow.toRelative({ base: utcBase })).toBe("in 1 day");
        });
      });
    });
  }
});
