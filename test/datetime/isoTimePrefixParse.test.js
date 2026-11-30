/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";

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

describe("ISO time with T/t prefix parsing (Wave 5 #2)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    const expectedDate = season === "winter" ? "2026-01-15" : "2026-07-15";
    const expectedNextDate = season === "winter" ? "2026-01-16" : "2026-07-16";
    const expectedNyOffset = season === "winter" ? -300 : -240;
    const expectedNyOffsetStr = season === "winter" ? "-05:00" : "-04:00";

    describe(`with frozen ${season} Settings.now()`, () => {
      test("parses extended and basic ISO times with leading T or t prefix", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            ["T01:30:00.000-05:00", `${expectedDate}T01:30:00.000-05:00`, "UTC-5", -300],
            ["T013000.000-0500", `${expectedDate}T01:30:00.000-05:00`, "UTC-5", -300],
            ["t01:30:00.000-05:00", `${expectedDate}T01:30:00.000-05:00`, "UTC-5", -300],
            ["t013000.000-0500", `${expectedDate}T01:30:00.000-05:00`, "UTC-5", -300],
            ["T01:30:00Z", `${expectedDate}T01:30:00.000Z`, "UTC", 0],
            ["T013000Z", `${expectedDate}T01:30:00.000Z`, "UTC", 0],
            ["T01:30Z", `${expectedDate}T01:30:00.000Z`, "UTC", 0],
            ["T0130Z", `${expectedDate}T01:30:00.000Z`, "UTC", 0],
            ["T0130-0400", `${expectedDate}T01:30:00.000-04:00`, "UTC-4", -240],
            ["T0130-04", `${expectedDate}T01:30:00.000-04:00`, "UTC-4", -240],
            [
              "T0130",
              `${expectedDate}T01:30:00.000${expectedNyOffsetStr}`,
              "America/New_York",
              expectedNyOffset,
            ],
            [
              "T01:30",
              `${expectedDate}T01:30:00.000${expectedNyOffsetStr}`,
              "America/New_York",
              expectedNyOffset,
            ],
            [
              "T01",
              `${expectedDate}T01:00:00.000${expectedNyOffsetStr}`,
              "America/New_York",
              expectedNyOffset,
            ],
            ["T01Z", `${expectedDate}T01:00:00.000Z`, "UTC", 0],
            ["T01-04:00", `${expectedDate}T01:00:00.000-04:00`, "UTC-4", -240],
            ["T01-0400", `${expectedDate}T01:00:00.000-04:00`, "UTC-4", -240],
            ["T24:00:00Z", `${expectedNextDate}T00:00:00.000Z`, "UTC", 0],
          ];

          for (const [input, expectedIso, expectedZone, expectedOffset] of cases) {
            const dt = DateTime.fromISO(input, { setZone: true });
            expect(dt.isValid).toBe(true);
            expect(dt.toISO()).toBe(expectedIso);
            expect(dt.zoneName).toBe(expectedZone);
            expect(dt.offset).toBe(expectedOffset);
          }

          // Lowercase t with offset and [IANA] extended zone
          const nyLower = DateTime.fromISO(
            `t01:30:00.000${expectedNyOffsetStr}[America/New_York]`,
            { setZone: true }
          );
          expect(nyLower.isValid).toBe(true);
          expect(nyLower.toISO({ extendedZone: true })).toBe(
            `${expectedDate}T01:30:00.000${expectedNyOffsetStr}[America/New_York]`
          );

          // RFC 9557 Z[IANA] preserves UTC instant with T prefix
          const utcTokyo = DateTime.fromISO("T01:30:00.000Z[Asia/Tokyo]", { setZone: true });
          expect(utcTokyo.isValid).toBe(true);
          expect(utcTokyo.toISO({ extendedZone: true })).toBe(
            `${expectedDate}T10:30:00.000+09:00[Asia/Tokyo]`
          );

          // setZone: false converts parsed instant into requested zone
          const toUtc = DateTime.fromISO("T01:30:00.000-05:00", { zone: "UTC" });
          expect(toUtc.isValid).toBe(true);
          expect(toUtc.toISO()).toBe(`${expectedDate}T06:30:00.000Z`);
        });
      });

      test("round-trips DateTime#toISOTime({ includePrefix: true }) in extended and basic formats", () => {
        withFrozenSettings(nowTs, () => {
          const samples = [
            DateTime.fromISO(`${expectedDate}T01:30:00.000Z`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T01:30:00.000-05:00`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T01:30:45.123+05:30`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T01:30:00.000`, { zone: "America/New_York" }),
            DateTime.fromISO(`${expectedDate}T01:30:00.000`, { zone: "America/St_Johns" }),
            DateTime.fromISO(`${expectedDate}T01:30:00.000`, { zone: "Asia/Tokyo" }),
          ];

          const optionSets = [
            { includePrefix: true, format: "extended" },
            { includePrefix: true, format: "basic" },
            { includePrefix: true, format: "extended", suppressMilliseconds: true },
            { includePrefix: true, format: "basic", suppressMilliseconds: true },
            { includePrefix: true, format: "extended", suppressSeconds: true },
            { includePrefix: true, format: "basic", suppressSeconds: true },
          ];

          for (const orig of samples) {
            for (const opts of optionSets) {
              const str = orig.toISOTime(opts);
              expect(str.startsWith("T")).toBe(true);
              const parsed = DateTime.fromISO(str, { setZone: true });
              expect(parsed.isValid).toBe(true);
              expect(parsed.toMillis()).toBe(orig.toMillis());
              expect(parsed.offset).toBe(orig.offset);
            }

            if (orig.zone.type === "iana") {
              const extZoneStr = orig.toISOTime({
                includePrefix: true,
                format: "basic",
                extendedZone: true,
              });
              const parsedExt = DateTime.fromISO(extZoneStr, { setZone: true });
              expect(parsedExt.isValid).toBe(true);
              expect(parsedExt.toMillis()).toBe(orig.toMillis());
              expect(parsedExt.zoneName).toBe(orig.zoneName);
            }
          }
        });
      });

      test("supports Interval.fromISO with T-prefixed time endpoints", () => {
        withFrozenSettings(nowTs, () => {
          const ivEnd = Interval.fromISO("2024-01-01T01:00:00Z/T02:00:00Z", { setZone: true });
          expect(ivEnd.isValid).toBe(true);
          expect(ivEnd.start.toISO()).toBe("2024-01-01T01:00:00.000Z");
          expect(ivEnd.end.toISO()).toBe("2024-01-01T02:00:00.000Z");

          const ivBoth = Interval.fromISO("T01:00:00Z/T02:00:00Z", { setZone: true });
          expect(ivBoth.isValid).toBe(true);
          expect(ivBoth.start.toISO()).toBe(`${expectedDate}T01:00:00.000Z`);
          expect(ivBoth.end.toISO()).toBe(`${expectedDate}T02:00:00.000Z`);
          expect(ivBoth.length("hours")).toBe(1);

          const ivStartDur = Interval.fromISO("T01:00:00Z/PT1H", { setZone: true });
          expect(ivStartDur.isValid).toBe(true);
          expect(ivStartDur.start.toISO()).toBe(`${expectedDate}T01:00:00.000Z`);
          expect(ivStartDur.end.toISO()).toBe(`${expectedDate}T02:00:00.000Z`);

          const ivDurEnd = Interval.fromISO("PT1H/T02:00:00Z", { setZone: true });
          expect(ivDurEnd.isValid).toBe(true);
          expect(ivDurEnd.start.toISO()).toBe(`${expectedDate}T01:00:00.000Z`);
          expect(ivDurEnd.end.toISO()).toBe(`${expectedDate}T02:00:00.000Z`);

          // Round-trip Interval#toISOTime({ includePrefix: true })
          const rtExt = Interval.fromISO(ivBoth.toISOTime({ includePrefix: true }), {
            setZone: true,
          });
          expect(rtExt.isValid).toBe(true);
          expect(rtExt.equals(ivBoth)).toBe(true);

          const rtBasic = Interval.fromISO(
            ivBoth.toISOTime({ includePrefix: true, format: "basic" }),
            { setZone: true }
          );
          expect(rtBasic.isValid).toBe(true);
          expect(rtBasic.equals(ivBoth)).toBe(true);
        });
      });

      test("rejects bare T/t and malformed T-prefixed strings", () => {
        withFrozenSettings(nowTs, () => {
          const invalidUnparsable = [
            "T",
            "t",
            "T-04:00",
            "T+05:00",
            "TZ",
            "Tz",
            "T[America/New_York]",
            "TT01:30:00",
            "T1:30:00",
            "2024-01-01TT01:30:00",
          ];
          for (const bad of invalidUnparsable) {
            const dt = DateTime.fromISO(bad, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
          }

          const outOfRange = DateTime.fromISO("T25:00:00Z", { setZone: true });
          expect(outOfRange.isValid).toBe(false);
          expect(outOfRange.invalidReason).toBe("unit out of range");

          for (const badIv of ["2024-01-01T01:00:00Z/T", "2024-01-01T01:00:00Z/T-04:00"]) {
            const iv = Interval.fromISO(badIv, { setZone: true });
            expect(iv.isValid).toBe(false);
            expect(iv.invalidReason).toBe("unparsable");
          }
        });
      });
    });
  }
});
