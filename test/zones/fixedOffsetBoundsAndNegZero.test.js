/* global test expect describe */

import { DateTime, FixedOffsetZone, Settings } from "../../src/luxon";
import { InvalidDateTimeError } from "../../src/errors";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("FixedOffsetZone offset bounds (-1440 < offset < 1440) and -0 normalization", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("rejects offsets with |offset| >= 1440 and non-integers across constructor, instance, toUTC, and setZone", () => {
        withFrozenSettings(nowTs, () => {
          const outOfRangeOffsets = [
            1440,
            -1440,
            1441,
            -1441,
            1500,
            -1500,
            3600,
            -3600,
            Number.MAX_SAFE_INTEGER,
            Number.MIN_SAFE_INTEGER,
          ];
          const nonIntegerOffsets = [Infinity, -Infinity, NaN, 0.5, -0.5, 1439.5, -1439.5];
          const base = DateTime.utc(2024, 6, 15, 12, 30, 45);

          for (const offset of [...outOfRangeOffsets, ...nonIntegerOffsets]) {
            expect(new FixedOffsetZone(offset).isValid).toBe(false);
            expect(FixedOffsetZone.instance(offset).isValid).toBe(false);

            const viaToUtc = base.toUTC(offset);
            expect(viaToUtc.isValid).toBe(false);
            expect(viaToUtc.invalidReason).toBe("unsupported zone");

            const viaSetZoneNum = base.setZone(offset);
            expect(viaSetZoneNum.isValid).toBe(false);
            expect(viaSetZoneNum.invalidReason).toBe("unsupported zone");

            const viaFromMillis = DateTime.fromMillis(base.toMillis(), { zone: offset });
            expect(viaFromMillis.isValid).toBe(false);
            expect(viaFromMillis.invalidReason).toBe("unsupported zone");

            const viaFromObject = DateTime.fromObject(
              { year: 2024, month: 6, day: 15 },
              { zone: offset }
            );
            expect(viaFromObject.isValid).toBe(false);
            expect(viaFromObject.invalidReason).toBe("unsupported zone");
          }

          // Specifier strings with |offset| >= 24h produce invalid DateTimes via setZone
          for (const spec of ["UTC+24", "UTC-24", "UTC+25:00", "UTC-25:30"]) {
            const dt = base.setZone(spec);
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unsupported zone");
          }

          // Honors Settings.throwOnInvalid = true
          Settings.throwOnInvalid = true;
          for (const offset of [1440, -1440, 1500, 3600]) {
            expect(() => base.toUTC(offset)).toThrow(InvalidDateTimeError);
            expect(() => base.setZone(offset)).toThrow(InvalidDateTimeError);
            expect(() => DateTime.fromMillis(0, { zone: new FixedOffsetZone(offset) })).toThrow(
              InvalidDateTimeError
            );
          }
        });
      });

      test("accepts valid boundary offsets [-1439, 1439] and round-trips RFC 9557 extendedZone ISO", () => {
        withFrozenSettings(nowTs, () => {
          const base = DateTime.utc(2024, 6, 15, 12, 30, 45);
          for (const offset of [-1439, -1380, -720, -210, -1, 0, 1, 330, 840, 1380, 1439]) {
            const zCtor = new FixedOffsetZone(offset);
            const zInst = FixedOffsetZone.instance(offset);
            expect(zCtor.isValid).toBe(true);
            expect(zInst.isValid).toBe(true);
            expect(zCtor.offset()).toBe(offset);
            expect(zInst.offset()).toBe(offset);

            const dt = base.toUTC(offset);
            expect(dt.isValid).toBe(true);
            expect(dt.offset).toBe(offset);

            const isoExt = dt.toISO({ extendedZone: true });
            const reparsed = DateTime.fromISO(isoExt, { setZone: true });
            expect(reparsed.isValid).toBe(true);
            expect(reparsed.toMillis()).toBe(dt.toMillis());
            expect(reparsed.offset).toBe(offset);
          }
        });
      });

      test("normalizes -0 to +0 in FixedOffsetZone constructor, instance, parseSpecifier, and DateTime#offset", () => {
        withFrozenSettings(nowTs, () => {
          const fromCtor = new FixedOffsetZone(-0);
          expect(fromCtor.isValid).toBe(true);
          expect(Object.is(fromCtor.offset(), 0)).toBe(true);
          expect(Object.is(fromCtor.fixed, 0)).toBe(true);
          expect(fromCtor.name).toBe("UTC");
          expect(fromCtor.equals(FixedOffsetZone.utcInstance)).toBe(true);

          const fromInst = FixedOffsetZone.instance(-0);
          expect(fromInst).toBe(FixedOffsetZone.utcInstance);
          expect(Object.is(fromInst.offset(), 0)).toBe(true);

          const fromSpec = FixedOffsetZone.parseSpecifier("UTC-0:00");
          expect(fromSpec.isValid).toBe(true);
          expect(Object.is(fromSpec.offset(), 0)).toBe(true);

          const base = DateTime.utc(2024, 6, 15, 12, 0);
          for (const dt of [
            DateTime.fromMillis(base.toMillis(), { zone: new FixedOffsetZone(-0) }),
            base.toUTC(-0),
            base.setZone(-0),
            base.setZone(new FixedOffsetZone(-0)),
          ]) {
            expect(dt.isValid).toBe(true);
            expect(Object.is(dt.offset, 0)).toBe(true);
            expect(dt.zoneName).toBe("UTC");
          }
        });
      });
    });
  }
});
