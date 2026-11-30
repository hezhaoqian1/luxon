/* global test expect describe jest */

import { DateTime, IANAZone, Interval, Settings, Zone } from "../../src/luxon";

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

function expectConsistent(dt, expectedTs, expectedOffsetSec, expectedZone) {
  expect(dt.isValid).toBe(true);
  expect(dt.zoneName).toBe(expectedZone);
  expect(dt.toMillis()).toBe(expectedTs);
  expect(Math.round(dt.offset * 60)).toBe(expectedOffsetSec);
  expect(dt.offset).toBe(dt.zone.offset(dt.toMillis()));
  expect(dt.wasHole).toBe(false);
}

describe("pre-1973 sub-minute LMT fold disambiguation", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("America/St_Johns 1917-09-17 fold: Luxon toISO/fromISO, Temporal RFC 9557 rounded offset, fromFormat, fromObject, Interval.fromISO", () => {
        withFrozenNow(nowTs, () => {
          // Transition at 1917-09-17T04:30:52.000Z (-1650137348000):
          // -02:30:52 (-9052s) -> -03:30:52 (-12652s), fold wall [01:00:00.000, 01:59:59.999]
          const T = -1650137348000;
          const origSecondStart = DateTime.fromMillis(T, { zone: "America/St_Johns" });
          const origFirstEnd = DateTime.fromMillis(T - 1, { zone: "America/St_Johns" });

          const luxonSecondIso = origSecondStart.toISO({ extendedZone: true });
          expect(luxonSecondIso).toBe("1917-09-17T01:00:00.000-03:30[America/St_Johns]");

          // Luxon truncated offset (-03:30) at exact start of 2nd fold half
          const rtSecond = DateTime.fromISO(luxonSecondIso, { setZone: true });
          expectConsistent(rtSecond, T, -12652, "America/St_Johns");

          // setZone: false keeps exact epoch instant when converting to another zone
          const rtSecondUtc = DateTime.fromISO(luxonSecondIso, { zone: "utc", setZone: false });
          expect(rtSecondUtc.isValid).toBe(true);
          expect(rtSecondUtc.zoneName).toBe("UTC");
          expect(rtSecondUtc.toMillis()).toBe(T);

          // Temporal RFC 9557 rounded offset (-02:31) at end of 1st fold half
          const temporalFirstEnd = DateTime.fromISO(
            "1917-09-17T01:59:59.999-02:31[America/St_Johns]",
            { setZone: true }
          );
          expectConsistent(temporalFirstEnd, T - 1, -9052, "America/St_Johns");

          // Temporal RFC 9557 rounded offset (-03:31) at start of 2nd fold half
          const temporalSecondStart = DateTime.fromISO(
            "1917-09-17T01:00:00-03:31[America/St_Johns]",
            { setZone: true }
          );
          expectConsistent(temporalSecondStart, T, -12652, "America/St_Johns");

          // Luxon truncated offset (-02:30) at end of 1st fold half
          const luxonFirstIso = origFirstEnd.toISO({ extendedZone: true });
          expect(luxonFirstIso).toBe("1917-09-17T01:59:59.999-02:30[America/St_Johns]");
          expectConsistent(
            DateTime.fromISO(luxonFirstIso, { setZone: true }),
            T - 1,
            -9052,
            "America/St_Johns"
          );

          // DateTime.fromFormat with ZZ / ZZZ / Z + z
          const fmtZZ = DateTime.fromFormat(
            "1917-09-17 01:00:00 -03:30 America/St_Johns",
            "yyyy-MM-dd HH:mm:ss ZZ z",
            { setZone: true }
          );
          expectConsistent(fmtZZ, T, -12652, "America/St_Johns");

          const fmtZZZ = DateTime.fromFormat(
            "1917-09-17 01:59:59.999 -0231 America/St_Johns",
            "yyyy-MM-dd HH:mm:ss.SSS ZZZ z",
            { setZone: true }
          );
          expectConsistent(fmtZZZ, T - 1, -9052, "America/St_Johns");

          const fmtZ = DateTime.fromFormat(
            "1917-09-17 01:00:00 -3:30 America/St_Johns",
            "yyyy-MM-dd HH:mm:ss Z z",
            { setZone: true }
          );
          expectConsistent(fmtZ, T, -12652, "America/St_Johns");

          // DateTime.fromObject with explicit integer specificOffset
          const fromObjSecond = DateTime.fromObject(
            { year: 1917, month: 9, day: 17, hour: 1, minute: 0, second: 0, millisecond: 0 },
            { zone: "America/St_Johns", specificOffset: -210 }
          );
          expectConsistent(fromObjSecond, T, -12652, "America/St_Johns");

          const fromObjFirst = DateTime.fromObject(
            { year: 1917, month: 9, day: 17, hour: 1, minute: 59, second: 59, millisecond: 999 },
            { zone: "America/St_Johns", specificOffset: -151 }
          );
          expectConsistent(fromObjFirst, T - 1, -9052, "America/St_Johns");

          // Interval.fromISO across fold boundary
          const iv = Interval.fromISO(
            "1917-09-17T01:59:59.999-02:31[America/St_Johns]/1917-09-17T01:00:00.000-03:30[America/St_Johns]",
            { setZone: true }
          );
          expect(iv.isValid).toBe(true);
          expect(iv.start.toMillis()).toBe(T - 1);
          expect(iv.end.toMillis()).toBe(T);
          expect(iv.length("milliseconds")).toBe(1);
        });
      });

      test("Europe/Paris 1911-03-10 fold (+00:09:21 -> +00:00)", () => {
        withFrozenNow(nowTs, () => {
          // Transition at 1911-03-10T23:50:39.000Z (-1855958961000)
          const firstHalf = DateTime.fromISO("1911-03-10T23:59:51+00:09[Europe/Paris]", {
            setZone: true,
          });
          expectConsistent(firstHalf, Date.UTC(1911, 2, 10, 23, 50, 30), 561, "Europe/Paris");

          const firstEnd = DateTime.fromISO("1911-03-10T23:59:59.999+00:09[Europe/Paris]", {
            setZone: true,
          });
          expectConsistent(firstEnd, -1855958961001, 561, "Europe/Paris");

          const secondStart = DateTime.fromISO("1911-03-10T23:50:39.000+00:00[Europe/Paris]", {
            setZone: true,
          });
          expectConsistent(secondStart, -1855958961000, 0, "Europe/Paris");

          const secondHalf = DateTime.fromISO("1911-03-10T23:59:51+00:00[Europe/Paris]", {
            setZone: true,
          });
          expectConsistent(secondHalf, Date.UTC(1911, 2, 10, 23, 59, 51), 0, "Europe/Paris");

          // Format round-trip
          const fmtFirst = DateTime.fromFormat(
            "1911-03-10 23:59:51 +00:09 Europe/Paris",
            "yyyy-MM-dd HH:mm:ss ZZ z",
            { setZone: true }
          );
          expectConsistent(fmtFirst, Date.UTC(1911, 2, 10, 23, 50, 30), 561, "Europe/Paris");
        });
      });

      test("America/Santiago 1910-01-09 and America/Los_Angeles 1883-11-18 sub-minute folds", () => {
        withFrozenNow(nowTs, () => {
          // America/Santiago: 1910-01-10T04:42:45.000Z (-1892661435000), -04:42:45 (-16965s) -> -05:00 (-18000s)
          const santiagoTemporal = DateTime.fromISO(
            "1910-01-09T23:59:59.999-04:43[America/Santiago]",
            { setZone: true }
          );
          expectConsistent(santiagoTemporal, -1892661435001, -16965, "America/Santiago");

          const santiagoLuxon = DateTime.fromISO(
            "1910-01-09T23:59:59.999-04:42[America/Santiago]",
            { setZone: true }
          );
          expectConsistent(santiagoLuxon, -1892661435001, -16965, "America/Santiago");

          const santiagoSecond = DateTime.fromISO(
            "1910-01-09T23:42:45.000-05:00[America/Santiago]",
            { setZone: true }
          );
          expectConsistent(santiagoSecond, -1892661435000, -18000, "America/Santiago");

          // America/Los_Angeles: 1883-11-18T20:00:00.000Z (-2717640000000), -07:52:58 (-28378s) -> -08:00 (-28800s)
          const laTemporal = DateTime.fromISO(
            "1883-11-18T12:07:01.999-07:53[America/Los_Angeles]",
            { setZone: true }
          );
          expectConsistent(laTemporal, -2717640000001, -28378, "America/Los_Angeles");

          const laLuxon = DateTime.fromISO("1883-11-18T12:07:01.999-07:52[America/Los_Angeles]", {
            setZone: true,
          });
          expectConsistent(laLuxon, -2717640000001, -28378, "America/Los_Angeles");

          const laSecond = DateTime.fromISO("1883-11-18T12:00:00.000-08:00[America/Los_Angeles]", {
            setZone: true,
          });
          expectConsistent(laSecond, -2717640000000, -28800, "America/Los_Angeles");
        });
      });

      test("narrow (< 2 min) sub-minute folds where both offsets lie within 1 minute of the guess", () => {
        withFrozenNow(nowTs, () => {
          // Africa/Monrovia: 1919-03-01T00:43:08.000Z (-00:43:08 [-2588s] -> -00:44:30 [-2670s], 82s fold)
          const monroviaT = Date.UTC(1919, 2, 1, 0, 43, 8);
          expectConsistent(
            DateTime.fromISO("1919-02-28T23:58:38.000-00:44[Africa/Monrovia]", { setZone: true }),
            monroviaT,
            -2670,
            "Africa/Monrovia"
          );
          expectConsistent(
            DateTime.fromISO("1919-02-28T23:58:38-00:45[Africa/Monrovia]", { setZone: true }),
            monroviaT,
            -2670,
            "Africa/Monrovia"
          );
          expectConsistent(
            DateTime.fromISO("1919-02-28T23:59:59.999-00:43[Africa/Monrovia]", { setZone: true }),
            monroviaT - 1,
            -2588,
            "Africa/Monrovia"
          );

          // America/Panama: 1890-01-01T05:18:08.000Z (-05:18:08 [-19088s] -> -05:19:36 [-19176s], 88s fold)
          const panamaT = Date.UTC(1890, 0, 1, 5, 18, 8);
          expectConsistent(
            DateTime.fromISO("1889-12-31T23:58:32.000-05:19[America/Panama]", { setZone: true }),
            panamaT,
            -19176,
            "America/Panama"
          );
          expectConsistent(
            DateTime.fromISO("1889-12-31T23:58:32-05:20[America/Panama]", { setZone: true }),
            panamaT,
            -19176,
            "America/Panama"
          );
          expectConsistent(
            DateTime.fromISO("1889-12-31T23:59:59.999-05:18[America/Panama]", { setZone: true }),
            panamaT - 1,
            -19088,
            "America/Panama"
          );

          // America/Regina: 1905-09-01T06:58:36.000Z (-06:58:36 [-25116s] -> -07:00:00 [-25200s], 84s fold)
          const reginaT = Date.UTC(1905, 8, 1, 6, 58, 36);
          expectConsistent(
            DateTime.fromISO("1905-08-31T23:59:59.999-06:59[America/Regina]", { setZone: true }),
            reginaT - 1,
            -25116,
            "America/Regina"
          );
          expectConsistent(
            DateTime.fromISO("1905-08-31T23:58:36.000-07:00[America/Regina]", { setZone: true }),
            reginaT,
            -25200,
            "America/Regina"
          );

          // Africa/Algiers: 1891-03-15T23:47:48.000Z (+00:12:12 [+732s] -> +00:09:21 [+561s], both positive sub-minute)
          const algiersT = Date.UTC(1891, 2, 15, 23, 47, 48);
          expectConsistent(
            DateTime.fromISO("1891-03-15T23:59:59.999+00:12[Africa/Algiers]", { setZone: true }),
            algiersT - 1,
            732,
            "Africa/Algiers"
          );
          expectConsistent(
            DateTime.fromISO("1891-03-15T23:57:09.000+00:09[Africa/Algiers]", { setZone: true }),
            algiersT,
            561,
            "Africa/Algiers"
          );
        });
      });

      test("preserves unambiguous non-fold times, sub-minute gaps, and DateTime#set fold semantics", () => {
        withFrozenNow(nowTs, () => {
          // Australia/Lord_Howe 1895-01-31T13:23:40.000Z (+10:36:20 -> +10:00:00)
          // Fold wall window is [23:23:40.000, 23:59:59.999].
          const lhT = Date.UTC(1895, 0, 31, 13, 23, 40);
          const lhAtFoldStart = DateTime.fromMillis(lhT, { zone: "Australia/Lord_Howe" });
          expect(lhAtFoldStart.toISO({ extendedZone: true })).toBe(
            "1895-01-31T23:23:40.000+10:00[Australia/Lord_Howe]"
          );

          // Setting second: 30 targets 23:23:30, which is 10s BEFORE the fold starts and only exists at +10:36:20
          const lhBeforeFold = lhAtFoldStart.set({ second: 30 });
          expectConsistent(
            lhBeforeFold,
            Date.UTC(1895, 0, 31, 12, 47, 10),
            38180,
            "Australia/Lord_Howe"
          );

          // Setting second: 45 stays inside the fold and preserves the 2nd occurrence (+10:00)
          const lhInsideFold = lhAtFoldStart.set({ second: 45 });
          expectConsistent(lhInsideFold, lhT + 5000, 36000, "Australia/Lord_Howe");

          // Passing +10:00 for 23:23:30 (outside the fold) still resolves to the only valid offset +10:36:20
          const lhOutsideIso = DateTime.fromISO(
            "1895-01-31T23:23:30.000+10:00[Australia/Lord_Howe]",
            { setZone: true }
          );
          expectConsistent(
            lhOutsideIso,
            Date.UTC(1895, 0, 31, 12, 47, 10),
            38180,
            "Australia/Lord_Howe"
          );

          // Sub-minute gap: America/Goose_Bay 1935-03-30T03:30:52.000Z (-03:30:52 -> -03:30:00, 52s gap)
          const gbGap = DateTime.fromISO("1935-03-30T00:00:20.000-03:30[America/Goose_Bay]", {
            setZone: true,
          });
          expect(gbGap.isValid).toBe(true);
          expect(gbGap.wasHole).toBe(true);
          expect(gbGap.offset).toBe(-210);
          expect(gbGap.offset).toBe(gbGap.zone.offset(gbGap.toMillis()));
        });
      });

      test("handles custom non-universal sub-minute fold zones and adds zero extra offset probes for post-1973 IANAZone", () => {
        withFrozenNow(nowTs, () => {
          // Custom zone with asymmetric fold -318.4 -> -319.8:
          // -319 is Math.trunc(-319.8) (matches 2nd half), while -318.4 truncates & rounds to -318.
          const cutover = Date.UTC(2025, 5, 1, 12, 0, 0);
          class CustomSubMinuteFoldZone extends Zone {
            get type() {
              return "custom";
            }
            get name() {
              return "Custom/SubMinFold";
            }
            get isUniversal() {
              return false;
            }
            get isValid() {
              return true;
            }
            offsetName() {
              return "CSMF";
            }
            formatOffset() {
              return "-05:19";
            }
            offset(ts) {
              return ts < cutover ? -318.4 : -319.8;
            }
            equals(other) {
              return other.type === this.type && other.name === this.name;
            }
          }

          const customZone = new CustomSubMinuteFoldZone();
          // Fold starts at cutover with wall time = cutover + (-319.8 * 60000)
          const startDT = DateTime.fromMillis(cutover, { zone: customZone });
          const resolved = DateTime.fromObject(startDT.toObject(), {
            zone: customZone,
            specificOffset: -319,
          });
          expect(resolved.isValid).toBe(true);
          expect(resolved.toMillis()).toBe(cutover);
          expect(resolved.offset).toBe(-319.8);
          expect(resolved.wasHole).toBe(false);

          // Post-1973 built-in IANAZone should NOT issue an extra sub-minute probe on season flip
          const ny = IANAZone.create("America/New_York");
          const spy = jest.spyOn(ny, "offset");
          try {
            // Guess -300 (winter) for a July 2025 date (offset -240):
            // 1 call for offsetNow (overrideNow) + 2 calls in fixOffset (o2, o3) = 3 calls total
            const summer = DateTime.fromObject(
              { year: 2025, month: 7, day: 15, hour: 12, minute: 0, second: 0 },
              { zone: ny, specificOffset: -300, overrideNow: Date.UTC(2025, 0, 15, 12, 0, 0) }
            );
            expect(summer.isValid).toBe(true);
            expect(summer.offset).toBe(-240);
            expect(spy).toHaveBeenCalledTimes(3);
          } finally {
            spy.mockRestore();
          }
        });
      });
    });
  }
});
