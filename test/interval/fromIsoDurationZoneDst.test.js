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
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    defaultWeekSettings: Settings.defaultWeekSettings,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.defaultWeekSettings = null;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.defaultWeekSettings = saved.defaultWeekSettings;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("Interval.fromISO evaluates duration in embedded offset/zone before converting to opts.zone", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("<start>/<duration> evaluates DST calendar durations in embedded zone before converting to target zone", () => {
        withFrozenSettings(nowTs, () => {
          // UTC start projected into America/New_York across spring-forward: P1D in UTC is 24h, not 23h
          const utcInNy = Interval.fromISO("2024-03-10T05:00:00Z/P1D", {
            zone: "America/New_York",
          });
          expect(utcInNy.isValid).toBe(true);
          expect(utcInNy.start.zoneName).toBe("America/New_York");
          expect(utcInNy.end.zoneName).toBe("America/New_York");
          expect(utcInNy.start.toISO()).toBe("2024-03-10T00:00:00.000-05:00");
          expect(utcInNy.end.toISO()).toBe("2024-03-11T01:00:00.000-04:00");
          expect(utcInNy.length("hours")).toBe(24);

          // UTC start with default host zone (America/New_York) across fall-back: P1D in UTC is 24h, not 25h
          const utcDefaultNy = Interval.fromISO("2024-11-03T04:00:00Z/P1D");
          expect(utcDefaultNy.isValid).toBe(true);
          expect(utcDefaultNy.start.zoneName).toBe("America/New_York");
          expect(utcDefaultNy.end.zoneName).toBe("America/New_York");
          expect(utcDefaultNy.length("hours")).toBe(24);

          // Fixed offset (-05:00) projected into America/New_York across spring-forward: 24h
          const fixedOffsetInNy = Interval.fromISO("2024-03-10T00:00:00-05:00/P1D", {
            zone: "America/New_York",
          });
          expect(fixedOffsetInNy.isValid).toBe(true);
          expect(fixedOffsetInNy.start.zoneName).toBe("America/New_York");
          expect(fixedOffsetInNy.end.zoneName).toBe("America/New_York");
          expect(fixedOffsetInNy.length("hours")).toBe(24);

          // America/New_York embedded IANA zone projected into UTC across spring-forward: 23h
          const nyInUtc = Interval.fromISO("2024-03-10T00:00:00-05:00[America/New_York]/P1D", {
            zone: "UTC",
          });
          expect(nyInUtc.isValid).toBe(true);
          expect(nyInUtc.start.zoneName).toBe("UTC");
          expect(nyInUtc.end.zoneName).toBe("UTC");
          expect(nyInUtc.start.toISO()).toBe("2024-03-10T05:00:00.000Z");
          expect(nyInUtc.end.toISO()).toBe("2024-03-11T04:00:00.000Z");
          expect(nyInUtc.length("hours")).toBe(23);

          // America/New_York embedded IANA zone projected into UTC across fall-back: 25h
          const nyFallInUtc = Interval.fromISO("2024-11-03T00:00:00-04:00[America/New_York]/P1D", {
            zone: "UTC",
          });
          expect(nyFallInUtc.isValid).toBe(true);
          expect(nyFallInUtc.start.zoneName).toBe("UTC");
          expect(nyFallInUtc.end.zoneName).toBe("UTC");
          expect(nyFallInUtc.length("hours")).toBe(25);

          // Southern Hemisphere: America/Santiago midnight spring-forward (23h) and fall-back (25h)
          const santiagoSpring = Interval.fromISO(
            "2024-09-07T23:00:00-04:00[America/Santiago]/P1D",
            { zone: "UTC" }
          );
          expect(santiagoSpring.isValid).toBe(true);
          expect(santiagoSpring.start.zoneName).toBe("UTC");
          expect(santiagoSpring.end.zoneName).toBe("UTC");
          expect(santiagoSpring.length("hours")).toBe(23);

          const santiagoFall = Interval.fromISO("2024-04-06T12:00:00-03:00[America/Santiago]/P1D", {
            zone: "UTC",
          });
          expect(santiagoFall.isValid).toBe(true);
          expect(santiagoFall.length("hours")).toBe(25);

          // Half-hour DST: Australia/Lord_Howe spring-forward (23.5h) and fall-back (24.5h)
          const lordHoweSpring = Interval.fromISO(
            "2024-10-06T00:00:00+10:30[Australia/Lord_Howe]/P1D",
            { zone: "UTC" }
          );
          expect(lordHoweSpring.isValid).toBe(true);
          expect(lordHoweSpring.start.zoneName).toBe("UTC");
          expect(lordHoweSpring.end.zoneName).toBe("UTC");
          expect(lordHoweSpring.length("hours")).toBe(23.5);

          const lordHoweFall = Interval.fromISO(
            "2024-04-07T00:00:00+11:00[Australia/Lord_Howe]/P1D",
            { zone: "UTC" }
          );
          expect(lordHoweFall.isValid).toBe(true);
          expect(lordHoweFall.length("hours")).toBe(24.5);

          // 2-hour DST: Antarctica/Troll spring-forward (22h) and fall-back (26h)
          const trollSpring = Interval.fromISO("2024-03-31T00:00:00+00:00[Antarctica/Troll]/P1D", {
            zone: "UTC",
          });
          expect(trollSpring.isValid).toBe(true);
          expect(trollSpring.start.zoneName).toBe("UTC");
          expect(trollSpring.end.zoneName).toBe("UTC");
          expect(trollSpring.length("hours")).toBe(22);

          const trollFall = Interval.fromISO("2024-10-27T00:00:00+02:00[Antarctica/Troll]/P1D", {
            zone: "UTC",
          });
          expect(trollFall.isValid).toBe(true);
          expect(trollFall.length("hours")).toBe(26);

          // RFC 9557 Z[IANA] evaluates duration in the annotated IANA zone
          const zIanaInUtc = Interval.fromISO("2024-03-10T05:00:00Z[America/New_York]/P1D", {
            zone: "UTC",
          });
          expect(zIanaInUtc.isValid).toBe(true);
          expect(zIanaInUtc.start.zoneName).toBe("UTC");
          expect(zIanaInUtc.end.zoneName).toBe("UTC");
          expect(zIanaInUtc.length("hours")).toBe(23);

          // Month-boundary calendar arithmetic uses embedded zone date, not target zone date
          // 2024-05-01T01:00:00+05:00 is 2024-04-30T20:00:00Z: +P1M in +05:00 is 31 days (to Jun 1), not 30 days
          const monthBoundary = Interval.fromISO("2024-05-01T01:00:00+05:00/P1M", {
            zone: "UTC",
          });
          expect(monthBoundary.isValid).toBe(true);
          expect(monthBoundary.start.toISO()).toBe("2024-04-30T20:00:00.000Z");
          expect(monthBoundary.end.toISO()).toBe("2024-05-31T20:00:00.000Z");
          expect(monthBoundary.length("days")).toBe(31);
        });
      });

      test("<duration>/<end> evaluates DST calendar durations in embedded zone before converting to target zone", () => {
        withFrozenSettings(nowTs, () => {
          // UTC end projected into America/New_York across spring-forward: 24h
          const utcEndInNy = Interval.fromISO("P1D/2024-03-11T05:00:00Z", {
            zone: "America/New_York",
          });
          expect(utcEndInNy.isValid).toBe(true);
          expect(utcEndInNy.start.zoneName).toBe("America/New_York");
          expect(utcEndInNy.end.zoneName).toBe("America/New_York");
          expect(utcEndInNy.start.toISO()).toBe("2024-03-10T00:00:00.000-05:00");
          expect(utcEndInNy.end.toISO()).toBe("2024-03-11T01:00:00.000-04:00");
          expect(utcEndInNy.length("hours")).toBe(24);

          // America/New_York end projected into UTC across spring-forward: 23h
          const nyEndInUtc = Interval.fromISO("P1D/2024-03-11T00:00:00-04:00[America/New_York]", {
            zone: "UTC",
          });
          expect(nyEndInUtc.isValid).toBe(true);
          expect(nyEndInUtc.start.zoneName).toBe("UTC");
          expect(nyEndInUtc.end.zoneName).toBe("UTC");
          expect(nyEndInUtc.start.toISO()).toBe("2024-03-10T05:00:00.000Z");
          expect(nyEndInUtc.end.toISO()).toBe("2024-03-11T04:00:00.000Z");
          expect(nyEndInUtc.length("hours")).toBe(23);

          // America/Santiago, Australia/Lord_Howe, Antarctica/Troll <duration>/<end>
          const santiagoEnd = Interval.fromISO("P1D/2024-09-08T12:00:00-03:00[America/Santiago]", {
            zone: "UTC",
          });
          expect(santiagoEnd.isValid).toBe(true);
          expect(santiagoEnd.length("hours")).toBe(23);

          const lordHoweEnd = Interval.fromISO(
            "P1D/2024-10-07T00:00:00+11:00[Australia/Lord_Howe]",
            { zone: "UTC" }
          );
          expect(lordHoweEnd.isValid).toBe(true);
          expect(lordHoweEnd.length("hours")).toBe(23.5);

          const trollEnd = Interval.fromISO("P1D/2024-04-01T00:00:00+02:00[Antarctica/Troll]", {
            zone: "UTC",
          });
          expect(trollEnd.isValid).toBe(true);
          expect(trollEnd.length("hours")).toBe(22);

          // Exact physical interval invariance: setZone: false matches setZone: true endpoints
          for (const iso of [
            "2024-03-10T05:00:00Z/P1D",
            "2024-03-10T00:00:00-05:00[America/New_York]/P1D",
            "2024-10-06T00:00:00+10:30[Australia/Lord_Howe]/P1D",
            "2024-03-31T00:00:00+00:00[Antarctica/Troll]/P1D",
            "P1D/2024-03-11T05:00:00Z",
            "P1D/2024-03-11T00:00:00-04:00[America/New_York]",
            "P1D/2024-10-07T00:00:00+11:00[Australia/Lord_Howe]",
            "P1D/2024-04-01T00:00:00+02:00[Antarctica/Troll]",
          ]) {
            const kept = Interval.fromISO(iso, { setZone: true });
            const inUtc = Interval.fromISO(iso, { zone: "UTC", setZone: false });
            const inTokyo = Interval.fromISO(iso, { zone: "Asia/Tokyo", setZone: false });
            expect(inUtc.start.toMillis()).toBe(kept.start.toMillis());
            expect(inUtc.end.toMillis()).toBe(kept.end.toMillis());
            expect(inTokyo.start.toMillis()).toBe(kept.start.toMillis());
            expect(inTokyo.end.toMillis()).toBe(kept.end.toMillis());
            expect(inUtc.start.zoneName).toBe("UTC");
            expect(inUtc.end.zoneName).toBe("UTC");
            expect(inTokyo.start.zoneName).toBe("Asia/Tokyo");
            expect(inTokyo.end.zoneName).toBe("Asia/Tokyo");
          }
        });
      });

      test("bare ISO strings without embedded zone evaluate durations in opts.zone or defaultZone", () => {
        withFrozenSettings(nowTs, () => {
          const bareNy = Interval.fromISO("2024-03-10T00:00:00/P1D", {
            zone: "America/New_York",
          });
          expect(bareNy.isValid).toBe(true);
          expect(bareNy.start.zoneName).toBe("America/New_York");
          expect(bareNy.end.zoneName).toBe("America/New_York");
          expect(bareNy.length("hours")).toBe(23);

          const bareNyBefore = Interval.fromISO("P1D/2024-03-11T00:00:00", {
            zone: "America/New_York",
          });
          expect(bareNyBefore.isValid).toBe(true);
          expect(bareNyBefore.length("hours")).toBe(23);

          const bareDefault = Interval.fromISO("2024-03-10T00:00:00/P1D");
          expect(bareDefault.isValid).toBe(true);
          expect(bareDefault.start.zoneName).toBe("America/New_York");
          expect(bareDefault.length("hours")).toBe(23);

          const bareUtc = Interval.fromISO("2024-03-10T00:00:00/P1D", { zone: "UTC" });
          expect(bareUtc.isValid).toBe(true);
          expect(bareUtc.start.zoneName).toBe("UTC");
          expect(bareUtc.length("hours")).toBe(24);

          const bareLordHowe = Interval.fromISO("2024-10-06T00:00:00/P1D", {
            zone: "Australia/Lord_Howe",
          });
          expect(bareLordHowe.isValid).toBe(true);
          expect(bareLordHowe.length("hours")).toBe(23.5);
        });
      });

      test("handles Settings.throwOnInvalid, invalid duration, invalid zone, negative duration, and +-MAX_DATE boundaries", () => {
        withFrozenSettings(nowTs, () => {
          // Negative duration -> end before start
          const negAfter = Interval.fromISO("2024-03-10T05:00:00Z/-P1D", {
            zone: "America/New_York",
          });
          expect(negAfter.isValid).toBe(false);
          expect(negAfter.invalidReason).toBe("end before start");

          const negBefore = Interval.fromISO("-P1D/2024-03-10T05:00:00Z", {
            zone: "America/New_York",
          });
          expect(negBefore.isValid).toBe(false);
          expect(negBefore.invalidReason).toBe("end before start");

          // Invalid duration -> unparsable
          const badDur = Interval.fromISO("2024-03-10T05:00:00Z/PNOTADUR", {
            zone: "America/New_York",
          });
          expect(badDur.isValid).toBe(false);
          expect(badDur.invalidReason).toBe("unparsable");

          // Invalid target zone -> unparsable when !setZone, valid when setZone: true
          const badZone = Interval.fromISO("2024-03-10T05:00:00Z/P1D", {
            zone: "Invalid/Zone",
          });
          expect(badZone.isValid).toBe(false);
          expect(badZone.invalidReason).toBe("unparsable");

          const badZoneKept = Interval.fromISO("2024-03-10T05:00:00Z/P1D", {
            zone: "Invalid/Zone",
            setZone: true,
          });
          expect(badZoneKept.isValid).toBe(true);
          expect(badZoneKept.start.zoneName).toBe("UTC");
          expect(badZoneKept.length("hours")).toBe(24);

          // +-MAX_DATE boundary overflow on duration addition & target-zone projection
          const overflowPlus = Interval.fromISO("+275760-09-12T00:00:00Z/P2D", {
            zone: "America/New_York",
          });
          expect(overflowPlus.isValid).toBe(false);
          expect(overflowPlus.invalidReason).toBe("missing or invalid end");

          const overflowSetZone = Interval.fromISO("+275760-09-12T00:00:00Z/P1D", {
            zone: "UTC+2",
          });
          expect(overflowSetZone.isValid).toBe(false);
          expect(overflowSetZone.invalidReason).toBe("missing or invalid end");

          const underflowSetZone = Interval.fromISO("P1D/-271821-04-21T00:00:00Z", {
            zone: "UTC-2",
          });
          expect(underflowSetZone.isValid).toBe(false);
          expect(underflowSetZone.invalidReason).toBe("missing or invalid start");

          // Valid at +MAX_DATE when target zone shifts away from overflow
          const maxValid = Interval.fromISO("P1D/+275760-09-13T00:00:00Z", {
            zone: "UTC-2",
          });
          expect(maxValid.isValid).toBe(true);
          expect(maxValid.end.toMillis()).toBe(DateTime.fromMillis(8.64e15).toMillis());
          expect(maxValid.length("hours")).toBe(24);

          // Under Settings.throwOnInvalid = true
          Settings.throwOnInvalid = true;
          const validThrow = Interval.fromISO("2024-03-10T05:00:00Z/P1D", {
            zone: "America/New_York",
          });
          expect(validThrow.isValid).toBe(true);
          expect(validThrow.length("hours")).toBe(24);

          const validBeforeThrow = Interval.fromISO(
            "P1D/2024-03-11T00:00:00-04:00[America/New_York]",
            { zone: "UTC" }
          );
          expect(validBeforeThrow.isValid).toBe(true);
          expect(validBeforeThrow.length("hours")).toBe(23);

          expect(() =>
            Interval.fromISO("2024-03-10T05:00:00Z/PNOTADUR", { zone: "America/New_York" })
          ).toThrow(/Invalid Interval: unparsable/);

          expect(() =>
            Interval.fromISO("2024-03-10T05:00:00Z/-P1D", { zone: "America/New_York" })
          ).toThrow(/Invalid Interval: end before start/);

          expect(() => Interval.fromISO("+275760-09-12T00:00:00Z/P1D", { zone: "UTC+2" })).toThrow(
            /Invalid Interval: missing or invalid end/
          );

          expect(() => Interval.fromISO("P1D/-271821-04-21T00:00:00Z", { zone: "UTC-2" })).toThrow(
            /Invalid Interval: missing or invalid start/
          );
        });
      });
    });
  }
});
