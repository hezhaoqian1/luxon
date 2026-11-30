/* global test expect describe */

import { DateTime, IANAZone, Interval, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const DIGIT_SEG1_ZONES = [
  ["EST5EDT", -300, -240],
  ["CST6CDT", -360, -300],
  ["MST7MDT", -420, -360],
  ["PST8PDT", -480, -420],
  ["GMT0", 0, 0],
  ["GMT+0", 0, 0],
  ["GMT-0", 0, 0],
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

describe("IANA zone identifiers with digits in first segment (Wave 5 #5)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    const sampleDate = season === "winter" ? "2024-01-15" : "2024-06-15";

    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips ISO extendedZone and SQL includeZone for all segment-1-digit IANA aliases", () => {
        withFrozenSettings(nowTs, () => {
          for (const [zoneName, winterOffset, summerOffset] of DIGIT_SEG1_ZONES) {
            expect(IANAZone.isValidZone(zoneName)).toBe(true);
            const expectedOffset = season === "winter" ? winterOffset : summerOffset;
            const orig = DateTime.fromISO(`${sampleDate}T12:30:00Z`, { zone: zoneName });
            expect(orig.isValid).toBe(true);
            expect(orig.offset).toBe(expectedOffset);

            // ISO extendedZone round-trip
            const isoStr = orig.toISO({ extendedZone: true });
            const parsedIso = DateTime.fromISO(isoStr, { setZone: true });
            expect(parsedIso.isValid).toBe(true);
            expect(parsedIso.zoneName).toBe(zoneName);
            expect(parsedIso.offset).toBe(expectedOffset);
            expect(parsedIso.toMillis()).toBe(orig.toMillis());

            // ISO date-only with [ZONE]
            const dateOnly = DateTime.fromISO(`${sampleDate}[${zoneName}]`, { setZone: true });
            expect(dateOnly.isValid).toBe(true);
            expect(dateOnly.zoneName).toBe(zoneName);
            expect(dateOnly.offset).toBe(expectedOffset);

            // SQL includeZone round-trip
            const sqlStr = orig.toSQL({ includeZone: true });
            const parsedSql = DateTime.fromSQL(sqlStr, { setZone: true });
            expect(parsedSql.isValid).toBe(true);
            expect(parsedSql.zoneName).toBe(zoneName);
            expect(parsedSql.offset).toBe(expectedOffset);
            expect(parsedSql.toMillis()).toBe(orig.toMillis());

            // Bare SQL time with zone
            const bareSql = DateTime.fromSQL(`12:30:00 ${zoneName}`, { setZone: true });
            expect(bareSql.isValid).toBe(true);
            expect(bareSql.zoneName).toBe(zoneName);
            expect(bareSql.hour).toBe(12);
            expect(bareSql.minute).toBe(30);
          }

          // Interval.fromISO with segment-1-digit IANA zone
          const iv = Interval.fromISO(
            `${sampleDate}T10:00:00[EST5EDT]/${sampleDate}T11:30:00[EST5EDT]`,
            { setZone: true }
          );
          expect(iv.isValid).toBe(true);
          expect(iv.start.zoneName).toBe("EST5EDT");
          expect(iv.end.zoneName).toBe("EST5EDT");
          expect(iv.length("minutes")).toBe(90);
        });
      });

      test("round-trips every supported Intl IANA timeZone through fromISO and fromSQL", () => {
        withFrozenSettings(nowTs, () => {
          const allZones = new Set(Intl.supportedValuesOf("timeZone"));
          for (const [z] of DIGIT_SEG1_ZONES) allZones.add(z);

          for (const z of allZones) {
            if (!IANAZone.isValidZone(z)) continue;
            const orig = DateTime.fromISO(`${sampleDate}T12:30:00Z`, { zone: z });
            const parsedIso = DateTime.fromISO(orig.toISO({ extendedZone: true }), {
              setZone: true,
            });
            expect(parsedIso.isValid).toBe(true);
            expect(parsedIso.toMillis()).toBe(orig.toMillis());

            const parsedSql = DateTime.fromSQL(orig.toSQL({ includeZone: true }), {
              setZone: true,
            });
            expect(parsedSql.isValid).toBe(true);
            expect(parsedSql.toMillis()).toBe(orig.toMillis());
          }
        });
      });

      test("does not match leading digits or +/- offsets as IANA zone names", () => {
        withFrozenSettings(nowTs, () => {
          const invalidSql = [
            "2024-06-15 12:30:00 12345",
            "12:30:00 12345",
            "2024-06-15 12:30:00123",
            "2024-06-15 12:30:00 +5",
            "2024-06-15 12:30:00 -5",
            "2024-06-15 12:30:00+5",
            "2024-06-15 12:30:00-5",
          ];
          for (const bad of invalidSql) {
            const dt = DateTime.fromSQL(bad, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
          }

          const invalidIso = [
            "2024-06-15T12:30:00[+0500]",
            "2024-06-15T12:30:00[-0500]",
            "2024-06-15T12:30:00[+05]",
            "2024-06-15T12:30:00[12345]",
          ];
          for (const bad of invalidIso) {
            const dt = DateTime.fromISO(bad, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
          }

          // Valid SQL offsets and multi-segment IANA zones remain intact
          const plusOff = DateTime.fromSQL("2024-06-15 12:30:00 +05:00", { setZone: true });
          expect(plusOff.isValid).toBe(true);
          expect(plusOff.offset).toBe(300);

          const minusOff = DateTime.fromSQL("2024-06-15 12:30:00 -05:00", { setZone: true });
          expect(minusOff.isValid).toBe(true);
          expect(minusOff.offset).toBe(-300);

          const bareTime = DateTime.fromSQL("01:02:03");
          expect(bareTime.isValid).toBe(true);
          expect(bareTime.hour).toBe(1);
          expect(bareTime.minute).toBe(2);
          expect(bareTime.second).toBe(3);

          const etcGmt = DateTime.fromSQL("2024-06-15 12:30:00 Etc/GMT+5", { setZone: true });
          expect(etcGmt.isValid).toBe(true);
          expect(etcGmt.zoneName).toBe("Etc/GMT+5");
          expect(etcGmt.offset).toBe(-300);

          const threeSeg = DateTime.fromSQL("2024-06-15 12:30:00 America/Argentina/Buenos_Aires", {
            setZone: true,
          });
          expect(threeSeg.isValid).toBe(true);
          expect(threeSeg.zoneName).toBe("America/Argentina/Buenos_Aires");
        });
      });
    });
  }
});
