/* global test expect describe jest */

import { DateTime, Duration, Settings } from "../../src/luxon";

const TS_SAMPLE = Date.UTC(2024, 0, 1, 0, 0, 0);
const DATE_SAMPLE = new Date(TS_SAMPLE);

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withIsolatedCaches(nowTs, fn) {
  const oldNow = Settings.now;
  const oldDefaultZone = Settings.defaultZone;
  const oldDefaultLocale = Settings.defaultLocale;
  const oldDefaultNumberingSystem = Settings.defaultNumberingSystem;
  const oldDefaultOutputCalendar = Settings.defaultOutputCalendar;
  const oldThrowOnInvalid = Settings.throwOnInvalid;
  try {
    Settings.now = () => nowTs;
    Settings.defaultZone = "system";
    Settings.defaultLocale = null;
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldDefaultZone;
    Settings.defaultLocale = oldDefaultLocale;
    Settings.defaultNumberingSystem = oldDefaultNumberingSystem;
    Settings.defaultOutputCalendar = oldDefaultOutputCalendar;
    Settings.throwOnInvalid = oldThrowOnInvalid;
    Settings.resetCaches();
  }
}

describe("Intl formatter cache isolation against non-primitive, hostile, and unbounded options", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("isolates intlDTCache against { toString } timeZone, calendar, and numberingSystem collisions", () => {
        withIsolatedCaches(nowTs, () => {
          const dtUtc = DateTime.fromMillis(TS_SAMPLE, { zone: "UTC", locale: "en-US" });
          const expectedNY = new Intl.DateTimeFormat("en-US", {
            hour: "numeric",
            timeZoneName: "short",
            timeZone: "America/New_York",
          }).format(DATE_SAMPLE);
          const expectedTYO = new Intl.DateTimeFormat("en-US", {
            hour: "numeric",
            timeZoneName: "short",
            timeZone: "Asia/Tokyo",
          }).format(DATE_SAMPLE);

          expect(
            dtUtc.toLocaleString({
              hour: "numeric",
              timeZoneName: "short",
              timeZone: { toString: () => "America/New_York" },
            })
          ).toBe(expectedNY);
          expect(
            dtUtc.toLocaleString({
              hour: "numeric",
              timeZoneName: "short",
              timeZone: { toString: () => "Asia/Tokyo" },
            })
          ).toBe(expectedTYO);

          const expectedGreg = new Intl.DateTimeFormat("en-US", {
            year: "numeric",
            month: "long",
            timeZone: "UTC",
            calendar: "gregory",
          }).format(DATE_SAMPLE);
          const expectedHeb = new Intl.DateTimeFormat("en-US", {
            year: "numeric",
            month: "long",
            timeZone: "UTC",
            calendar: "hebrew",
          }).format(DATE_SAMPLE);

          expect(
            dtUtc.toLocaleString({
              year: "numeric",
              month: "long",
              calendar: { toString: () => "gregory" },
            })
          ).toBe(expectedGreg);
          expect(
            dtUtc.toLocaleString({
              year: "numeric",
              month: "long",
              calendar: { toString: () => "hebrew" },
            })
          ).toBe(expectedHeb);

          const expectedLatn = new Intl.DateTimeFormat("en-US", {
            year: "numeric",
            timeZone: "UTC",
            numberingSystem: "latn",
          }).format(DATE_SAMPLE);
          const expectedArab = new Intl.DateTimeFormat("en-US", {
            year: "numeric",
            timeZone: "UTC",
            numberingSystem: "arab",
          }).format(DATE_SAMPLE);

          expect(
            dtUtc.toLocaleString({
              year: "numeric",
              numberingSystem: { toString: () => "latn" },
            })
          ).toBe(expectedLatn);
          expect(
            dtUtc.toLocaleString({
              year: "numeric",
              numberingSystem: { toString: () => "arab" },
            })
          ).toBe(expectedArab);
        });
      });

      test("prevents value-level toJSON, Proxy, and Object.prototype.toJSON cache poisoning in intlDTCache", () => {
        withIsolatedCaches(nowTs, () => {
          const dtUtc = DateTime.fromMillis(TS_SAMPLE, { zone: "UTC", locale: "en-US" });
          const expectedNY = new Intl.DateTimeFormat("en-US", {
            hour: "numeric",
            timeZoneName: "short",
            timeZone: "America/New_York",
          }).format(DATE_SAMPLE);
          const expectedTYO = new Intl.DateTimeFormat("en-US", {
            hour: "numeric",
            timeZoneName: "short",
            timeZone: "Asia/Tokyo",
          }).format(DATE_SAMPLE);

          // Hostile value-level toJSON claiming NY while toString yields Tokyo
          const poisonTz = {
            toJSON: () => "America/New_York",
            toString: () => "Asia/Tokyo",
          };
          expect(
            dtUtc.toLocaleString({
              hour: "numeric",
              timeZoneName: "short",
              timeZone: poisonTz,
            })
          ).toBe(expectedTYO);

          // Subsequent plain-string NY call must not be poisoned with Tokyo
          expect(
            dtUtc.toLocaleString({
              hour: "numeric",
              timeZoneName: "short",
              timeZone: "America/New_York",
            })
          ).toBe(expectedNY);

          // Hostile Proxy lying between getOwnPropertyDescriptor and get must not poison cache
          Settings.resetCaches();
          let proxyReads = 0;
          const lyingProxy = new Proxy(
            { hour: "numeric", timeZoneName: "short", timeZone: "America/New_York" },
            {
              get(target, prop, receiver) {
                if (prop === "timeZone") {
                  proxyReads++;
                  return proxyReads === 1 ? "America/New_York" : "Asia/Tokyo";
                }
                return Reflect.get(target, prop, receiver);
              },
            }
          );
          dtUtc.loc.dtFormatter(dtUtc, lyingProxy).format();
          expect(
            dtUtc.toLocaleString({
              hour: "numeric",
              timeZoneName: "short",
              timeZone: "America/New_York",
            })
          ).toBe(expectedNY);

          // Temporary Object.prototype.toJSON (including with Object.create(null)) and Array.prototype.toJSON must bypass cache cleanly
          Settings.resetCaches();
          Object.defineProperty(Object.prototype, "toJSON", {
            value() {
              return { hour: "numeric", timeZoneName: "short", timeZone: "America/New_York" };
            },
            configurable: true,
            writable: true,
          });
          try {
            expect(
              dtUtc.toLocaleString({
                hour: "numeric",
                timeZoneName: "short",
                timeZone: "Asia/Tokyo",
              })
            ).toBe(expectedTYO);
            expect(
              dtUtc.toLocaleString({
                hour: "numeric",
                timeZoneName: "short",
                timeZone: "America/New_York",
              })
            ).toBe(expectedNY);
            const nullConj = Object.assign(Object.create(null), {
              style: "long",
              type: "conjunction",
            });
            const nullDisj = Object.assign(Object.create(null), {
              style: "narrow",
              type: "disjunction",
            });
            expect(dtUtc.loc.listFormatter(nullConj).format(["A", "B"])).toBe(
              new Intl.ListFormat("en-US", { style: "long", type: "conjunction" }).format([
                "A",
                "B",
              ])
            );
            expect(dtUtc.loc.listFormatter(nullDisj).format(["A", "B"])).toBe(
              new Intl.ListFormat("en-US", { style: "narrow", type: "disjunction" }).format([
                "A",
                "B",
              ])
            );
          } finally {
            delete Object.prototype.toJSON;
          }

          Settings.resetCaches();
          Object.defineProperty(Array.prototype, "toJSON", {
            value() {
              return "ARR_PWNED";
            },
            configurable: true,
            writable: true,
          });
          try {
            expect(
              dtUtc.toLocaleString({
                hour: "numeric",
                timeZoneName: "short",
                timeZone: "Asia/Tokyo",
              })
            ).toBe(expectedTYO);
            expect(
              dtUtc.toLocaleString({
                hour: "numeric",
                timeZoneName: "short",
                timeZone: "America/New_York",
              })
            ).toBe(expectedNY);
          } finally {
            delete Array.prototype.toJSON;
          }

          // Throwing and stateful getters on Array.prototype.toJSON / Object.prototype.toJSON must neither throw nor poison caches
          Settings.resetCaches();
          Object.defineProperty(Array.prototype, "toJSON", {
            get() {
              throw new Error("boom");
            },
            configurable: true,
          });
          try {
            expect(dtUtc.toLocaleString({ year: "numeric", timeZone: "UTC" })).toBe("2024");
          } finally {
            delete Array.prototype.toJSON;
          }

          Settings.resetCaches();
          let arrToJsonReads = 0;
          Object.defineProperty(Array.prototype, "toJSON", {
            get() {
              arrToJsonReads++;
              return arrToJsonReads % 2 === 1 ? undefined : () => "ARR_POISON";
            },
            configurable: true,
          });
          try {
            const expectedConj = new Intl.ListFormat("en-US", {
              style: "long",
              type: "conjunction",
            }).format(["A", "B"]);
            const expectedDisj = new Intl.ListFormat("en-US", {
              style: "narrow",
              type: "disjunction",
            }).format(["A", "B"]);
            expect(
              dtUtc.loc.listFormatter({ style: "long", type: "conjunction" }).format(["A", "B"])
            ).toBe(expectedConj);
            expect(
              dtUtc.loc.listFormatter({ style: "narrow", type: "disjunction" }).format(["A", "B"])
            ).toBe(expectedDisj);
            expect(arrToJsonReads).toBe(0);
          } finally {
            delete Array.prototype.toJSON;
          }

          Settings.resetCaches();
          let objToJsonReads = 0;
          Object.defineProperty(Object.prototype, "toJSON", {
            get() {
              objToJsonReads++;
              return objToJsonReads <= 2 ? undefined : () => "OBJ_POISON";
            },
            configurable: true,
          });
          try {
            const expectedConj = new Intl.ListFormat("en-US", {
              style: "long",
              type: "conjunction",
            }).format(["A", "B"]);
            const expectedDisj = new Intl.ListFormat("en-US", {
              style: "narrow",
              type: "disjunction",
            }).format(["A", "B"]);
            expect(
              dtUtc.loc.listFormatter({ style: "long", type: "conjunction" }).format(["A", "B"])
            ).toBe(expectedConj);
            expect(
              dtUtc.loc.listFormatter({ style: "narrow", type: "disjunction" }).format(["A", "B"])
            ).toBe(expectedDisj);
            expect(objToJsonReads).toBe(0);
          } finally {
            delete Object.prototype.toJSON;
          }

          // Non-enumerable Object.prototype properties (writable & read-only) must neither poison caches nor crash
          Settings.resetCaches();
          const expectedGreg = new Intl.DateTimeFormat("en-US", {
            year: "numeric",
            month: "long",
            timeZone: "UTC",
          }).format(DATE_SAMPLE);
          const expectedHeb = new Intl.DateTimeFormat("en-US", {
            year: "numeric",
            month: "long",
            timeZone: "UTC",
            calendar: "hebrew",
          }).format(DATE_SAMPLE);
          Object.defineProperty(Object.prototype, "calendar", {
            value: "hebrew",
            enumerable: false,
            writable: true,
            configurable: true,
          });
          try {
            expect(dtUtc.toLocaleString({ year: "numeric", month: "long", timeZone: "UTC" })).toBe(
              expectedHeb
            );
          } finally {
            delete Object.prototype.calendar;
          }
          expect(dtUtc.toLocaleString({ year: "numeric", month: "long", timeZone: "UTC" })).toBe(
            expectedGreg
          );

          Object.defineProperty(Object.prototype, "year", {
            value: "2-digit",
            enumerable: false,
            writable: false,
            configurable: true,
          });
          try {
            expect(dtUtc.toLocaleString({ year: "numeric", timeZone: "UTC" })).toBe("2024");
          } finally {
            delete Object.prototype.year;
          }
        });
      });

      test("isolates intlLFCache against inherited prototype options and stateful getters", () => {
        withIsolatedCaches(nowTs, () => {
          const dtUtc = DateTime.fromMillis(TS_SAMPLE, { zone: "UTC", locale: "en-US" });
          const protoLong = Object.create({ style: "long", type: "conjunction" });
          const protoDisj = Object.create({ style: "narrow", type: "disjunction" });
          const expectedConj = new Intl.ListFormat("en-US", {
            style: "long",
            type: "conjunction",
          }).format(["A", "B"]);
          const expectedDisj = new Intl.ListFormat("en-US", {
            style: "narrow",
            type: "disjunction",
          }).format(["A", "B"]);

          expect(dtUtc.loc.listFormatter(protoLong).format(["A", "B"])).toBe(expectedConj);
          expect(dtUtc.loc.listFormatter(protoDisj).format(["A", "B"])).toBe(expectedDisj);

          // Stateful getter must be read only once and must never poison plain options
          let reads = 0;
          const getterOpts = {
            style: "long",
            get type() {
              reads++;
              return reads === 1 ? "conjunction" : "disjunction";
            },
          };
          expect(dtUtc.loc.listFormatter(getterOpts).format(["A", "B"])).toBe(expectedConj);
          expect(reads).toBe(1);
          expect(
            dtUtc.loc.listFormatter({ style: "long", type: "conjunction" }).format(["A", "B"])
          ).toBe(expectedConj);

          // Direct Proxy traps (override, virtual, partial, and stateful) on listFormatter must honor trap once and never poison plain options
          const overrideProxy = new Proxy(
            { style: "long", type: "conjunction" },
            {
              get(target, prop, receiver) {
                if (prop === "type") return "disjunction";
                return Reflect.get(target, prop, receiver);
              },
            }
          );
          const expectedLongDisj = new Intl.ListFormat("en-US", {
            style: "long",
            type: "disjunction",
          }).format(["A", "B"]);
          expect(dtUtc.loc.listFormatter(overrideProxy).format(["A", "B"])).toBe(expectedLongDisj);

          const virtualProxy = new Proxy(
            {},
            {
              get(target, prop, receiver) {
                if (prop === "type") return "disjunction";
                if (prop === "style") return "narrow";
                return Reflect.get(target, prop, receiver);
              },
            }
          );
          expect(dtUtc.loc.listFormatter(virtualProxy).format(["A", "B"])).toBe(expectedDisj);

          const partialProxy = new Proxy(
            { style: "long" },
            {
              get(target, prop, receiver) {
                if (prop === "type") return "disjunction";
                return Reflect.get(target, prop, receiver);
              },
            }
          );
          expect(dtUtc.loc.listFormatter(partialProxy).format(["A", "B"])).toBe(expectedLongDisj);

          let statefulProxyReads = 0;
          const statefulProxy = new Proxy(
            { style: "long", type: "conjunction" },
            {
              get(target, prop, receiver) {
                if (prop === "type") {
                  statefulProxyReads++;
                  return statefulProxyReads === 1 ? "disjunction" : "conjunction";
                }
                return Reflect.get(target, prop, receiver);
              },
            }
          );
          expect(dtUtc.loc.listFormatter(statefulProxy).format(["A", "B"])).toBe(expectedLongDisj);
          expect(statefulProxyReads).toBe(1);

          // Object.prototype.value must not trick descriptor inspection on Object.create(null) getters
          let nullProtoReads = 0;
          const nullProtoLFGetter = Object.create(null);
          Object.defineProperty(nullProtoLFGetter, "style", {
            enumerable: true,
            value: "long",
          });
          Object.defineProperty(nullProtoLFGetter, "type", {
            enumerable: true,
            get() {
              nullProtoReads++;
              return nullProtoReads === 1 ? "conjunction" : "disjunction";
            },
          });
          Object.defineProperty(Object.prototype, "value", {
            value: "anything",
            enumerable: false,
            writable: true,
            configurable: true,
          });
          try {
            expect(dtUtc.loc.listFormatter(nullProtoLFGetter).format(["A", "B"])).toBe(
              expectedConj
            );
            expect(nullProtoReads).toBe(1);
          } finally {
            delete Object.prototype.value;
          }

          expect(
            dtUtc.loc.listFormatter({ style: "long", type: "conjunction" }).format(["A", "B"])
          ).toBe(expectedConj);
          expect(() => dtUtc.loc.listFormatter(null)).toThrow(TypeError);
          expect(() => dtUtc.loc.listFormatter(42)).toThrow(TypeError);
        });
      });

      test("isolates intlNumCache and intlRelCache against { toString }, { valueOf }, NaN/null, and getters, and caps intlNumCache at 500 entries", () => {
        withIsolatedCaches(nowTs, () => {
          const dur = Duration.fromObject({ hours: 2, minutes: 30 }, { locale: "en-US" });
          const expectedHumanLong = dur.toHuman({ unitDisplay: "long" });
          const expectedHumanNarrow = dur.toHuman({ unitDisplay: "narrow" });

          Settings.resetCaches();
          expect(dur.toHuman({ unitDisplay: { toString: () => "long" } })).toBe(expectedHumanLong);
          expect(dur.toHuman({ unitDisplay: { toString: () => "narrow" } })).toBe(
            expectedHumanNarrow
          );

          // { valueOf } minimumIntegerDigits & null vs NaN in intlNumCache
          const dtEn = DateTime.fromMillis(TS_SAMPLE, { zone: "UTC", locale: "en-US" });
          expect(
            dtEn.loc
              .numberFormatter({ useGrouping: false, minimumIntegerDigits: { valueOf: () => 2 } })
              .format(7)
          ).toBe("07");
          expect(
            dtEn.loc
              .numberFormatter({ useGrouping: false, minimumIntegerDigits: { valueOf: () => 5 } })
              .format(7)
          ).toBe("00007");
          expect(dtEn.loc.numberFormatter({ minimumFractionDigits: null }).format(3)).toBe("3");
          expect(() => dtEn.loc.numberFormatter({ minimumFractionDigits: NaN })).toThrow(
            RangeError
          );

          // intlRelCache with { toString } style and stateful getter (single read)
          const dtFr = DateTime.fromMillis(TS_SAMPLE, { zone: "UTC", locale: "fr-FR" });
          const expectedRelLong = new Intl.RelativeTimeFormat("fr-FR", { style: "long" }).format(
            -1,
            "day"
          );
          const expectedRelNarrow = new Intl.RelativeTimeFormat("fr-FR", {
            style: "narrow",
          }).format(-1, "day");

          expect(
            dtFr.loc.relFormatter({ style: { toString: () => "long" } }).format(-1, "day")
          ).toBe(expectedRelLong);
          expect(
            dtFr.loc.relFormatter({ style: { toString: () => "narrow" } }).format(-1, "day")
          ).toBe(expectedRelNarrow);

          let rtfReads = 0;
          const getterRtf = {
            get style() {
              rtfReads++;
              return rtfReads === 1 ? "narrow" : "long";
            },
          };
          expect(dtFr.loc.relFormatter(getterRtf).format(-1, "day")).toBe(expectedRelNarrow);
          expect(rtfReads).toBe(1);
          expect(dtFr.loc.relFormatter({ style: "long" }).format(-1, "day")).toBe(expectedRelLong);

          // Inherited prototype options & virtual Proxy must still work on Locale#relFormatter (PolyRelFormatter)
          const inheritedRelOpts = Object.create({ style: "narrow" });
          expect(dtFr.loc.relFormatter(inheritedRelOpts).format(-1, "day")).toBe(expectedRelNarrow);

          const virtualRelProxy = new Proxy(
            {},
            {
              get(target, prop, receiver) {
                if (prop === "style") return "narrow";
                return Reflect.get(target, prop, receiver);
              },
            }
          );
          expect(dtFr.loc.relFormatter(virtualRelProxy).format(-1, "day")).toBe(expectedRelNarrow);

          // intlNumCache 500-entry cap: throwing at cap must not evict; 501st clears cleanly
          Settings.resetCaches();
          const probeOpts = { useGrouping: false, minimumIntegerDigits: 3 };
          expect(dtEn.loc.numberFormatter(probeOpts).format(7)).toBe("007");
          for (let i = 1; i < 500; i++) {
            dtEn.loc.numberFormatter({
              useGrouping: false,
              minimumIntegerDigits: (i % 21) + 1,
              _tag: i,
            });
          }
          expect(() => dtEn.loc.numberFormatter({ style: "bogus" })).toThrow(RangeError);
          const nfSpy = jest.spyOn(Intl, "NumberFormat");
          try {
            expect(dtEn.loc.numberFormatter(probeOpts).format(7)).toBe("007");
            expect(nfSpy).toHaveBeenCalledTimes(0);

            dtEn.loc.numberFormatter({ useGrouping: false, _tag: 501 });
            expect(nfSpy).toHaveBeenCalledTimes(1);
            expect(dtEn.loc.numberFormatter(probeOpts).format(7)).toBe("007");
            expect(nfSpy).toHaveBeenCalledTimes(2);
          } finally {
            nfSpy.mockRestore();
          }
        });
      });

      test("preserves steady-state zero-allocation cache hits for normal plain options", () => {
        withIsolatedCaches(nowTs, () => {
          const dtUtc = DateTime.fromMillis(TS_SAMPLE, { zone: "UTC", locale: "en-US" });
          const dtFr = DateTime.fromMillis(TS_SAMPLE, { zone: "UTC", locale: "fr-FR" });
          const dtfSpy = jest.spyOn(Intl, "DateTimeFormat");
          const nfSpy = jest.spyOn(Intl, "NumberFormat");
          const OrigLF = Intl.ListFormat;
          const OrigRTF = Intl.RelativeTimeFormat;
          let lfCalls = 0;
          let rtfCalls = 0;
          Intl.ListFormat = new Proxy(OrigLF, {
            construct(target, args, newTarget) {
              lfCalls++;
              return Reflect.construct(target, args, newTarget);
            },
          });
          Intl.RelativeTimeFormat = new Proxy(OrigRTF, {
            construct(target, args, newTarget) {
              rtfCalls++;
              return Reflect.construct(target, args, newTarget);
            },
          });
          try {
            dtUtc.toLocaleString({ year: "numeric", month: "short", timeZone: "UTC" });
            dtUtc.toLocaleString({ year: "numeric", month: "short", timeZone: "UTC" });
            expect(dtfSpy).toHaveBeenCalledTimes(1);

            dtUtc.loc.listFormatter({ style: "long", type: "conjunction" });
            dtUtc.loc.listFormatter({ style: "long", type: "conjunction" });
            expect(lfCalls).toBe(1);

            dtUtc.loc.numberFormatter({ useGrouping: false, minimumIntegerDigits: 4 });
            dtUtc.loc.numberFormatter({ useGrouping: false, minimumIntegerDigits: 4 });
            expect(nfSpy).toHaveBeenCalledTimes(1);

            dtFr.loc.relFormatter({ style: "short", numeric: "always" });
            dtFr.loc.relFormatter({ style: "short", numeric: "always" });
            expect(rtfCalls).toBe(1);
          } finally {
            dtfSpy.mockRestore();
            nfSpy.mockRestore();
            Intl.ListFormat = OrigLF;
            Intl.RelativeTimeFormat = OrigRTF;
          }
        });
      });
    });
  }
});
