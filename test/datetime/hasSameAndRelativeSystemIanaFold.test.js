/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Interval, Settings, Zone } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function withFrozenNow(nowTs, fn) {
  const oldNow = Settings.now;
  const oldDefaultZone = Settings.defaultZone;
  const oldDefaultLocale = Settings.defaultLocale;
  const oldThrowOnInvalid = Settings.throwOnInvalid;
  try {
    Settings.now = () => nowTs;
    Settings.defaultZone = "system";
    Settings.defaultLocale = null;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldDefaultZone;
    Settings.defaultLocale = oldDefaultLocale;
    Settings.throwOnInvalid = oldThrowOnInvalid;
    Settings.resetCaches();
  }
}

function runSouthernHemisphereSystemIanaCheck(tz, nowTs, scriptBody) {
  const script = `
import assert from "assert";
const { DateTime, Interval, Settings } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
Settings.now = () => ${nowTs};
Settings.defaultZone = "system";
Settings.defaultLocale = "en-US";
Settings.resetCaches();
${scriptBody}
`;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    env: { ...process.env, TZ: tz },
    stdio: "pipe",
    encoding: "utf8",
  });
}

describe("DateTime#hasSame and DateTime#toRelativeCalendar across equivalent SystemZone and IANAZone DST folds", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("distinguishes fall-back fold occurrences between SystemZone and IANAZone in America/New_York without breaking zone.equals or cross-zone semantics", () => {
        withFrozenNow(nowTs, () => {
          const a = DateTime.fromISO("2020-11-01T01:30:00-04:00", {
            zone: "local",
            locale: "en-US",
          });
          const b = DateTime.fromISO("2020-11-01T01:30:00-05:00", {
            zone: "America/New_York",
            locale: "en-US",
          });
          const bSame = DateTime.fromISO("2020-11-01T01:30:00-04:00", {
            zone: "America/New_York",
            locale: "en-US",
          });

          // Only meaningful when local SystemZone is America/New_York (Jest default TZ)
          if (a.zoneName === "America/New_York") {
            for (const unit of ["hour", "minute", "second", "millisecond"]) {
              expect(a.hasSame(b, unit)).toBe(false);
              expect(b.hasSame(a, unit)).toBe(false);
              expect(a.hasSame(bSame, unit)).toBe(true);
              expect(bSame.hasSame(a, unit)).toBe(true);
            }
            for (const unit of ["day", "month", "year"]) {
              expect(a.hasSame(b, unit)).toBe(true);
              expect(b.hasSame(a, unit)).toBe(true);
            }

            expect(b.toRelativeCalendar({ base: a, unit: "hours" })).toBe("in 1 hour");
            expect(a.toRelativeCalendar({ base: b, unit: "hours" })).toBe("1 hour ago");
            expect(b.toRelativeCalendar({ base: a, unit: "minutes" })).toBe("in 60 minutes");
            expect(b.toRelativeCalendar({ base: a, unit: "seconds" })).toBe("in 3600 seconds");
            expect(Interval.fromDateTimes(a, b).hasSame("hour")).toBe(false);
            expect(Interval.fromDateTimes(a, b).hasSame("day")).toBe(true);

            // Preserve intentional SystemZone !== IANAZone identity semantics
            expect(a.equals(bSame)).toBe(false);
            expect(a.setZone("America/New_York").zone.type).toBe("iana");
          }

          // Cross-zone #584 wall-clock semantics remain intact across distinct zones
          const nyEarly = DateTime.fromISO("2020-11-01T01:30:00-04:00", {
            zone: "America/New_York",
          });
          const nyLate = DateTime.fromISO("2020-11-01T01:30:00-05:00", {
            zone: "America/New_York",
          });
          const chiEarly = DateTime.fromISO("2020-11-01T01:30:00-05:00", {
            zone: "America/Chicago",
          });
          const chiLate = DateTime.fromISO("2020-11-01T01:30:00-06:00", {
            zone: "America/Chicago",
          });
          for (const ny of [nyEarly, nyLate]) {
            for (const chi of [chiEarly, chiLate]) {
              expect(ny.hasSame(chi, "hour")).toBe(true);
              expect(chi.hasSame(ny, "hour")).toBe(true);
            }
          }

          const utcFixed = DateTime.fromISO("2020-11-01T01:30:00Z", { zone: "utc" });
          const utcIana = DateTime.fromISO("2020-11-01T01:30:00Z", { zone: "UTC" });
          expect(nyEarly.hasSame(utcFixed, "hour")).toBe(true);
          expect(utcFixed.hasSame(nyEarly, "hour")).toBe(true);
          expect(nyLate.hasSame(utcIana, "hour")).toBe(true);
          expect(utcIana.hasSame(nyLate, "hour")).toBe(true);

          // Distinct non-alias IANA zones sharing a DST fold must preserve #584 cross-zone
          // wall-clock semantics and transitivity (e.g. Europe/Paris vs Europe/Berlin,
          // America/New_York vs America/Toronto, Australia/Sydney vs Australia/Melbourne)
          for (const [isoA, zoneA, isoB, zoneB] of [
            [
              "2020-10-25T02:30:00+02:00",
              "Europe/Paris",
              "2020-10-25T02:30:00+01:00",
              "Europe/Berlin",
            ],
            [
              "2024-11-03T01:30:00-04:00",
              "America/New_York",
              "2024-11-03T01:30:00-05:00",
              "America/Toronto",
            ],
            [
              "2024-04-07T02:30:00+11:00",
              "Australia/Sydney",
              "2024-04-07T02:30:00+10:00",
              "Australia/Melbourne",
            ],
            [
              "2024-10-27T01:30:00+01:00",
              "Europe/London",
              "2024-10-27T01:30:00+00:00",
              "Atlantic/Canary",
            ],
          ]) {
            const dtA = DateTime.fromISO(isoA, { zone: zoneA, locale: "en-US" });
            const dtB = DateTime.fromISO(isoB, { zone: zoneB, locale: "en-US" });
            expect(dtA.hasSame(dtB, "hour")).toBe(true);
            expect(dtB.hasSame(dtA, "hour")).toBe(true);
            // toRelativeCalendar projects base into the receiver's zone, so distinct fold
            // occurrences 1 hour apart yield "in 1 hour" while hasSame keeps #584 semantics.
            expect(dtB.toRelativeCalendar({ base: dtA, unit: "hours" })).toBe("in 1 hour");
            expect(Interval.fromDateTimes(dtA, dtB).hasSame("hour")).toBe(true);
          }
        });
      });

      test("canonicalizes IANA/CLDR zone aliases across SystemZone and IANAZone in hasSame and toRelativeCalendar, and shifts sub-second universal zones in seconds", () => {
        withFrozenNow(nowTs, () => {
          // 1. IANAZone vs IANAZone canonical aliases on DST folds & midnight transitions
          const lhA = DateTime.fromISO("2024-04-07T01:45:00+11:00", {
            zone: "Australia/Lord_Howe",
            locale: "en-US",
          });
          const lhB = DateTime.fromISO("2024-04-07T01:45:00+10:30", {
            zone: "Australia/LHI",
            locale: "en-US",
          });
          expect(lhA.hasSame(lhB, "hour")).toBe(false);
          expect(lhB.hasSame(lhA, "hour")).toBe(false);
          expect(lhB.toRelativeCalendar({ base: lhA, unit: "hours" })).toBe("in 1 hour");
          expect(lhA.toRelativeCalendar({ base: lhB, unit: "hours" })).toBe("1 hour ago");

          const lhSpringBase = DateTime.fromISO("2024-10-06T03:45:00+11:00", {
            zone: "Australia/Lord_Howe",
            locale: "en-US",
          });
          const lhSpringPrev = DateTime.fromISO("2024-10-06T02:45:00+11:00", {
            zone: "Australia/LHI",
            locale: "en-US",
          });
          expect(lhSpringPrev.toRelativeCalendar({ base: lhSpringBase, unit: "hours" })).toBe(
            "1 hour ago"
          );

          const havA = DateTime.fromISO("2024-03-10T12:00:00", {
            zone: "Cuba",
            locale: "en-US",
          });
          const havB = DateTime.fromISO("2024-03-11T12:00:00", {
            zone: "America/Havana",
            locale: "en-US",
          });
          expect(havA.toRelativeCalendar({ base: havB })).toBe("yesterday");
          expect(havB.toRelativeCalendar({ base: havA })).toBe("tomorrow");

          const spA = DateTime.fromISO("2018-11-04T01:00:00-02:00", {
            zone: "Brazil/East",
            locale: "en-US",
          });
          const spB = DateTime.fromISO("2018-11-05T00:00:00-02:00", {
            zone: "America/Sao_Paulo",
            locale: "en-US",
          });
          expect(spB.toRelativeCalendar({ base: spA })).toBe("tomorrow");
          expect(spA.toRelativeCalendar({ base: spB })).toBe("yesterday");

          const chA = DateTime.fromISO("2024-09-29T02:50:00+12:45", {
            zone: "NZ-CHAT",
            locale: "en-US",
          });
          const chB = DateTime.fromISO("2024-09-29T03:15:00+12:45", {
            zone: "Pacific/Chatham",
            locale: "en-US",
          });
          expect(chB.toRelativeCalendar({ base: chA, unit: "hours" })).toBe("in 1 hour");
          expect(chA.toRelativeCalendar({ base: chB, unit: "hours" })).toBe("1 hour ago");

          const kyivA = DateTime.fromISO("1981-04-01T12:00:00", {
            zone: "Europe/Kyiv",
            locale: "en-US",
          });
          const kyivB = DateTime.fromISO("1981-04-02T12:00:00", {
            zone: "Europe/Kiev",
            locale: "en-US",
          });
          expect(kyivA.toRelativeCalendar({ base: kyivB })).toBe("yesterday");
          expect(kyivB.toRelativeCalendar({ base: kyivA })).toBe("tomorrow");

          // 2. SystemZone vs IANAZone canonical aliases (incl. TZ=Europe/Kyiv -> SystemZone.name Europe/Kiev)
          expect(() =>
            runSouthernHemisphereSystemIanaCheck(
              "America/Havana",
              nowTs,
              `
              const baseSys = DateTime.fromISO("2024-03-11T12:00:00", { locale: "en-US" });
              const prevAlias = DateTime.fromISO("2024-03-10T12:00:00", { zone: "Cuba", locale: "en-US" });
              assert.strictEqual(prevAlias.toRelativeCalendar({ base: baseSys }), "yesterday");
              assert.strictEqual(baseSys.toRelativeCalendar({ base: prevAlias }), "tomorrow");
            `
            )
          ).not.toThrow();

          expect(() =>
            runSouthernHemisphereSystemIanaCheck(
              "Australia/Lord_Howe",
              nowTs,
              `
              const lhBase = DateTime.fromISO("2024-10-06T03:45:00+11:00", { locale: "en-US" });
              const lhPrev = DateTime.fromISO("2024-10-06T02:45:00+11:00", { zone: "Australia/LHI", locale: "en-US" });
              assert.strictEqual(lhPrev.toRelativeCalendar({ base: lhBase, unit: "hours" }), "1 hour ago");
              assert.strictEqual(lhBase.toRelativeCalendar({ base: lhPrev, unit: "hours" }), "in 1 hour");
            `
            )
          ).not.toThrow();

          expect(() =>
            runSouthernHemisphereSystemIanaCheck(
              "Europe/Kyiv",
              nowTs,
              `
              const sysKiev = DateTime.fromISO("1981-04-02T12:00:00", { locale: "en-US" });
              const ianaKyiv = DateTime.fromISO("1981-04-01T12:00:00", { zone: "Europe/Kyiv", locale: "en-US" });
              assert.strictEqual(ianaKyiv.toRelativeCalendar({ base: sysKiev }), "yesterday");
              assert.strictEqual(sysKiev.toRelativeCalendar({ base: ianaKyiv }), "tomorrow");
            `
            )
          ).not.toThrow();

          // 3. Custom universal Zone with positive (+500ms) and negative (-500ms) sub-second offsets
          class SubSecondUniversalZone extends Zone {
            constructor(offsetMinutes) {
              super();
              this._offset = offsetMinutes;
            }
            get type() {
              return "halfsec";
            }
            get name() {
              return `SubSec(${this._offset})`;
            }
            get isUniversal() {
              return true;
            }
            get isValid() {
              return true;
            }
            offset() {
              return this._offset;
            }
            offsetName() {
              return "HS";
            }
            formatOffset() {
              return "+00:00";
            }
            equals(other) {
              return other === this;
            }
          }
          const hs = new SubSecondUniversalZone(1 / 120);
          const t0 = DateTime.fromMillis(0, { zone: hs, locale: "en-US" });
          const t500 = DateTime.fromMillis(500, { zone: hs, locale: "en-US" });
          const t1500 = DateTime.fromMillis(1500, { zone: hs, locale: "en-US" });
          expect(t500.hasSame(t0, "second")).toBe(false);
          expect(t500.toRelativeCalendar({ base: t0, unit: "seconds" })).toBe("in 1 second");
          expect(t0.toRelativeCalendar({ base: t500, unit: "seconds" })).toBe("1 second ago");
          expect(t1500.toRelativeCalendar({ base: t0, unit: "seconds" })).toBe("in 2 seconds");
          expect(t0.toRelativeCalendar({ base: t1500, unit: "seconds" })).toBe("2 seconds ago");

          const hsNeg = new SubSecondUniversalZone(-1 / 120);
          const n0 = DateTime.fromMillis(1000, { zone: hsNeg, locale: "en-US" }); // local 00:00:00.500
          const n500 = DateTime.fromMillis(1500, { zone: hsNeg, locale: "en-US" }); // local 00:00:01.000
          expect(n500.hasSame(n0, "second")).toBe(false);
          expect(n500.toRelativeCalendar({ base: n0, unit: "seconds" })).toBe("in 1 second");
          expect(n0.toRelativeCalendar({ base: n500, unit: "seconds" })).toBe("1 second ago");

          // 4. Object.prototype.dateStyle = "bogus" pollution must not break cold canonicalizeZoneName
          const usEastFold1 = DateTime.fromISO("2024-11-03T01:30:00-04:00", {
            zone: "US/Eastern",
            locale: "en-US",
          });
          const nyFold2 = DateTime.fromISO("2024-11-03T01:30:00-05:00", {
            zone: "America/New_York",
            locale: "en-US",
          });
          Object.defineProperty(Object.prototype, "dateStyle", {
            configurable: true,
            writable: true,
            value: "bogus",
          });
          try {
            expect(usEastFold1.hasSame(nyFold2, "hour")).toBe(false);
            expect(nyFold2.hasSame(usEastFold1, "hour")).toBe(false);
          } finally {
            delete Object.prototype.dateStyle;
          }
        });
      });

      test("preserves exact SystemZone vs IANAZone toRelativeCalendar and hasSame across Southern Hemisphere DST transitions", () => {
        expect(() =>
          runSouthernHemisphereSystemIanaCheck(
            "America/Sao_Paulo",
            nowTs,
            `
            const baseLocal = DateTime.fromISO("2018-11-04T01:00:00-02:00", { zone: "local", locale: "en-US" });
            const nextIana = DateTime.fromISO("2018-11-05T00:00:00-02:00", { zone: "America/Sao_Paulo", locale: "en-US" });
            assert.strictEqual(nextIana.toRelativeCalendar({ base: baseLocal }), "tomorrow");
            assert.strictEqual(baseLocal.toRelativeCalendar({ base: nextIana }), "yesterday");
          `
          )
        ).not.toThrow();

        expect(() =>
          runSouthernHemisphereSystemIanaCheck(
            "Australia/Lord_Howe",
            nowTs,
            `
            const a = DateTime.fromISO("2024-04-07T01:45:00+11:00", { zone: "local", locale: "en-US" });
            const b = DateTime.fromISO("2024-04-07T01:45:00+10:30", { zone: "Australia/Lord_Howe", locale: "en-US" });
            assert.strictEqual(a.hasSame(b, "hour"), false);
            assert.strictEqual(b.hasSame(a, "hour"), false);
            assert.strictEqual(a.hasSame(b, "day"), true);
            assert.strictEqual(b.toRelativeCalendar({ base: a, unit: "hours" }), "in 1 hour");

            const baseLocal = DateTime.fromISO("2024-04-07T01:45:00+10:30", { zone: "local", locale: "en-US" });
            const laterIana = DateTime.fromISO("2024-04-07T02:15:00+10:30", { zone: "Australia/Lord_Howe", locale: "en-US" });
            assert.strictEqual(baseLocal.toRelativeCalendar({ base: laterIana, unit: "hours" }), "1 hour ago");
          `
          )
        ).not.toThrow();

        // Historical pre-1973 sub-minute LMT fold between SystemZone and IANAZone
        // (America/New_York 1883-11-18 -04:56:02 -> -05:00:00 and Europe/Paris 1911-03-11 +00:09:21 -> +00:00:00)
        expect(() =>
          runSouthernHemisphereSystemIanaCheck(
            "America/New_York",
            nowTs,
            `
            const sysPre = DateTime.fromMillis(Date.UTC(1883, 10, 18, 16, 58, 0), { zone: "local", locale: "en-US" });
            const ianaPost = DateTime.fromMillis(Date.UTC(1883, 10, 18, 17, 2, 0), { zone: "America/New_York", locale: "en-US" });
            const ianaSame = DateTime.fromMillis(Date.UTC(1883, 10, 18, 16, 58, 0), { zone: "America/New_York", locale: "en-US" });
            const sysEarlier = DateTime.fromMillis(Date.UTC(1883, 10, 18, 16, 56, 30), { zone: "local", locale: "en-US" });

            for (const unit of ["hour", "minute", "second", "millisecond"]) {
              assert.strictEqual(sysPre.hasSame(ianaPost, unit), false);
              assert.strictEqual(ianaPost.hasSame(sysPre, unit), false);
            }
            assert.strictEqual(sysPre.hasSame(ianaPost, "day"), true);
            assert.strictEqual(ianaPost.toRelativeCalendar({ base: sysPre, unit: "minutes" }), "in 5 minutes");
            assert.strictEqual(sysPre.toRelativeCalendar({ base: ianaPost, unit: "minutes" }), "5 minutes ago");
            assert.strictEqual(ianaPost.toRelativeCalendar({ base: sysPre, unit: "hours" }), "in 1 hour");
            assert.strictEqual(sysPre.toRelativeCalendar({ base: ianaPost, unit: "hours" }), "1 hour ago");
            assert.strictEqual(Interval.fromDateTimes(sysPre, ianaPost).hasSame("hour"), false);
            assert.strictEqual(Interval.fromDateTimes(sysPre, ianaPost).hasSame("minute"), false);
            assert.strictEqual(Interval.fromDateTimes(sysPre, ianaPost).hasSame("day"), true);

            // Same-regime LMT (no transition between instants) must stay true across hour/minute
            assert.strictEqual(sysPre.hasSame(ianaSame, "hour"), true);
            assert.strictEqual(ianaSame.hasSame(sysPre, "hour"), true);
            assert.strictEqual(sysEarlier.hasSame(ianaSame, "hour"), true);
            assert.strictEqual(ianaSame.hasSame(sysEarlier, "hour"), true);

            // Stale dt.o must not match via sameEffectiveZone (falls back to wall-clock hour 12 === 12)
            const staleSys = Object.assign(Object.create(Object.getPrototypeOf(sysPre)), sysPre, { o: -297 });
            assert.strictEqual(staleSys.hasSame(ianaPost, "hour"), true);
          `
          )
        ).not.toThrow();

        expect(() =>
          runSouthernHemisphereSystemIanaCheck(
            "Europe/Paris",
            nowTs,
            `
            const sysPre = DateTime.fromMillis(Date.UTC(1911, 2, 10, 23, 46, 0), { zone: "local", locale: "en-US" });
            const ianaPost = DateTime.fromMillis(Date.UTC(1911, 2, 10, 23, 55, 0), { zone: "Europe/Paris", locale: "en-US" });
            const ianaSame = DateTime.fromMillis(Date.UTC(1911, 2, 10, 23, 46, 0), { zone: "Europe/Paris", locale: "en-US" });
            const sysEarlier = DateTime.fromMillis(Date.UTC(1911, 2, 10, 23, 44, 0), { zone: "local", locale: "en-US" });

            for (const unit of ["hour", "minute", "second", "millisecond"]) {
              assert.strictEqual(sysPre.hasSame(ianaPost, unit), false);
              assert.strictEqual(ianaPost.hasSame(sysPre, unit), false);
            }
            assert.strictEqual(sysPre.hasSame(ianaPost, "day"), true);
            assert.strictEqual(ianaPost.toRelativeCalendar({ base: sysPre, unit: "minutes" }), "in 10 minutes");
            assert.strictEqual(sysPre.toRelativeCalendar({ base: ianaPost, unit: "minutes" }), "10 minutes ago");
            assert.strictEqual(ianaPost.toRelativeCalendar({ base: sysPre, unit: "hours" }), "in 1 hour");
            assert.strictEqual(sysPre.toRelativeCalendar({ base: ianaPost, unit: "hours" }), "1 hour ago");
            assert.strictEqual(Interval.fromDateTimes(sysPre, ianaPost).hasSame("hour"), false);
            assert.strictEqual(Interval.fromDateTimes(sysPre, ianaPost).hasSame("minute"), false);
            assert.strictEqual(Interval.fromDateTimes(sysPre, ianaPost).hasSame("day"), true);

            // Same-regime positive LMT (+00:09 vs +00:09:21) must stay true across hour/minute despite sub-minute truncation
            assert.strictEqual(sysPre.hasSame(ianaSame, "hour"), true);
            assert.strictEqual(ianaSame.hasSame(sysPre, "hour"), true);
            assert.strictEqual(sysPre.hasSame(ianaSame, "minute"), true);
            assert.strictEqual(ianaSame.hasSame(sysPre, "minute"), true);
            assert.strictEqual(sysEarlier.hasSame(ianaSame, "hour"), true);
            assert.strictEqual(ianaSame.hasSame(sysEarlier, "hour"), true);
          `
          )
        ).not.toThrow();

        expect(() =>
          runSouthernHemisphereSystemIanaCheck(
            "Pacific/Chatham",
            nowTs,
            `
            const baseLocal = DateTime.fromISO("2024-09-29T02:50:00+12:45", { zone: "local", locale: "en-US" });
            const laterIana = DateTime.fromISO("2024-09-29T03:15:00+12:45", { zone: "Pacific/Chatham", locale: "en-US" });
            assert.strictEqual(laterIana.toRelativeCalendar({ base: baseLocal, unit: "hours" }), "in 1 hour");
          `
          )
        ).not.toThrow();
      });
    });
  }
});
