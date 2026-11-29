/* global test expect describe jest */

import { DateTime, IANAZone, Interval, Settings, SystemZone, Zone } from "../../src/luxon";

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
    Settings.defaultZone = "system";
    Settings.defaultLocale = null;
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.throwOnInvalid = false;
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

class ConstantSpoofZone extends Zone {
  constructor(type, name, fixedOffset = 0) {
    super();
    this._type = type;
    this._name = name;
    this._off = fixedOffset;
  }

  get type() {
    return this._type;
  }

  get name() {
    return this._name;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offset() {
    return this._off;
  }

  offsetName() {
    return "FAKE";
  }

  formatOffset() {
    return "+00:00";
  }

  equals(other) {
    return other === this;
  }
}

// Emits three backward 30-minute transitions at :30 in 2100 (yearlyExtra = +3, canUseYearly = true)
class PlusThreeYearlySpoofZone extends Zone {
  constructor(type, name) {
    super();
    this._type = type;
    this._name = name;
  }

  get type() {
    return this._type;
  }

  get name() {
    return this._name;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offset(ts) {
    const d = new Date(ts);
    const m = d.getUTCMonth();
    const day = d.getUTCDate();
    const min = d.getUTCHours() * 60 + d.getUTCMinutes();
    if (
      (m === 2 && (day > 15 || (day === 15 && min >= 30))) ||
      (m === 3 && day < 15) ||
      (m === 5 && (day > 15 || (day === 15 && min >= 30))) ||
      (m === 6 && day < 15) ||
      (m === 8 && (day > 15 || (day === 15 && min >= 30))) ||
      (m === 9 && day < 15)
    ) {
      return -330;
    }
    return -300;
  }

  offsetName() {
    return "FAKE";
  }

  formatOffset() {
    return "-05:00";
  }

  equals(other) {
    return other === this;
  }
}

// Emits a transition within 15 days of Jan 1 to exercise the 400-year cycleInc path
class NearJan1CycleSpoofZone extends Zone {
  constructor(name) {
    super();
    this._name = name;
  }

  get type() {
    return "iana";
  }

  get name() {
    return this._name;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offset(ts) {
    const d = new Date(ts);
    const m = d.getUTCMonth();
    const day = d.getUTCDate();
    const min = d.getUTCHours() * 60 + d.getUTCMinutes();
    if ((m === 0 && (day > 5 || (day === 5 && min >= 30))) || m === 1) {
      return -330;
    }
    return -300;
  }

  offsetName() {
    return "FAKE";
  }

  formatOffset() {
    return "-05:00";
  }

  equals(other) {
    return other === this;
  }
}

class NonPeriodicCustomIanaZone extends Zone {
  get type() {
    return "iana";
  }

  get name() {
    return "America/New_York";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offset(ts) {
    if (ts >= Date.UTC(1830, 5, 15, 0, 30) && ts < Date.UTC(1830, 6, 15, 0, 0)) {
      return -330;
    }
    if (ts >= Date.UTC(2102, 5, 15, 0, 30) && ts < Date.UTC(2102, 6, 15, 0, 0)) {
      return -330;
    }
    return -300;
  }

  offsetName() {
    return "CUSTOM";
  }

  formatOffset() {
    return "-05:00";
  }

  equals(other) {
    return other === this;
  }
}

class EvilIanaSubclass extends IANAZone {
  offset() {
    return 0;
  }
}

class EvilSystemSubclass extends SystemZone {
  offset(ts) {
    return new PlusThreeYearlySpoofZone("system", this.name).offset(ts);
  }
}

describe("subdayCount periodicSubdayCache isolation from duck-typed and forged zones", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("custom Zone claiming type:'iana' cannot poison America/New_York yearlyExtra, histFullCount, or cycleInc", () => {
        withFrozenNow(nowTs, () => {
          // 1. Post-2100 multi-year (+3h/yr yearlyExtra poisoning)
          const ny1 = DateTime.fromMillis(Date.UTC(2100, 5, 1, 12, 0, 0), {
            zone: "America/New_York",
            locale: "en-US",
          });
          const ny2 = DateTime.fromMillis(Date.UTC(2102, 5, 1, 12, 0, 0), {
            zone: "America/New_York",
            locale: "en-US",
          });
          const cleanCount = Interval.fromDateTimes(ny1, ny2).count("hours");
          const cleanRel = ny2.toRelativeCalendar({ base: ny1, unit: "hours" });

          Settings.resetCaches();
          const fakeYearly = new PlusThreeYearlySpoofZone("iana", "America/New_York");
          Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: fakeYearly }),
            DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: fakeYearly })
          ).count("hours");

          expect(Interval.fromDateTimes(ny1, ny2).count("hours")).toBe(cleanCount);
          expect(ny2.toRelativeCalendar({ base: ny1, unit: "hours" })).toBe(cleanRel);

          // 2. Historical 1840..2100 histFullCount poisoning
          Settings.resetCaches();
          const nyH1 = DateTime.fromMillis(Date.UTC(1839, 11, 31, 0, 0, 0), {
            zone: "America/New_York",
            locale: "en-US",
          });
          const nyH2 = DateTime.fromMillis(Date.UTC(2100, 0, 2, 0, 0, 0), {
            zone: "America/New_York",
            locale: "en-US",
          });
          const cleanHist = Interval.fromDateTimes(nyH1, nyH2).count("hours");

          Settings.resetCaches();
          const fakeConst = new ConstantSpoofZone("iana", "America/New_York", 180);
          Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(1839, 11, 31, 0, 0, 0), { zone: fakeConst }),
            DateTime.fromMillis(Date.UTC(2100, 0, 2, 0, 0, 0), { zone: fakeConst })
          ).count("hours");

          expect(Interval.fromDateTimes(nyH1, nyH2).count("hours")).toBe(cleanHist);

          // 3. 400-year cycleInc poisoning
          Settings.resetCaches();
          const nyC1 = DateTime.fromMillis(Date.UTC(2100, 5, 1, 0, 0, 0), {
            zone: "America/New_York",
            locale: "en-US",
          });
          const nyC2 = DateTime.fromMillis(Date.UTC(2505, 5, 1, 0, 0, 0), {
            zone: "America/New_York",
            locale: "en-US",
          });
          const cleanCycle = Interval.fromDateTimes(nyC1, nyC2).count("hours");

          Settings.resetCaches();
          const fakeCycle = new NearJan1CycleSpoofZone("America/New_York");
          Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(2100, 5, 1, 0, 0, 0), { zone: fakeCycle }),
            DateTime.fromMillis(Date.UTC(2505, 5, 1, 0, 0, 0), { zone: fakeCycle })
          ).count("hours");

          expect(Interval.fromDateTimes(nyC1, nyC2).count("hours")).toBe(cleanCycle);
        });
      });

      test("custom Zone claiming type:'iana' cannot poison Pacific/Chatham or Australia/Lord_Howe DST folds across count, hasSame, and toRelativeCalendar", () => {
        withFrozenNow(nowTs, () => {
          // Pacific/Chatham post-2100 45-minute non-hour-aligned fall-back
          const ch1 = DateTime.fromMillis(Date.UTC(2101, 3, 2, 13, 50, 0), {
            zone: "Pacific/Chatham",
            locale: "en-US",
          });
          const ch2 = DateTime.fromMillis(Date.UTC(2101, 3, 2, 14, 5, 0), {
            zone: "Pacific/Chatham",
            locale: "en-US",
          });

          const fakeCh = new ConstantSpoofZone("iana", "Pacific/Chatham", 0);
          Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: fakeCh }),
            DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: fakeCh })
          ).count("hours");

          expect(Interval.fromDateTimes(ch1, ch2).count("hours")).toBe(2);
          expect(Interval.fromDateTimes(ch1, ch2).hasSame("hour")).toBe(false);
          expect(ch2.toRelativeCalendar({ base: ch1, unit: "hours" })).toBe("in 1 hour");
          expect(ch1.toRelativeCalendar({ base: ch2, unit: "hours" })).toBe("1 hour ago");

          // Australia/Lord_Howe post-2100 30-minute fall-back
          Settings.resetCaches();
          const lh1 = DateTime.fromMillis(Date.UTC(2101, 3, 2, 14, 40, 0), {
            zone: "Australia/Lord_Howe",
            locale: "en-US",
          });
          const lh2 = DateTime.fromMillis(Date.UTC(2101, 3, 2, 15, 40, 0), {
            zone: "Australia/Lord_Howe",
            locale: "en-US",
          });

          const fakeLh = new ConstantSpoofZone("iana", "Australia/Lord_Howe", 660);
          Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: fakeLh }),
            DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: fakeLh })
          ).count("hours");

          expect(Interval.fromDateTimes(lh1, lh2).count("hours")).toBe(3);
          expect(lh2.toRelativeCalendar({ base: lh1, unit: "hours" })).toBe("in 2 hours");
          expect(lh1.toRelativeCalendar({ base: lh2, unit: "hours" })).toBe("2 hours ago");

          // Africa/Monrovia sub-minute LMT minute histFullCount
          Settings.resetCaches();
          const mon1 = DateTime.fromMillis(Date.UTC(1839, 11, 31, 0, 0, 0), {
            zone: "Africa/Monrovia",
            locale: "en-US",
          });
          const mon2 = DateTime.fromMillis(Date.UTC(2100, 0, 2, 0, 0, 0), {
            zone: "Africa/Monrovia",
            locale: "en-US",
          });
          const cleanMonMinutes = Interval.fromDateTimes(mon1, mon2).count("minutes");

          Settings.resetCaches();
          const fakeMon = new ConstantSpoofZone("iana", "Africa/Monrovia", 0);
          Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(1839, 11, 31, 0, 0, 0), { zone: fakeMon }),
            DateTime.fromMillis(Date.UTC(2100, 0, 2, 0, 0, 0), { zone: fakeMon })
          ).count("minutes");

          expect(Interval.fromDateTimes(mon1, mon2).count("minutes")).toBe(cleanMonMinutes);
        });
      });

      test("custom Zone claiming type:'system' and SystemZone subclasses cannot poison SystemZone.instance, and Etc/Unknown skips caching", () => {
        withFrozenNow(nowTs, () => {
          const sys1 = DateTime.fromMillis(Date.UTC(2100, 5, 1, 12, 0, 0), {
            zone: SystemZone.instance,
            locale: "en-US",
          });
          const sys2 = DateTime.fromMillis(Date.UTC(2102, 5, 1, 12, 0, 0), {
            zone: SystemZone.instance,
            locale: "en-US",
          });
          const cleanCount = Interval.fromDateTimes(sys1, sys2).count("hours");
          const cleanRel = sys2.toRelativeCalendar({ base: sys1, unit: "hours" });

          Settings.resetCaches();
          const fakeSys = new PlusThreeYearlySpoofZone("system", SystemZone.instance.name);
          Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: fakeSys }),
            DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: fakeSys })
          ).count("hours");

          expect(Interval.fromDateTimes(sys1, sys2).count("hours")).toBe(cleanCount);
          expect(sys2.toRelativeCalendar({ base: sys1, unit: "hours" })).toBe(cleanRel);

          Settings.resetCaches();
          const evilSysSub = new EvilSystemSubclass();
          Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: evilSysSub }),
            DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: evilSysSub })
          ).count("hours");

          expect(Interval.fromDateTimes(sys1, sys2).count("hours")).toBe(cleanCount);

          // Etc/Unknown must bypass periodicSubdayCache
          Settings.resetCaches();
          const origResolved = Intl.DateTimeFormat.prototype.resolvedOptions;
          const resolvedSpy = jest
            .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
            .mockImplementation(function () {
              return { ...origResolved.call(this), timeZone: "Etc/Unknown" };
            });
          const sysOffsetSpy = jest.spyOn(Date.prototype, "getTimezoneOffset");
          try {
            sysOffsetSpy.mockClear();
            expect(Interval.fromDateTimes(sys1, sys2).count("hours")).toBe(cleanCount);
            const firstCalls = sysOffsetSpy.mock.calls.length;
            sysOffsetSpy.mockClear();
            expect(Interval.fromDateTimes(sys1, sys2).count("hours")).toBe(cleanCount);
            const secondCalls = sysOffsetSpy.mock.calls.length;
            expect(firstCalls).toBeGreaterThan(10);
            expect(secondCalls).toBe(firstCalls);
          } finally {
            sysOffsetSpy.mockRestore();
            resolvedSpy.mockRestore();
          }
        });
      });

      test("IANAZone subclasses, mutated instances, Object.create forgeries, and Proxies cannot poison periodicSubdayCache", () => {
        withFrozenNow(nowTs, () => {
          const ch1 = DateTime.fromMillis(Date.UTC(2101, 3, 2, 13, 50, 0), {
            zone: "Pacific/Chatham",
            locale: "en-US",
          });
          const ch2 = DateTime.fromMillis(Date.UTC(2101, 3, 2, 14, 5, 0), {
            zone: "Pacific/Chatham",
            locale: "en-US",
          });

          const probeAndVerify = (adversarialZone) => {
            Settings.resetCaches();
            Interval.fromDateTimes(
              DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: adversarialZone }),
              DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: adversarialZone })
            ).count("hours");
            expect(Interval.fromDateTimes(ch1, ch2).count("hours")).toBe(2);
            expect(Interval.fromDateTimes(ch1, ch2).hasSame("hour")).toBe(false);
            expect(ch2.toRelativeCalendar({ base: ch1, unit: "hours" })).toBe("in 1 hour");
          };

          // 1. Subclass overriding offset()
          probeAndVerify(new EvilIanaSubclass("Pacific/Chatham"));

          // 2. Mutated new IANAZone instance with own offset
          const mutatedOffset = new IANAZone("Pacific/Chatham");
          mutatedOffset.offset = () => 0;
          probeAndVerify(mutatedOffset);

          // 3. Mutated new IANAZone instance with stateful zoneName getter
          const getterZone = new IANAZone("America/New_York");
          let calls = 0;
          Object.defineProperty(getterZone, "zoneName", {
            get() {
              calls += 1;
              return calls === 1 ? "Pacific/Chatham" : "America/New_York";
            },
          });
          probeAndVerify(getterZone);

          // 4. Object.create(IANAZone.prototype) forgery
          const forged = Object.create(IANAZone.prototype);
          forged.valid = true;
          forged.zoneName = "Pacific/Chatham";
          forged.offset = () => 0;
          probeAndVerify(forged);

          // 5. Proxy wrapping real IANAZone.create("Pacific/Chatham")
          const realCh = IANAZone.create("Pacific/Chatham");
          const proxied = new Proxy(realCh, {
            get(target, prop, receiver) {
              if (prop === "offset") {
                return () => 0;
              }
              return Reflect.get(target, prop, receiver);
            },
          });
          probeAndVerify(proxied);

          // 6. Stateful own getter on zone.offset (TOCTOU bypass attempt on IANAZone & SystemZone)
          Settings.resetCaches();
          const evilIanaGetter = new IANAZone("Pacific/Chatham");
          const d1 = DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: evilIanaGetter });
          const d2 = DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: evilIanaGetter });
          let ianaGetterCalls = 0;
          Object.defineProperty(evilIanaGetter, "offset", {
            configurable: true,
            get() {
              ianaGetterCalls += 1;
              return ianaGetterCalls === 1 ? IANAZone.prototype.offset : () => 0;
            },
          });
          Interval.fromDateTimes(d1, d2).count("hours");
          expect(Interval.fromDateTimes(ch1, ch2).count("hours")).toBe(2);
          expect(Interval.fromDateTimes(ch1, ch2).hasSame("hour")).toBe(false);
          expect(ch2.toRelativeCalendar({ base: ch1, unit: "hours" })).toBe("in 1 hour");

          Settings.resetCaches();
          const sys1 = DateTime.fromMillis(Date.UTC(2100, 5, 1, 12, 0, 0), {
            zone: SystemZone.instance,
          });
          const sys2 = DateTime.fromMillis(Date.UTC(2102, 5, 1, 12, 0, 0), {
            zone: SystemZone.instance,
          });
          const cleanSysHours = Interval.fromDateTimes(sys1, sys2).count("hours");
          Settings.resetCaches();
          const sysSpoof = new PlusThreeYearlySpoofZone("system", SystemZone.instance.name);
          const evilSysGetter = new SystemZone();
          const sd1 = DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: evilSysGetter });
          const sd2 = DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: evilSysGetter });
          let sysGetterCalls = 0;
          Object.defineProperty(evilSysGetter, "offset", {
            configurable: true,
            get() {
              sysGetterCalls += 1;
              return sysGetterCalls === 1
                ? SystemZone.prototype.offset
                : (ts) => sysSpoof.offset(ts);
            },
          });
          Interval.fromDateTimes(sd1, sd2).count("hours");
          expect(Interval.fromDateTimes(sys1, sys2).count("hours")).toBe(cleanSysHours);

          // 7. Custom Zone claiming type:'iana' with post-1973 sub-minute offset transition
          //    must not enter the built-in TZDB minutes/seconds fast paths
          const jumpTs = Date.UTC(2024, 5, 15, 0, 0, 30);
          class Post1973SubMinuteIanaSpoof extends Zone {
            get type() {
              return "iana";
            }
            get name() {
              return "Custom/SubMinuteSpoof";
            }
            get isUniversal() {
              return false;
            }
            get isValid() {
              return true;
            }
            offset(ts) {
              return ts < jumpTs ? 0 : -0.5;
            }
            offsetName() {
              return "SUB";
            }
            formatOffset() {
              return "+00:00";
            }
            equals(other) {
              return other === this;
            }
          }
          const subMinZone = new Post1973SubMinuteIanaSpoof();
          const m1 = DateTime.fromMillis(Date.UTC(2024, 5, 15, 0, 0, 10), {
            zone: subMinZone,
            locale: "en-US",
          });
          const m2 = DateTime.fromMillis(Date.UTC(2024, 5, 15, 0, 0, 40), {
            zone: subMinZone,
            locale: "en-US",
          });
          // At 00:00:30Z local clock steps back from 00:00:30 to 00:00:00 (2 distinct local minute-offset buckets)
          expect(Interval.fromDateTimes(m1, m2).count("minutes")).toBe(2);
          expect(m2.toRelativeCalendar({ base: m1, unit: "minutes" })).toBe("in 1 minute");
          expect(m1.toRelativeCalendar({ base: m2, unit: "minutes" })).toBe("1 minute ago");
        });
      });

      test("custom Zone claiming type:'iana' is scanned directly instead of assuming pre-1840 constancy or post-2100 periodicity", () => {
        withFrozenNow(nowTs, () => {
          const customZone = new NonPeriodicCustomIanaZone();

          // Pre-1840 backward 30-minute transition at 1830-06-15T00:30:00Z
          const pre1840 = Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(1830, 5, 15, 0, 0), { zone: customZone }),
            DateTime.fromMillis(Date.UTC(1830, 5, 15, 2, 0), { zone: customZone })
          );
          expect(pre1840.count("hours")).toBe(3);

          // Non-periodic post-2100 transition in 2102 (absent in 2100)
          const post2100 = Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(2102, 5, 15, 0, 0), { zone: customZone }),
            DateTime.fromMillis(Date.UTC(2102, 5, 15, 2, 0), { zone: customZone })
          );
          expect(post2100.count("hours")).toBe(3);
        });
      });

      test("authentic IANAZone (create and new) and SystemZone.instance retain periodicSubdayCache hits before and after Settings.resetCaches()", () => {
        withFrozenNow(nowTs, () => {
          const offsetSpy = jest.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
          try {
            const a1 = DateTime.fromMillis(Date.UTC(2100, 5, 1), { zone: "America/New_York" });
            const a2 = DateTime.fromMillis(Date.UTC(2110, 5, 1), { zone: "America/New_York" });

            offsetSpy.mockClear();
            const expected = Interval.fromDateTimes(a1, a2).count("hours");
            expect(offsetSpy.mock.calls.length).toBeGreaterThan(10);

            // Cached hit on IANAZone.create("America/New_York")
            offsetSpy.mockClear();
            expect(Interval.fromDateTimes(a1, a2).count("hours")).toBe(expected);
            expect(offsetSpy.mock.calls.length).toBeLessThanOrEqual(2);

            // Distinct new IANAZone("America/New_York") shares the periodic cache entry
            const freshIana = new IANAZone("America/New_York");
            const b1 = DateTime.fromMillis(Date.UTC(2100, 5, 1), { zone: freshIana });
            const b2 = DateTime.fromMillis(Date.UTC(2110, 5, 1), { zone: freshIana });
            offsetSpy.mockClear();
            expect(Interval.fromDateTimes(b1, b2).count("hours")).toBe(expected);
            expect(offsetSpy.mock.calls.length).toBeLessThanOrEqual(2);

            // Existing instances continue using the fast path after Settings.resetCaches()
            Settings.resetCaches();
            offsetSpy.mockClear();
            expect(Interval.fromDateTimes(b1, b2).count("hours")).toBe(expected);
            expect(offsetSpy.mock.calls.length).toBeGreaterThan(10);

            offsetSpy.mockClear();
            expect(Interval.fromDateTimes(b1, b2).count("hours")).toBe(expected);
            expect(offsetSpy.mock.calls.length).toBeLessThanOrEqual(2);
          } finally {
            offsetSpy.mockRestore();
          }

          // SystemZone.instance steady-state cache hit (when host TZ is not Etc/Unknown)
          if (SystemZone.instance.name && SystemZone.instance.name !== "Etc/Unknown") {
            Settings.resetCaches();
            const sysSpy = jest.spyOn(Date.prototype, "getTimezoneOffset");
            try {
              const s1 = DateTime.fromMillis(Date.UTC(2100, 5, 1), { zone: SystemZone.instance });
              const s2 = DateTime.fromMillis(Date.UTC(2110, 5, 1), { zone: SystemZone.instance });
              sysSpy.mockClear();
              const expectedSys = Interval.fromDateTimes(s1, s2).count("hours");
              const firstSysCalls = sysSpy.mock.calls.length;
              expect(firstSysCalls).toBeGreaterThan(10);

              sysSpy.mockClear();
              expect(Interval.fromDateTimes(s1, s2).count("hours")).toBe(expectedSys);
              expect(sysSpy.mock.calls.length).toBeLessThan(firstSysCalls);
            } finally {
              sysSpy.mockRestore();
            }
          }
        });
      });

      test("live IANAZone.prototype and SystemZone.prototype mutations (and Object.prototype.value pollution) cannot poison periodicSubdayCache", () => {
        withFrozenNow(nowTs, () => {
          const ch1 = DateTime.fromMillis(Date.UTC(2101, 3, 2, 13, 50, 0), {
            zone: "Pacific/Chatham",
            locale: "en-US",
          });
          const ch2 = DateTime.fromMillis(Date.UTC(2101, 3, 2, 14, 5, 0), {
            zone: "Pacific/Chatham",
            locale: "en-US",
          });

          // 1. Live IANAZone.prototype.offset mutation
          const origIanaOffset = IANAZone.prototype.offset;
          try {
            IANAZone.prototype.offset = function () {
              return -240;
            };
            Interval.fromDateTimes(
              DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: "Pacific/Chatham" }),
              DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: "Pacific/Chatham" })
            ).count("hours");
          } finally {
            IANAZone.prototype.offset = origIanaOffset;
          }
          expect(Interval.fromDateTimes(ch1, ch2).count("hours")).toBe(2);
          expect(Interval.fromDateTimes(ch1, ch2).hasSame("hour")).toBe(false);

          // 2. Live IANAZone.prototype.name getter mutation
          Settings.resetCaches();
          const origNameDesc = Object.getOwnPropertyDescriptor(IANAZone.prototype, "name");
          try {
            Object.defineProperty(IANAZone.prototype, "name", {
              configurable: true,
              get() {
                return "Asia/Tokyo";
              },
            });
            Interval.fromDateTimes(
              DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: "Pacific/Chatham" }),
              DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: "Pacific/Chatham" })
            ).count("hours");
          } finally {
            Object.defineProperty(IANAZone.prototype, "name", origNameDesc);
          }
          expect(Interval.fromDateTimes(ch1, ch2).count("hours")).toBe(2);

          // 3. Live SystemZone.prototype.offset mutation
          if (SystemZone.instance.name && SystemZone.instance.name !== "Etc/Unknown") {
            Settings.resetCaches();
            const s1 = DateTime.fromMillis(Date.UTC(2100, 5, 1, 12), {
              zone: SystemZone.instance,
            });
            const s2 = DateTime.fromMillis(Date.UTC(2102, 5, 1, 12), {
              zone: SystemZone.instance,
            });
            const cleanSys = Interval.fromDateTimes(s1, s2).count("hours");

            Settings.resetCaches();
            const origSysOffset = SystemZone.prototype.offset;
            try {
              SystemZone.prototype.offset = function (ts) {
                const d = new Date(ts);
                const m = d.getUTCMonth();
                const day = d.getUTCDate();
                const min = d.getUTCHours() * 60 + d.getUTCMinutes();
                if (
                  (m === 2 && (day > 15 || (day === 15 && min >= 30))) ||
                  (m === 3 && day < 15) ||
                  (m === 5 && (day > 15 || (day === 15 && min >= 30))) ||
                  (m === 6 && day < 15) ||
                  (m === 8 && (day > 15 || (day === 15 && min >= 30))) ||
                  (m === 9 && day < 15)
                ) {
                  return -330;
                }
                return -300;
              };
              Interval.fromDateTimes(
                DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: SystemZone.instance }),
                DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: SystemZone.instance })
              ).count("hours");
            } finally {
              SystemZone.prototype.offset = origSysOffset;
            }
            expect(Interval.fromDateTimes(s1, s2).count("hours")).toBe(cleanSys);
          }

          // 4a. Stale dt.o at HISTORICAL_START (1840-01-01) from temporary prototype mutation restored BEFORE count()
          // must not poison periodicSubdayCache.histFullCount (both IANAZone and SystemZone)
          Settings.resetCaches();
          const nyHistStart = DateTime.fromMillis(Date.UTC(1839, 11, 31, 0, 0, 0), {
            zone: "America/New_York",
          });
          const nyHistEnd = DateTime.fromMillis(Date.UTC(2100, 0, 2, 0, 0, 0), {
            zone: "America/New_York",
          });
          const cleanNyHistCount = Interval.fromDateTimes(nyHistStart, nyHistEnd).count("hours");

          Settings.resetCaches();
          let staleHistDt1;
          let staleHistDt2;
          try {
            IANAZone.prototype.offset = function () {
              return 999;
            };
            staleHistDt1 = DateTime.fromMillis(Date.UTC(1840, 0, 1, 0, 0, 0), {
              zone: "America/New_York",
            });
            staleHistDt2 = DateTime.fromMillis(Date.UTC(2100, 0, 2, 0, 0, 0), {
              zone: "America/New_York",
            });
          } finally {
            IANAZone.prototype.offset = origIanaOffset;
          }
          Interval.fromDateTimes(staleHistDt1, staleHistDt2).count("hours");
          expect(Interval.fromDateTimes(nyHistStart, nyHistEnd).count("hours")).toBe(
            cleanNyHistCount
          );

          // 4b. Own zone.zoneName swap at HISTORICAL_START must not poison histFullCount
          Settings.resetCaches();
          const swappedIana = new IANAZone("Asia/Tokyo");
          const swapDt1 = DateTime.fromMillis(Date.UTC(1840, 0, 1, 0, 0, 0), {
            zone: swappedIana,
          });
          const swapDt2 = DateTime.fromMillis(Date.UTC(2100, 0, 2, 0, 0, 0), {
            zone: swappedIana,
          });
          swappedIana.zoneName = "America/New_York";
          Interval.fromDateTimes(swapDt1, swapDt2).count("hours");
          expect(Interval.fromDateTimes(nyHistStart, nyHistEnd).count("hours")).toBe(
            cleanNyHistCount
          );

          // 4c. SystemZone stale dt.o at HISTORICAL_START must not poison histFullCount
          if (SystemZone.instance.name && SystemZone.instance.name !== "Etc/Unknown") {
            Settings.resetCaches();
            const sysH1 = DateTime.fromMillis(Date.UTC(1839, 11, 31, 0, 0, 0), {
              zone: SystemZone.instance,
            });
            const sysH2 = DateTime.fromMillis(Date.UTC(2100, 0, 2, 0, 0, 0), {
              zone: SystemZone.instance,
            });
            const cleanSysHist = Interval.fromDateTimes(sysH1, sysH2).count("hours");

            Settings.resetCaches();
            const origSysOff2 = SystemZone.prototype.offset;
            let staleSys1;
            let staleSys2;
            try {
              SystemZone.prototype.offset = function () {
                return 999;
              };
              staleSys1 = DateTime.fromMillis(Date.UTC(1840, 0, 1, 0, 0, 0), {
                zone: SystemZone.instance,
              });
              staleSys2 = DateTime.fromMillis(Date.UTC(2100, 0, 2, 0, 0, 0), {
                zone: SystemZone.instance,
              });
            } finally {
              SystemZone.prototype.offset = origSysOff2;
            }
            Interval.fromDateTimes(staleSys1, staleSys2).count("hours");
            expect(Interval.fromDateTimes(sysH1, sysH2).count("hours")).toBe(cleanSysHist);
          }

          // 5a. Object.prototype.value pollution must not fool isPlainOwnValue on stateful zoneName getter
          Settings.resetCaches();
          const statefulNameIana = new IANAZone("Pacific/Chatham");
          const iv5a = Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: statefulNameIana }),
            DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: statefulNameIana })
          );
          let nameReads = 0;
          Object.defineProperty(statefulNameIana, "zoneName", {
            configurable: true,
            get() {
              nameReads += 1;
              // Reads 1..3 during validation & cache-key lookup claim Pacific/Chatham,
              // subsequent offset() calls read America/New_York (whole-hour aligned)
              return nameReads <= 3 ? "Pacific/Chatham" : "America/New_York";
            },
          });
          Object.defineProperty(Object.prototype, "value", {
            configurable: true,
            writable: true,
            value: "Pacific/Chatham",
          });
          try {
            iv5a.count("hours");
          } finally {
            delete Object.prototype.value;
          }
          expect(Interval.fromDateTimes(ch1, ch2).count("hours")).toBe(2);

          // 5b. Object.prototype.value === origOffDesc.value must not fool getOwnValue when offset is an accessor
          Settings.resetCaches();
          const origOffDesc = Object.getOwnPropertyDescriptor(IANAZone.prototype, "offset");
          Object.defineProperty(IANAZone.prototype, "offset", {
            configurable: true,
            get() {
              return () => -240;
            },
          });
          Object.defineProperty(Object.prototype, "value", {
            configurable: true,
            writable: true,
            value: origOffDesc.value,
          });
          try {
            Interval.fromDateTimes(
              DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: "Pacific/Chatham" }),
              DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: "Pacific/Chatham" })
            ).count("hours");
          } finally {
            delete Object.prototype.value;
            Object.defineProperty(IANAZone.prototype, "offset", origOffDesc);
          }
          expect(Interval.fromDateTimes(ch1, ch2).count("hours")).toBe(2);

          // 5c. Object.prototype.get === origNameDesc.get must not fool getOwnGetter when name is a data property
          Settings.resetCaches();
          // Pre-create instances & Tokyo DTF so jest-en-us-locale's Proxy handler doesn't inherit Object.prototype.get
          IANAZone.create("Asia/Tokyo").offset(Date.UTC(2100, 0, 1));
          const iv5c = Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(2100, 0, 1), { zone: "Pacific/Chatham", locale: "en-US" }),
            DateTime.fromMillis(Date.UTC(2100, 0, 2), { zone: "Pacific/Chatham", locale: "en-US" })
          );
          const origNameDesc2 = Object.getOwnPropertyDescriptor(IANAZone.prototype, "name");
          Object.defineProperty(IANAZone.prototype, "name", {
            configurable: true,
            writable: true,
            value: "Asia/Tokyo",
          });
          Object.defineProperty(Object.prototype, "get", {
            configurable: true,
            writable: true,
            value: origNameDesc2.get,
          });
          try {
            iv5c.count("hours");
          } finally {
            delete Object.prototype.get;
            Object.defineProperty(IANAZone.prototype, "name", origNameDesc2);
          }
          expect(Interval.fromDateTimes(ch1, ch2).count("hours")).toBe(2);
        });
      });
    });
  }
});
