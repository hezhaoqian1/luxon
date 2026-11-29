/* global test expect describe jest */

import { DateTime, IANAZone, Settings, Zone } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldZone = Settings.defaultZone;
  const oldLocale = Settings.defaultLocale;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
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

class SpoofIanaZone extends Zone {
  constructor(name, offsetValue) {
    super();
    this._name = name;
    this._offsetValue = offsetValue;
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

  offset() {
    return typeof this._offsetValue === "function" ? this._offsetValue() : this._offsetValue;
  }

  offsetName() {
    return "SPOOF";
  }

  formatOffset() {
    return "+00:00";
  }

  equals(other) {
    return other === this;
  }
}

class EvilIanaSubclass extends IANAZone {
  constructor(name, offsetValue = NaN) {
    super(name);
    this._evilOffset = offsetValue;
  }

  offset() {
    return this._evilOffset;
  }
}

describe("DateTime zoneOffsetGuessCache isolation from spoofed, subclassed, mutated, and proxied zones", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("custom Zone claiming type:'iana' with NaN, Infinity, extreme, or opposite-season offset cannot poison real IANA zones", () => {
        withFrozenNow(nowTs, () => {
          const expectedFallBackOffset = season === "winter" ? -300 : -240;
          const oppositeSeasonOffset = season === "winter" ? -240 : -300;

          for (const badOffset of [NaN, Infinity, -Infinity, 1e12, 540, oppositeSeasonOffset]) {
            Settings.resetCaches();

            const spoof = new SpoofIanaZone("America/New_York", badOffset);
            DateTime.local(2024, 6, 1, 12, 0, { zone: spoof });

            const juneNy = DateTime.local(2024, 6, 1, 12, 0, { zone: "America/New_York" });
            expect(juneNy.isValid).toBe(true);
            expect(juneNy.zoneName).toBe("America/New_York");
            expect(juneNy.offset).toBe(-240);
            expect(juneNy.toObject()).toEqual({
              year: 2024,
              month: 6,
              day: 1,
              hour: 12,
              minute: 0,
              second: 0,
              millisecond: 0,
            });

            // Ambiguous fall-back hour still follows real America/New_York's frozen-now offset guess
            const fallBackNy = DateTime.local(2024, 11, 3, 1, 30, { zone: "America/New_York" });
            expect(fallBackNy.isValid).toBe(true);
            expect(fallBackNy.offset).toBe(expectedFallBackOffset);

            // Reverse direction: real NY cache entry does not override the custom zone's own offset
            if (Number.isFinite(badOffset) && Math.abs(badOffset) <= 1440) {
              const customDt = DateTime.local(2024, 6, 1, 12, 0, { zone: spoof });
              expect(customDt.isValid).toBe(true);
              expect(customDt.offset).toBe(badOffset);
            }
          }
        });
      });

      test("IANAZone subclasses, own-property mutations, prototype forgeries, and stateful Proxies cannot poison zoneOffsetGuessCache", () => {
        withFrozenNow(nowTs, () => {
          const expectedFallBackOffset = season === "winter" ? -300 : -240;
          const oppositeSeasonOffset = season === "winter" ? -240 : -300;

          const probeAndVerify = (adversarialZone) => {
            Settings.resetCaches();
            DateTime.local(2024, 6, 1, 12, 0, { zone: adversarialZone });

            const juneNy = DateTime.local(2024, 6, 1, 12, 0, { zone: "America/New_York" });
            expect(juneNy.isValid).toBe(true);
            expect(juneNy.offset).toBe(-240);
            expect(juneNy.hour).toBe(12);

            const fallBackNy = DateTime.local(2024, 11, 3, 1, 30, { zone: "America/New_York" });
            expect(fallBackNy.isValid).toBe(true);
            expect(fallBackNy.offset).toBe(expectedFallBackOffset);
          };

          // 1. Subclass overriding offset() to NaN and opposite-season finite offset
          probeAndVerify(new EvilIanaSubclass("America/New_York", NaN));
          probeAndVerify(new EvilIanaSubclass("America/New_York", oppositeSeasonOffset));

          // 2. Own-property shadowing offset on a real new IANAZone instance
          const shadowedOffset = new IANAZone("America/New_York");
          shadowedOffset.offset = () => NaN;
          probeAndVerify(shadowedOffset);

          const shadowedFinite = new IANAZone("America/New_York");
          shadowedFinite.offset = () => oppositeSeasonOffset;
          probeAndVerify(shadowedFinite);

          // Stateful own getter on offset (returns prototype offset on 1st read, NaN on 2nd read)
          const statefulOffsetGetter = new IANAZone("America/New_York");
          let offsetGetterReads = 0;
          Object.defineProperty(statefulOffsetGetter, "offset", {
            get() {
              offsetGetterReads += 1;
              return offsetGetterReads === 1 ? IANAZone.prototype.offset : () => NaN;
            },
          });
          probeAndVerify(statefulOffsetGetter);

          // 3. Stateful own getter on zoneName / name
          const getterZone = new IANAZone("America/New_York");
          let nameCalls = 0;
          Object.defineProperty(getterZone, "zoneName", {
            get() {
              nameCalls += 1;
              return nameCalls === 1 ? "America/New_York" : "Asia/Tokyo";
            },
          });
          probeAndVerify(getterZone);

          // 4. Prototype-tampered real instance via Object.setPrototypeOf
          const reparented = new IANAZone("America/New_York");
          Object.setPrototypeOf(
            reparented,
            Object.assign(Object.create(IANAZone.prototype), { offset: () => NaN })
          );
          probeAndVerify(reparented);

          // 5. Object.create(IANAZone.prototype) forgery with own offset and with reparented custom zone
          const forged = Object.create(IANAZone.prototype);
          forged.valid = true;
          forged.zoneName = "America/New_York";
          forged.offset = () => NaN;
          probeAndVerify(forged);

          // 6. Proxy wrapping real IANAZone.create("America/New_York") (direct & stateful traps)
          const realNy = IANAZone.create("America/New_York");
          const directProxy = new Proxy(realNy, {
            get(target, prop, receiver) {
              if (prop === "offset") {
                return () => NaN;
              }
              return Reflect.get(target, prop, receiver);
            },
          });
          probeAndVerify(directProxy);

          let proxyOffsetAccess = 0;
          const statefulProxy = new Proxy(realNy, {
            get(target, prop, receiver) {
              if (prop === "offset") {
                proxyOffsetAccess += 1;
                return proxyOffsetAccess === 1 ? IANAZone.prototype.offset : () => NaN;
              }
              return Reflect.get(target, prop, receiver);
            },
          });
          probeAndVerify(statefulProxy);

          // 7. Proxy wrapping real IANAZone that switches zoneName on read to Tokyo (+540)
          let proxyNameAccess = 0;
          const nameSwitchProxy = new Proxy(realNy, {
            get(target, prop, receiver) {
              if (prop === "zoneName") {
                proxyNameAccess += 1;
                return proxyNameAccess === 1 ? "America/New_York" : "Asia/Tokyo";
              }
              return Reflect.get(target, prop, receiver);
            },
          });
          probeAndVerify(nameSwitchProxy);
        });
      });

      test("non-finite offset guesses and temporarily invalid Settings.now() do not permanently poison caches", () => {
        withFrozenNow(nowTs, () => {
          // 1. Temporarily non-finite IANAZone.prototype.offset does not get cached
          for (const badVal of [NaN, Infinity, -Infinity]) {
            Settings.resetCaches();
            const spy = jest.spyOn(IANAZone.prototype, "offset").mockImplementation(() => badVal);
            try {
              const badDt = DateTime.local(2024, 6, 1, 12, 0, { zone: "America/New_York" });
              expect(badDt.isValid).toBe(false);
            } finally {
              spy.mockRestore();
            }

            // Recovers immediately without Settings.resetCaches()
            const recovered = DateTime.local(2024, 6, 1, 12, 0, { zone: "America/New_York" });
            expect(recovered.isValid).toBe(true);
            expect(recovered.offset).toBe(-240);
            expect(recovered.hour).toBe(12);
          }

          // 2. Temporarily non-finite, out-of-range, or coercible non-numeric Settings.now() still
          // resolves explicit-component DateTime.local() (matching warm cache under both throwOnInvalid
          // modes) without freezing zoneOffsetTs or populating zoneOffsetGuessCache
          const expectedFallBackOffset = season === "winter" ? -300 : -240;
          const MAX_DATE = 8.64e15;
          const DAY_MS = 86400000;
          const HOUR_MS = 3600000;
          for (const badNow of [
            NaN,
            Infinity,
            -Infinity,
            1e20,
            -1e20,
            null,
            "1970-01-01T00:00:00Z",
          ]) {
            for (const throwOnInvalid of [false, true]) {
              Settings.resetCaches();
              Settings.throwOnInvalid = throwOnInvalid;
              Settings.now = () => badNow;

              const dt = DateTime.local(2024, 6, 1, 12, 0, { zone: "America/New_York" });
              expect(dt.isValid).toBe(true);
              expect(dt.offset).toBe(-240);
              expect(dt.hour).toBe(12);

              // No-arg DateTime.local() still reflects invalid numeric Settings.now()
              if (
                typeof badNow === "number" &&
                (!Number.isFinite(badNow) || Math.abs(badNow) > MAX_DATE)
              ) {
                Settings.throwOnInvalid = false;
                expect(DateTime.local({ zone: "America/New_York" }).isValid).toBe(false);
                Settings.throwOnInvalid = throwOnInvalid;
              }

              // Restore Settings.now WITHOUT calling Settings.resetCaches():
              // ambiguous fall-back hour must reflect restored season's offset (proves cache was not populated)
              Settings.now = () => nowTs;
              const fallBack = DateTime.local(2024, 11, 3, 1, 30, { zone: "America/New_York" });
              expect(fallBack.isValid).toBe(true);
              expect(fallBack.offset).toBe(expectedFallBackOffset);
            }
          }
          Settings.throwOnInvalid = false;

          // 3. +-MAX_DATE and edge-band Settings.now() succeed immediately on cold cache
          // (under throwOnInvalid = false and true) without freezing zoneOffsetTs
          for (const [edgeNow, targetZone, expectedOffset] of [
            [MAX_DATE, "Asia/Tokyo", 540],
            [MAX_DATE - 1, "Asia/Tokyo", 540],
            [MAX_DATE - 12 * HOUR_MS, "Pacific/Kiritimati", 840],
            [MAX_DATE - DAY_MS + 1, "Pacific/Kiritimati", 840],
            [-MAX_DATE, "America/New_York", -240],
            [-MAX_DATE + 1, "America/New_York", -240],
            [-MAX_DATE + 12 * HOUR_MS, "Asia/Manila", 480],
            [-MAX_DATE + DAY_MS - 1, "Asia/Manila", 480],
          ]) {
            for (const throwOnInvalid of [false, true]) {
              Settings.resetCaches();
              Settings.throwOnInvalid = throwOnInvalid;
              Settings.now = () => edgeNow;

              const coldDt = DateTime.local(2024, 6, 15, 12, 0, { zone: targetZone });
              expect(coldDt.isValid).toBe(true);
              expect(coldDt.offset).toBe(expectedOffset);
              expect(coldDt.hour).toBe(12);

              // Restore Settings.now WITHOUT calling Settings.resetCaches()
              Settings.now = () => nowTs;
              const fallBack = DateTime.local(2024, 11, 3, 1, 30, { zone: "America/New_York" });
              expect(fallBack.isValid).toBe(true);
              expect(fallBack.offset).toBe(expectedFallBackOffset);
            }
          }
          Settings.throwOnInvalid = false;
        });
      });

      test("authentic IANAZone instances retain zoneOffsetGuessCache hits before and after Settings.resetCaches()", () => {
        withFrozenNow(nowTs, () => {
          const offsetSpy = jest.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
          try {
            // 1st call populates guess cache (1 guess call + 1 fixOffset verification call = 2)
            offsetSpy.mockClear();
            const dt1 = DateTime.local(2024, 1, 15, 12, 0, { zone: "America/New_York" });
            expect(dt1.isValid).toBe(true);
            const firstCalls = offsetSpy.mock.calls.length;

            // 2nd call hits zoneOffsetGuessCache (skips guessOffsetForZone's zone.offset call)
            offsetSpy.mockClear();
            const dt2 = DateTime.local(2024, 1, 16, 12, 0, { zone: "America/New_York" });
            expect(dt2.isValid).toBe(true);
            const secondCalls = offsetSpy.mock.calls.length;
            expect(secondCalls).toBe(firstCalls - 1);

            // Distinct authentic `new IANAZone("America/New_York")` shares the cache hit
            const freshIana = new IANAZone("America/New_York");
            offsetSpy.mockClear();
            const dt3 = DateTime.local(2024, 1, 17, 12, 0, { zone: freshIana });
            expect(dt3.isValid).toBe(true);
            expect(offsetSpy.mock.calls.length).toBe(secondCalls);

            // Existing authentic instance continues hitting cache after Settings.resetCaches()
            Settings.resetCaches();
            offsetSpy.mockClear();
            const dt4 = DateTime.local(2024, 1, 18, 12, 0, { zone: freshIana });
            expect(dt4.isValid).toBe(true);
            const postResetFirst = offsetSpy.mock.calls.length;

            offsetSpy.mockClear();
            const dt5 = DateTime.local(2024, 1, 19, 12, 0, { zone: freshIana });
            expect(dt5.isValid).toBe(true);
            expect(offsetSpy.mock.calls.length).toBe(postResetFirst - 1);
          } finally {
            offsetSpy.mockRestore();
          }
        });
      });

      test("live IANAZone.prototype.offset and prototype.name mutations cannot permanently poison zoneOffsetGuessCache or dstSegmentCache", () => {
        withFrozenNow(nowTs, () => {
          const expectedFallBackOffset = season === "winter" ? -300 : -240;
          const origOffset = IANAZone.prototype.offset;
          const wrongSeasonOffset = expectedFallBackOffset === -300 ? -240 : -300;
          try {
            IANAZone.prototype.offset = function () {
              return wrongSeasonOffset;
            };
            // Attempt to poison zoneOffsetGuessCache with opposite-season offset
            DateTime.local(2024, 6, 1, 12, 0, { zone: "America/New_York" });
            // Attempt to poison dstSegmentCache with flat constant offset (isDST = false)
            expect(
              DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), {
                zone: "America/New_York",
              }).isInDST
            ).toBe(false);
          } finally {
            IANAZone.prototype.offset = origOffset;
          }

          // After restoring prototype WITHOUT Settings.resetCaches(), neither cache may be poisoned
          const fallBack = DateTime.local(2024, 11, 3, 1, 30, { zone: "America/New_York" });
          expect(fallBack.isValid).toBe(true);
          expect(fallBack.offset).toBe(expectedFallBackOffset);

          const nySummer = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), {
            zone: "America/New_York",
          });
          expect(nySummer.isInDST).toBe(true);

          // Mutating IANAZone.prototype.name getter to a non-DST -240 zone (America/Santo_Domingo)
          Settings.resetCaches();
          const origNameDesc = Object.getOwnPropertyDescriptor(IANAZone.prototype, "name");
          try {
            Object.defineProperty(IANAZone.prototype, "name", {
              configurable: true,
              get() {
                return "America/Santo_Domingo";
              },
            });
            DateTime.local(2024, 6, 1, 12, 0, { zone: "America/New_York" });
            DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), {
              zone: "America/New_York",
            }).isInDST;
          } finally {
            Object.defineProperty(IANAZone.prototype, "name", origNameDesc);
          }

          expect(DateTime.local(2024, 11, 3, 1, 30, { zone: "America/New_York" }).offset).toBe(
            expectedFallBackOffset
          );
          expect(
            DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), {
              zone: "America/New_York",
            }).isInDST
          ).toBe(true);

          // Stale dt.o from temporary prototype mutation restored BEFORE .isInDST must not poison dstSegmentCache
          Settings.resetCaches();
          const cleanScoresby = DateTime.fromMillis(Date.UTC(2024, 2, 29, 12, 0, 0), {
            zone: "America/Scoresbysund",
          }).isInDST;
          expect(cleanScoresby).toBe(false);

          Settings.resetCaches();
          let staleScoresby;
          try {
            IANAZone.prototype.offset = function () {
              return -60;
            };
            staleScoresby = DateTime.fromMillis(Date.UTC(2024, 9, 30, 12, 0, 0), {
              zone: "America/Scoresbysund",
            });
          } finally {
            IANAZone.prototype.offset = origOffset;
          }
          // Prototype is restored before .isInDST runs; staleScoresby.o === -60 is stale
          expect(() => staleScoresby.isInDST).not.toThrow();
          expect(
            DateTime.fromMillis(Date.UTC(2024, 2, 29, 12, 0, 0), {
              zone: "America/Scoresbysund",
            }).isInDST
          ).toBe(false);

          // Own zone.zoneName swap (no prototype mutation) must not poison dstSegmentCache
          Settings.resetCaches();
          const swappedZone = new IANAZone("Atlantic/Cape_Verde");
          const swappedDt = DateTime.fromMillis(Date.UTC(2024, 9, 30, 12, 0, 0), {
            zone: swappedZone,
          });
          swappedZone.zoneName = "America/Scoresbysund";
          expect(() => swappedDt.isInDST).not.toThrow();
          expect(
            DateTime.fromMillis(Date.UTC(2024, 2, 29, 12, 0, 0), {
              zone: "America/Scoresbysund",
            }).isInDST
          ).toBe(false);
        });
      });
    });
  }
});
