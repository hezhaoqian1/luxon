/* global test expect describe */

import { DateTime, IANAZone, Info, Settings, SystemZone } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(nowTs, fn) {
  const oldNow = Settings.now;
  const oldZone = Settings.defaultZone;
  const oldLocale = Settings.defaultLocale;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => nowTs;
    Settings.defaultZone = "system";
    Settings.defaultLocale = null;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldZone;
    Settings.defaultLocale = oldLocale;
    Settings.throwOnInvalid = oldThrow;
    Settings.resetCaches();
  }
}

function withObjectProtoProp(prop, value, fn) {
  Object.defineProperty(Object.prototype, prop, {
    configurable: true,
    writable: true,
    value,
  });
  try {
    return fn();
  } finally {
    delete Object.prototype[prop];
  }
}

describe("Internal Intl formatter and lookup isolation against Object.prototype pollution", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("isolates IANAZone makeDTF, typeToPos, and normalizeZone against Object.prototype pollution", () => {
        withFrozenNow(nowTs, () => {
          const winterTs = Date.UTC(2024, 0, 15, 12, 0, 0);

          // 1. Object.prototype.numberingSystem = "arab" must not poison dtfCache or break offset()
          withObjectProtoProp("numberingSystem", "arab", () => {
            expect(IANAZone.create("America/Denver").offset(winterTs)).toBe(-420);
            expect(DateTime.fromMillis(winterTs, { zone: "America/Denver" }).isValid).toBe(true);
          });
          expect(IANAZone.create("America/Denver").offset(winterTs)).toBe(-420);

          // 2. Object.prototype.calendar = "hebrew" / "buddhist" must not poison dtfCache or zoneOffsetGuessCache
          Settings.resetCaches();
          withObjectProtoProp("calendar", "hebrew", () => {
            expect(IANAZone.create("America/Chicago").offset(winterTs)).toBe(-360);
            expect(DateTime.fromMillis(winterTs, { zone: "America/Chicago" }).isValid).toBe(true);
          });
          expect(IANAZone.create("America/Chicago").offset(winterTs)).toBe(-360);

          Settings.resetCaches();
          const summerTs = Date.UTC(2024, 6, 15, 12, 0, 0);
          withObjectProtoProp("calendar", "buddhist", () => {
            const dt = DateTime.local(2024, 6, 15, 12, 0, { zone: "America/New_York" });
            expect(dt.isValid).toBe(true);
            expect(dt.year).toBe(2024);
            expect(dt.offset).toBe(-240);
          });
          expect(DateTime.fromMillis(summerTs, { zone: "America/New_York" }).toISO()).toBe(
            "2024-07-15T08:00:00.000-04:00"
          );
          IANAZone.resetCache();
          // zoneOffsetGuessCache must not hold a bogus offset from buddhist calendar
          const expectedFoldOffset = season === "summer" ? -240 : -300;
          expect(DateTime.local(2024, 11, 3, 1, 30, { zone: "America/New_York" }).offset).toBe(
            expectedFoldOffset
          );

          // 3. Object.prototype.dateStyle = "short" must not throw TypeError in makeDTF
          Settings.resetCaches();
          withObjectProtoProp("dateStyle", "short", () => {
            expect(IANAZone.create("Europe/Paris").offset(winterTs)).toBe(60);
          });

          // 4. Object.prototype.literal = 0 must not corrupt partsOffset via typeToPos
          Settings.resetCaches();
          withObjectProtoProp("literal", 0, () => {
            expect(IANAZone.create("Asia/Tokyo").offset(winterTs)).toBe(540);
          });

          // 5. Object.prototype.hourCycle / dateStyle / localeMatcher = "bogus" must not poison ianaZoneCache via normalizeZone
          Settings.resetCaches();
          withObjectProtoProp("hourCycle", "bogus", () => {
            expect(IANAZone.isValidZone("Australia/Sydney")).toBe(true);
            const syd = IANAZone.create("Australia/Sydney");
            expect(syd.isValid).toBe(true);
            expect(syd.offset(winterTs)).toBe(660);
          });
          expect(IANAZone.create("Australia/Sydney").isValid).toBe(true);

          Settings.resetCaches();
          withObjectProtoProp("localeMatcher", "bogus", () => {
            expect(IANAZone.isValidZone("Europe/Paris")).toBe(true);
            expect(IANAZone.create("Europe/Paris").isValid).toBe(true);
          });
          expect(DateTime.fromMillis(summerTs, { zone: "Europe/Paris" }).isValid).toBe(true);

          Settings.resetCaches();
          withObjectProtoProp("dateStyle", "bogus", () => {
            expect(IANAZone.normalizeZone("Pacific/Chatham")).toBe("Pacific/Chatham");
            expect(IANAZone.create("Pacific/Chatham").isValid).toBe(true);
          });
          expect(IANAZone.create("Pacific/Chatham").isValid).toBe(true);
        });
      });

      test("isolates parseZoneInfo (IANAZone#offsetName, SystemZone#offsetName, DateTime#offsetNameShort/Long)", () => {
        withFrozenNow(nowTs, () => {
          const winterTs = Date.UTC(2024, 0, 15, 12, 0, 0);
          const cleanNyShort = DateTime.fromMillis(winterTs, {
            zone: "America/New_York",
            locale: "en-US",
          }).offsetNameShort;
          const cleanSysShort = SystemZone.instance.offsetName(winterTs, {
            format: "short",
            locale: "en-US",
          });

          withObjectProtoProp("dateStyle", "short", () => {
            const dt = DateTime.fromMillis(winterTs, {
              zone: "America/New_York",
              locale: "en-US",
            });
            expect(dt.offsetNameShort).toBe(cleanNyShort);
            expect(
              IANAZone.create("America/New_York").offsetName(winterTs, {
                format: "short",
                locale: "en-US",
              })
            ).toBe(cleanNyShort);
            expect(
              SystemZone.instance.offsetName(winterTs, {
                format: "short",
                locale: "en-US",
              })
            ).toBe(cleanSysShort);
          });

          // Object.prototype.timeZone must not hijack SystemZone#offsetName (test 2 distinct zones so non-vacuous in any host TZ)
          for (const fakeTz of ["Pacific/Honolulu", "Pacific/Auckland"]) {
            withObjectProtoProp("timeZone", fakeTz, () => {
              expect(
                SystemZone.instance.offsetName(winterTs, {
                  format: "short",
                  locale: "en-US",
                })
              ).toBe(cleanSysShort);
            });
          }
        });
      });

      test("isolates parseLocaleString, weekInfoCache, and Locale months/weekdays/meridiems/eras caches against Object.prototype pollution", () => {
        withFrozenNow(nowTs, () => {
          const expectedFrMonths = Info.months("long", { locale: "fr-FR" }).slice();
          const expectedFrMonthsFmt = Info.monthsFormat("long", { locale: "fr-FR" }).slice();
          const expectedJaMonths = Info.months("long", { locale: "ja-JP" }).slice();
          const expectedFrWeekdays = Info.weekdays("long", { locale: "fr-FR" }).slice();
          const expectedFrWeekdaysFmt = Info.weekdaysFormat("long", { locale: "fr-FR" }).slice();
          const expectedFrMeridiems = Info.meridiems({ locale: "fr-FR" }).slice();
          const expectedFrEras = Info.eras("short", { locale: "fr-FR" }).slice();
          const expectedUsMinDays = Info.getMinimumDaysInFirstWeek({ locale: "en-US" });

          // Pollute calendar, numberingSystem, and dateStyle while cold-populating parseLocaleString & Locale caches
          Settings.resetCaches();
          withObjectProtoProp("calendar", "hebrew", () => {
            const dtFr = DateTime.utc(2024, 1, 15, 12, 0).setLocale("fr-FR-u-hc-h24");
            expect(dtFr.outputCalendar).toBe("gregory");
            expect(dtFr.loc.months("long")).toEqual(expectedFrMonths);
            expect(dtFr.loc.months("long", true)).toEqual(expectedFrMonthsFmt);
            expect(dtFr.loc.weekdays("long")).toEqual(expectedFrWeekdays);
            expect(dtFr.loc.weekdays("long", true)).toEqual(expectedFrWeekdaysFmt);
            expect(dtFr.loc.meridiems()).toEqual(expectedFrMeridiems);
            expect(dtFr.loc.eras("short")).toEqual(expectedFrEras);
            expect(Info.months("long", { locale: "ja-JP" })).toEqual(expectedJaMonths);
            expect(Info.monthsFormat("long", { locale: "fr-FR" })).toEqual(expectedFrMonthsFmt);
            expect(Info.weekdaysFormat("long", { locale: "fr-FR" })).toEqual(expectedFrWeekdaysFmt);
          });
          expect(Info.months("long", { locale: "fr-FR" })).toEqual(expectedFrMonths);
          expect(Info.monthsFormat("long", { locale: "fr-FR" })).toEqual(expectedFrMonthsFmt);

          Settings.resetCaches();
          withObjectProtoProp("numberingSystem", "arab", () => {
            const dtFr = DateTime.fromMillis(
              Date.UTC(2024, 0, 15, 12, 0),
              Object.assign(Object.create(null), { zone: "UTC", locale: "fr-FR-u-hc-h24" })
            );
            expect(dtFr.numberingSystem).toBe("latn");
            expect(
              Info.months("long", Object.assign(Object.create(null), { locale: "ja-JP" }))
            ).toEqual(expectedJaMonths);
          });

          Settings.resetCaches();
          withObjectProtoProp("dateStyle", "short", () => {
            expect(Info.months("long", { locale: "fr-FR" })).toEqual(expectedFrMonths);
            expect(Info.monthsFormat("long", { locale: "fr-FR" })).toEqual(expectedFrMonthsFmt);
            expect(Info.weekdays("long", { locale: "fr-FR" })).toEqual(expectedFrWeekdays);
            expect(Info.weekdaysFormat("long", { locale: "fr-FR" })).toEqual(expectedFrWeekdaysFmt);
            expect(Info.meridiems({ locale: "fr-FR" })).toEqual(expectedFrMeridiems);
            expect(Info.eras("short", { locale: "fr-FR" })).toEqual(expectedFrEras);
          });

          Settings.resetCaches();
          withObjectProtoProp("localeMatcher", "bogus", () => {
            const dtFr = DateTime.fromMillis(
              Date.UTC(2024, 0, 15, 12, 0),
              Object.assign(Object.create(null), { zone: "UTC", locale: "fr-FR-u-nu-latn" })
            );
            expect(dtFr.isValid).toBe(true);
            expect(dtFr.outputCalendar).toBe("gregory");
            expect(dtFr.numberingSystem).toBe("latn");
          });

          // Object.prototype.minimalDays must not permanently poison weekInfoCache
          Settings.resetCaches();
          withObjectProtoProp("minimalDays", 99, () => {
            expect(Info.getMinimumDaysInFirstWeek({ locale: "en-US" })).toBe(expectedUsMinDays);
          });
          expect(Info.getMinimumDaysInFirstWeek({ locale: "en-US" })).toBe(expectedUsMinDays);

          // Object.prototype.long (both truthy hijack & non-writable null) must not hijack/crash Locale caches
          Settings.resetCaches();
          withObjectProtoProp("long", ["POISON"], () => {
            const dtFr = DateTime.utc(2024, 1, 15, 12, 0).setLocale("fr-FR");
            expect(dtFr.loc.months("long")).toEqual(expectedFrMonths);
            expect(dtFr.loc.months("long", true)).toEqual(expectedFrMonthsFmt);
            expect(dtFr.loc.weekdays("long")).toEqual(expectedFrWeekdays);
            expect(dtFr.loc.weekdays("long", true)).toEqual(expectedFrWeekdaysFmt);
            expect(dtFr.loc.eras("long")).not.toEqual(["POISON"]);
          });

          Settings.resetCaches();
          Object.defineProperty(Object.prototype, "long", {
            configurable: true,
            writable: false,
            value: null,
          });
          try {
            const dtFr = DateTime.utc(2024, 1, 15, 12, 0).setLocale("fr-FR");
            expect(dtFr.loc.months("long")).toEqual(expectedFrMonths);
            expect(dtFr.loc.weekdays("long")).toEqual(expectedFrWeekdays);
            expect(Array.isArray(dtFr.loc.eras("long"))).toBe(true);
          } finally {
            delete Object.prototype.long;
          }
        });
      });
    });
  }
});
