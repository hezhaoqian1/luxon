/* global test expect describe */

import { DateTime, FixedOffsetZone, IANAZone, Info, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const NUMERIC_OFFSET_STRINGS = [
  "+05:30",
  "-04:00",
  "-00:00",
  "+00:00",
  "+0530",
  "-0400",
  "+05",
  "-05",
  "+00",
  "-00",
  "+0000",
  "-0000",
  "+23:59",
  "-23:59",
  "+05:30:00",
  "\u221205:00",
  "\u22120500",
  "\u221205",
];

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

describe("IANAZone rejects raw numeric UTC offset strings", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("rejects numeric offsets in normalizeZone, isValidZone, isValidSpecifier, Info.isValidIANAZone, and create", () => {
        withFrozenSettings(nowTs, () => {
          for (const offsetStr of NUMERIC_OFFSET_STRINGS) {
            expect(IANAZone.normalizeZone(offsetStr)).toBe(null);
            expect(IANAZone.isValidZone(offsetStr)).toBe(false);
            expect(IANAZone.isValidSpecifier(offsetStr)).toBe(false);
            expect(Info.isValidIANAZone(offsetStr)).toBe(false);

            const created = IANAZone.create(offsetStr);
            expect(created).toBeInstanceOf(IANAZone);
            expect(created.isValid).toBe(false);
            expect(created.name).toBe(offsetStr);
            expect(created.offset(nowTs)).toBeNaN();

            const normalized = Info.normalizeZone(offsetStr);
            expect(normalized.isValid).toBe(false);

            const dt = DateTime.fromMillis(nowTs, { zone: offsetStr });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unsupported zone");
          }
        });
      });

      test("preserves all Intl-supported IANA zones, legacy links, and UTC+/- fixed offset specifiers", () => {
        withFrozenSettings(nowTs, () => {
          const supported = Intl.supportedValuesOf("timeZone");
          expect(supported.length).toBeGreaterThan(300);

          for (const zoneName of supported) {
            expect(IANAZone.isValidZone(zoneName)).toBe(true);
            expect(IANAZone.isValidSpecifier(zoneName)).toBe(true);
            expect(Info.isValidIANAZone(zoneName)).toBe(true);
            expect(IANAZone.create(zoneName).isValid).toBe(true);
          }

          const legacyAndEtc = [
            "UTC",
            "GMT",
            "GMT+0",
            "GMT-0",
            "GMT0",
            "Etc/GMT",
            "Etc/GMT+5",
            "Etc/GMT-5",
            "Etc/GMT-14",
            "Etc/GMT+12",
            "Etc/GMT-0",
            "EST5EDT",
            "CST6CDT",
            "MST7MDT",
            "PST8PDT",
            "america/nEw_york",
            "EUROPE/PARIS",
          ];
          for (const zoneName of legacyAndEtc) {
            expect(IANAZone.isValidZone(zoneName)).toBe(true);
            expect(Info.isValidIANAZone(zoneName)).toBe(true);
            expect(IANAZone.create(zoneName).isValid).toBe(true);
          }

          // FixedOffsetZone UTC+/- specifiers continue to normalize to valid FixedOffsetZone
          const fixed = Info.normalizeZone("UTC+5:30");
          expect(fixed).toBeInstanceOf(FixedOffsetZone);
          expect(fixed.isValid).toBe(true);
          expect(fixed.offset(nowTs)).toBe(330);
        });
      });
    });
  }
});
