import Duration from "../duration.js";
import { daysInMonth, floorMod } from "./util.js";

const DAY_MS = 86400000;
const GREGORIAN_400Y_MS = 146097 * DAY_MS;

// Howard Hinnant's proleptic Gregorian days_from_civil:
// maps (year, month, day) to exact integer day number since 1970-01-01 without Date.UTC.
function daysFromCivil(year, month, day) {
  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

// Compute highWater - cursor when highWater = earlier.plus(results + 1[lowestOrder])
// overflows JS Date's +MAX_DATE boundary.
function estimateHighWaterSpan(earlier, cursor, later, results, lowestOrder) {
  const nextYears = (results.years || 0) + (lowestOrder === "years" ? 1 : 0);
  const nextQuarters = (results.quarters || 0) + (lowestOrder === "quarters" ? 1 : 0);
  const nextMonths = (results.months || 0) + (lowestOrder === "months" ? 1 : 0);
  const nextWeeks = (results.weeks || 0) + (lowestOrder === "weeks" ? 1 : 0);
  const nextDays = (results.days || 0) + (lowestOrder === "days" ? 1 : 0);

  const rawMonth = earlier.c.month + nextMonths + nextQuarters * 3;
  const targetMonth = floorMod(rawMonth - 1, 12) + 1;
  const targetYear = earlier.c.year + nextYears + (rawMonth - targetMonth) / 12;
  const targetDay = Math.min(earlier.c.day, daysInMonth(targetYear, targetMonth));

  const targetDayNum = daysFromCivil(targetYear, targetMonth, targetDay) + nextDays + nextWeeks * 7;
  const earlierTodMs =
    ((earlier.c.hour * 60 + earlier.c.minute) * 60 + earlier.c.second) * 1000 +
    earlier.c.millisecond;
  const targetLocalMs = targetDayNum * DAY_MS + earlierTodMs;

  let highWaterEffectiveO = earlier.o;
  const zone = earlier.zone;
  if (!zone.isUniversal) {
    if (zone.type === "iana" || zone.type === "system") {
      // Post-2100 IANA/system rules are strictly 400-year periodic; project back 400y
      // to evaluate fixOffset semantics at the exact target calendar time.
      const shiftedLocalMs = targetLocalMs - GREGORIAN_400Y_MS;
      const guessO = zone.offset(shiftedLocalMs - Math.round(earlier.o * 60000));
      if (!Number.isNaN(guessO)) {
        if (guessO === earlier.o) {
          highWaterEffectiveO = earlier.o;
        } else {
          const confirmedO = zone.offset(shiftedLocalMs - Math.round(guessO * 60000));
          if (!Number.isNaN(confirmedO)) {
            highWaterEffectiveO = confirmedO === guessO ? confirmedO : Math.min(guessO, confirmedO);
          } else {
            highWaterEffectiveO = guessO;
          }
        }
      }
    } else if (zone.equals(later.zone)) {
      highWaterEffectiveO = later.o;
    }
  }

  if (Number.isNaN(highWaterEffectiveO)) {
    return NaN;
  }
  const highWaterTs = targetLocalMs - Math.round(highWaterEffectiveO * 60000);
  return highWaterTs - cursor.ts;
}

const defaultHelpers = {
  plus: (dt, dur) => dt.plus(dur),
  setZone: (dt, zone, opts) => dt.setZone(zone, opts),
};

function dayDiff(earlier, later, setZone) {
  const utcDayStart = (dt) => {
    const utc = setZone(dt, "utc", { keepLocalTime: true });
    return utc.isValid ? utc.startOf("day").valueOf() : NaN;
  };
  const ms = utcDayStart(later) - utcDayStart(earlier);
  return Number.isNaN(ms) ? NaN : Math.floor(Duration.fromMillis(ms).as("days"));
}

function highOrderDiffs(cursor, later, units, { plus, setZone }) {
  const differs = [
    ["years", (a, b) => b.year - a.year],
    ["quarters", (a, b) => b.quarter - a.quarter + (b.year - a.year) * 4],
    ["months", (a, b) => b.month - a.month + (b.year - a.year) * 12],
    [
      "weeks",
      (a, b) => {
        const days = dayDiff(a, b, setZone);
        return (days - (days % 7)) / 7;
      },
    ],
    ["days", (a, b) => dayDiff(a, b, setZone)],
  ];

  const results = {};
  const earlier = cursor;
  let laterInZone = null;
  let lowestOrder, highWater;

  /* This loop tries to diff using larger units first.
     If we overshoot, we backtrack and try the next smaller unit.
     "cursor" starts out at the earlier timestamp and moves closer and closer to "later"
     as we use smaller and smaller units.
     highWater keeps track of where we would be if we added one more of the smallest unit,
     this is used later to potentially convert any difference smaller than the smallest higher order unit
     into a fraction of that smallest higher order unit
  */
  for (const [unit, differ] of differs) {
    if (units.indexOf(unit) >= 0) {
      lowestOrder = unit;

      if (!laterInZone) {
        const projected =
          earlier.zone.equals(later.zone) && earlier.zone.type !== "system"
            ? later
            : setZone(later, earlier.zone);
        laterInZone = projected.isValid ? projected : later;
      }

      const est = differ(cursor, laterInZone);
      results[unit] = Number.isFinite(est) && est > 0 ? est : 0;
      let probe = plus(earlier, results);

      if (!probe.isValid || probe > later) {
        // we overshot the end point (or exceeded MAX_DATE), backtrack until cursor <= later
        while (results[unit] > 0 && (!probe.isValid || probe > later)) {
          highWater = probe;
          results[unit]--;
          probe = plus(earlier, results);
        }
        cursor = probe;
      } else {
        cursor = probe;
        if (+probe < +later || probe.wasHole) {
          let nextProbe = plus(earlier, { ...results, [unit]: results[unit] + 1 });
          let steps = 0;
          while (steps < 8 && nextProbe.isValid && nextProbe <= later) {
            results[unit]++;
            cursor = nextProbe;
            nextProbe = plus(earlier, { ...results, [unit]: results[unit] + 1 });
            steps++;
          }
          highWater = nextProbe;
        } else {
          highWater = probe;
        }
      }
    }
  }

  return [cursor, results, highWater, lowestOrder];
}

export default function (earlier, later, units, opts, helpers = defaultHelpers) {
  if (
    earlier.zone.type === "system" &&
    units.some(
      (u) => u === "years" || u === "quarters" || u === "months" || u === "weeks" || u === "days"
    )
  ) {
    const refreshedEarlier = helpers.setZone(earlier, earlier.zone);
    if (!refreshedEarlier.isValid) {
      const reason = refreshedEarlier.invalid || "created by diffing an invalid DateTime";
      return helpers.invalidDuration ? helpers.invalidDuration(reason) : Duration.invalid(reason);
    }
    earlier = refreshedEarlier;
  }

  let [cursor, results, highWater, lowestOrder] = highOrderDiffs(earlier, later, units, helpers);

  const remainingMillis = later - cursor;

  const lowerOrderUnits = units.filter(
    (u) => ["hours", "minutes", "seconds", "milliseconds"].indexOf(u) >= 0
  );

  if (lowerOrderUnits.length === 0 && lowestOrder) {
    if (remainingMillis !== 0) {
      if (!highWater || !highWater.isValid || highWater <= later) {
        highWater = helpers.plus(earlier, {
          ...results,
          [lowestOrder]: (results[lowestOrder] || 0) + 1,
        });
      }

      if (highWater.isValid) {
        const span = highWater - cursor;
        if (span > 0) {
          results[lowestOrder] = (results[lowestOrder] || 0) + remainingMillis / span;
        }
      } else {
        const span = estimateHighWaterSpan(earlier, cursor, later, results, lowestOrder);
        if (span > 0) {
          const frac = remainingMillis / span;
          results[lowestOrder] =
            (results[lowestOrder] || 0) + (frac < 1 ? frac : 1 - Number.EPSILON);
        }
      }
    }
  }

  const duration = Duration.fromObject(results, opts);

  if (lowerOrderUnits.length > 0) {
    return Duration.fromMillis(remainingMillis, opts)
      .shiftTo(...lowerOrderUnits)
      .plus(duration);
  } else {
    return duration;
  }
}
