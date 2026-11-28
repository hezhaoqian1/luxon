/* global test expect describe */
import { Duration, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const ORDERED_UNITS = [
  "years",
  "quarters",
  "months",
  "weeks",
  "days",
  "hours",
  "minutes",
  "seconds",
  "milliseconds",
];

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

function assertNormalizedInvariants(dur) {
  const obj = dur.toObject();
  const present = ORDERED_UNITS.filter((u) => u in obj);
  const signs = new Set();
  for (const u of present) {
    const v = obj[u];
    expect(Number.isFinite(v)).toBe(true);
    expect(Object.is(v, -0)).toBe(false);
    if (v > 0) signs.add(1);
    else if (v < 0) signs.add(-1);
  }
  expect(signs.size).toBeLessThanOrEqual(1);
  for (let i = 0; i < present.length - 1; i++) {
    expect(Number.isInteger(obj[present[i]])).toBe(true);
  }
}

describe("Duration normalize/shiftTo/rescale convergence and -0 cleanup (A2)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("borrows properly for sub-unit fractional values (0 < |val| < 1)", () => {
        withFrozenNow(nowTs, () => {
          const secMs = Duration.fromObject({ seconds: 1, milliseconds: -0.5 }).normalize();
          assertNormalizedInvariants(secMs);
          expect(secMs.toObject()).toEqual({ seconds: 0, milliseconds: 999.5 });
          expect(secMs.toFormat("s.SSS")).toBe("0.999");

          const hrMin = Duration.fromObject({ hours: 1, minutes: -0.5 }).normalize();
          assertNormalizedInvariants(hrMin);
          expect(hrMin.toObject()).toEqual({ hours: 0, minutes: 59.5 });

          const minSec = Duration.fromObject({ minutes: -1, seconds: 0.25 }).normalize();
          assertNormalizedInvariants(minSec);
          expect(minSec.toObject()).toEqual({ minutes: 0, seconds: -59.75 });

          const multiHop = Duration.fromObject({
            hours: 1,
            minutes: 0,
            seconds: -0.5,
          }).normalize();
          assertNormalizedInvariants(multiHop);
          expect(multiHop.toObject()).toEqual({ hours: 0, minutes: 59, seconds: 59.5 });
        });
      });

      test("longterm normalize, shiftTo, shiftToAll, and rescale preserve sign consistency, integer higher units, and strict idempotence", () => {
        withFrozenNow(nowTs, () => {
          const cases = [
            { months: 2, weeks: -1, days: -28 },
            { weeks: 21, quarters: 29.5, milliseconds: 28 },
            { quarters: -5.75, hours: -7, weeks: 16, months: 32 },
            { years: 1, months: -1, weeks: -3, days: -5 },
          ];

          for (const input of cases) {
            const d = Duration.fromObject(input, { conversionAccuracy: "longterm" });
            const origMs = d.toMillis();

            const n1 = d.normalize();
            const n2 = n1.normalize();
            assertNormalizedInvariants(n1);
            expect(n1.toMillis()).toBeCloseTo(origMs, 3);
            for (const [k, v] of Object.entries(n1.toObject())) {
              expect(n2.get(k)).toBeCloseTo(v, 6);
            }

            const all = d.shiftToAll();
            assertNormalizedInvariants(all);
            expect(all.toMillis()).toBeCloseTo(origMs, 3);

            const r1 = d.rescale();
            const r2 = r1.rescale();
            assertNormalizedInvariants(r1);
            expect(Object.keys(r2.toObject())).toEqual(Object.keys(r1.toObject()));
            for (const [k, v] of Object.entries(r1.toObject())) {
              expect(r2.get(k)).toBeCloseTo(v, 6);
            }
          }

          const specific = Duration.fromObject(
            { months: 2, weeks: -1, days: -28 },
            { conversionAccuracy: "longterm" }
          ).normalize();
          expect(specific.months).toBe(0);
          expect(specific.weeks).toBe(3);
          expect(specific.days).toBeCloseTo(4.87375, 5);
        });
      });

      test("shiftTo rolls combined multi-unit overflow into higher units and snaps near-integer float drift", () => {
        withFrozenNow(nowTs, () => {
          const rollover = Duration.fromObject(
            { months: -15, quarters: -15, seconds: 30, hours: -9, milliseconds: -24 },
            { conversionAccuracy: "longterm" }
          ).shiftTo("years", "weeks", "hours", "days");
          assertNormalizedInvariants(rollover);
          expect(rollover.years).toBe(-5);
          expect(rollover.weeks).toBe(0);
          expect(rollover.days).toBe(0);
          expect(rollover.hours).toBeCloseTo(-8.9916733333, 5);

          const snapCarry = Duration.fromObject(
            { weeks: 30.5 },
            { conversionAccuracy: "longterm" }
          ).shiftTo("months", "weeks", "days", "seconds", "milliseconds");
          assertNormalizedInvariants(snapCarry);
          expect(snapCarry.months).toBe(7);
          expect(snapCarry.weeks).toBe(0);
          expect(snapCarry.days).toBe(0);
          expect(snapCarry.seconds).toBe(38178);
          expect(snapCarry.milliseconds).toBeCloseTo(0, 6);
        });
      });

      test("does not emit -0, short-circuits empty {}, preserves locale, and guards non-finite overflow", () => {
        withFrozenNow(nowTs, () => {
          for (const input of [
            { hours: -0.5, minutes: 0 },
            { minutes: -0.25, seconds: -15.25 },
            { hours: -1, minutes: 60 },
            { hours: -0, minutes: -0 },
          ]) {
            assertNormalizedInvariants(Duration.fromObject(input).normalize());
          }

          const emptyNorm = Duration.fromObject({}, { locale: "fr" }).normalize();
          expect(emptyNorm.toObject()).toEqual({});
          expect(emptyNorm.locale).toBe("fr");

          const infShift = Duration.fromObject({ years: 1e308 }).shiftTo("milliseconds");
          expect(infShift.milliseconds).toBe(Infinity);
          expect(Number.isNaN(infShift.milliseconds)).toBe(false);

          const hugeNorm = Duration.fromObject({ years: 1e308, milliseconds: 0 }).normalize();
          expect(hugeNorm.years).toBe(1e308);
          expect(Object.is(hugeNorm.milliseconds, 0)).toBe(true);
        });
      });

      test("avoids over-snapping small remainders after exact integer conversions, snaps Pass 4b longterm boundaries, preserves large-finite normalization, and guards sub-1 custom matrix overflow", () => {
        withFrozenNow(nowTs, () => {
          // Exact integer conversions must not inflate float-snap tolerance and erase genuine remainders
          const keepSecInQ = Duration.fromObject({ months: 12000000000, seconds: 7 }).shiftTo(
            "years",
            "quarters"
          );
          expect(keepSecInQ.years).toBe(1000000000);
          expect(keepSecInQ.quarters).toBeCloseTo(7 / 7862400, 12);
          expect(keepSecInQ.quarters).toBeGreaterThan(0);

          const keepSecInM = Duration.fromObject({ years: 1000000000, seconds: 2 }).shiftTo(
            "quarters",
            "months"
          );
          expect(keepSecInM.quarters).toBe(4000000000);
          expect(keepSecInM.months).toBeCloseTo(2 / 2592000, 12);
          expect(keepSecInM.months).toBeGreaterThan(0);

          const keepTinyMs = Duration.fromObject({
            years: 100,
            days: 365,
            seconds: 5e-10,
          }).shiftTo("years", "milliseconds");
          expect(keepTinyMs.years).toBe(101);
          expect(keepTinyMs.milliseconds).toBeCloseTo(5e-7, 15);
          expect(keepTinyMs.milliseconds).toBeGreaterThan(0);

          // Pass 4b longterm exact boundaries snap residue and carry cleanly
          const exactLongYear = Duration.fromObject(
            { years: 0, weeks: 52, days: 1, hours: 5.82 },
            { conversionAccuracy: "longterm" }
          ).normalize();
          expect(exactLongYear.toObject()).toEqual({ years: 1, weeks: 0, days: 0, hours: 0 });

          const exactLongQDay = Duration.fromObject(
            { quarters: 0, weeks: 13, days: 1, hours: 7.455 },
            { conversionAccuracy: "longterm" }
          ).normalize();
          expect(exactLongQDay.toObject()).toEqual({ quarters: 1, weeks: 0, days: 1, hours: 0 });

          // Pass 4a non-exact single-unit carries also track conversion scale so downstream snapping carries cleanly
          const pass4aMonths = Duration.fromObject(
            { months: 0, days: 30, hours: 24, minutes: 0, seconds: 6, milliseconds: 0 },
            { conversionAccuracy: "longterm" }
          ).normalize();
          expect(pass4aMonths.toObject()).toEqual({
            months: 1,
            days: 0,
            hours: 13,
            minutes: 31,
            seconds: 0,
            milliseconds: 0,
          });

          const pass4aYears = Duration.fromObject(
            { years: 0, days: 365, hours: 24, minutes: 0, seconds: 12 },
            { conversionAccuracy: "longterm" }
          ).normalize();
          expect(pass4aYears.toObject()).toEqual({
            years: 1,
            days: 0,
            hours: 18,
            minutes: 11,
            seconds: 0,
          });

          const pass4aNegYears = Duration.fromObject(
            { years: 0, days: -365, hours: -24, minutes: 0, seconds: -12 },
            { conversionAccuracy: "longterm" }
          ).normalize();
          expect(pass4aNegYears.toObject()).toEqual({
            years: -1,
            days: 0,
            hours: -18,
            minutes: -11,
            seconds: 0,
          });

          const pass4aQuarters = Duration.fromObject(
            { quarters: 0, days: 91, hours: 24, minutes: 0, seconds: 18, milliseconds: 0 },
            { conversionAccuracy: "longterm" }
          ).normalize();
          expect(pass4aQuarters.toObject()).toEqual({
            quarters: 1,
            days: 0,
            hours: 16,
            minutes: 33,
            seconds: 0,
            milliseconds: 0,
          });

          // Pass 1 non-exact up-conversions mark touched units so both lastUnit & intermediate units snap cleanly
          expect(
            Duration.fromObject({ days: 220.058125 }, { conversionAccuracy: "longterm" })
              .shiftTo("months", "weeks", "days")
              .toObject()
          ).toEqual({ months: 7, weeks: 1, days: 0 });
          expect(
            Duration.fromObject({ days: -220.058125 }, { conversionAccuracy: "longterm" })
              .shiftTo("months", "weeks", "days")
              .toObject()
          ).toEqual({ months: -7, weeks: -1, days: 0 });
          expect(
            Duration.fromObject({ hours: 25590.975 }, { conversionAccuracy: "longterm" })
              .shiftTo("months", "days", "hours")
              .toObject()
          ).toEqual({ months: 35, days: 1, hours: 0 });
          expect(
            Duration.fromObject({ minutes: 7889238 }, { conversionAccuracy: "longterm" })
              .shiftTo("years", "minutes")
              .toObject()
          ).toEqual({ years: 15, minutes: 0 });
          expect(
            Duration.fromObject({ minutes: 7889238 }, { conversionAccuracy: "longterm" })
              .shiftTo("years", "minutes", "milliseconds")
              .toObject()
          ).toEqual({ years: 15, minutes: 0, milliseconds: 0 });

          // Large finite Durations where lastUnitTotal overflows to Infinity still normalize signs & overflow idempotently
          const hugeMixed = Duration.fromObject({
            years: 1e300,
            milliseconds: -500,
          }).normalize();
          assertNormalizedInvariants(hugeMixed);
          expect(hugeMixed.years).toBe(1e300);
          expect(hugeMixed.milliseconds).toBeGreaterThan(0);

          const hugeOverflow = Duration.fromObject({
            years: 1e305,
            days: 300,
            hours: 2400,
          }).normalize();
          expect(hugeOverflow.toObject()).toEqual({ years: 1e305, days: 35, hours: 0 });
          expect(hugeOverflow.normalize().toObject()).toEqual(hugeOverflow.toObject());

          // Sub-1 custom matrix factors that overflow av / conv must not produce NaN
          const tinyMatrix = {
            hours: { minutes: 1e-320, seconds: 1e-320 },
            minutes: { seconds: 1 },
          };
          const tinyNorm = Duration.fromObject(
            { hours: 1, minutes: -30, seconds: 15 },
            { matrix: tinyMatrix }
          ).normalize();
          for (const v of Object.values(tinyNorm.toObject())) {
            expect(Number.isNaN(v)).toBe(false);
          }

          // Duplicate & unordered shiftTo target units emit canonical orderedUnits key order
          const dupOrder = Duration.fromObject({ seconds: 3661 }).shiftTo(
            "seconds",
            "hours",
            "seconds",
            "minutes"
          );
          expect(Object.keys(dupOrder.toObject())).toEqual(["hours", "minutes", "seconds"]);
          expect(dupOrder.toObject()).toEqual({ hours: 1, minutes: 1, seconds: 1 });
        });
      });
    });
  }
});
