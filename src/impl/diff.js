import Duration from "../duration.js";

function dayDiff(earlier, later) {
  const utcDayStart = (dt) => dt.toUTC(0, { keepLocalTime: true }).startOf("day").valueOf(),
    ms = utcDayStart(later) - utcDayStart(earlier);
  return Math.floor(Duration.fromMillis(ms).as("days"));
}

function highOrderDiffs(cursor, later, units) {
  const differs = [
    ["years", (a, b) => b.year - a.year],
    ["quarters", (a, b) => b.quarter - a.quarter + (b.year - a.year) * 4],
    ["months", (a, b) => b.month - a.month + (b.year - a.year) * 12],
    [
      "weeks",
      (a, b) => {
        const days = dayDiff(a, b);
        return (days - (days % 7)) / 7;
      },
    ],
    ["days", dayDiff],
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
        const projected = earlier.zone.equals(later.zone) ? later : later.setZone(earlier.zone);
        laterInZone = projected.isValid ? projected : later;
      }

      const est = differ(cursor, laterInZone);
      results[unit] = Number.isFinite(est) && est > 0 ? est : 0;
      let probe = earlier.plus(results);

      if (!probe.isValid || probe > later) {
        // we overshot the end point (or exceeded MAX_DATE), backtrack until cursor <= later
        while (results[unit] > 0 && (!probe.isValid || probe > later)) {
          highWater = probe;
          results[unit]--;
          probe = earlier.plus(results);
        }
        cursor = probe;
      } else {
        cursor = probe;
        if (+probe < +later) {
          let nextProbe = earlier.plus({ ...results, [unit]: results[unit] + 1 });
          let steps = 0;
          while (steps < 8 && nextProbe.isValid && nextProbe <= later) {
            results[unit]++;
            cursor = nextProbe;
            nextProbe = earlier.plus({ ...results, [unit]: results[unit] + 1 });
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

export default function (earlier, later, units, opts) {
  let [cursor, results, highWater, lowestOrder] = highOrderDiffs(earlier, later, units);

  const remainingMillis = later - cursor;

  const lowerOrderUnits = units.filter(
    (u) => ["hours", "minutes", "seconds", "milliseconds"].indexOf(u) >= 0
  );

  if (lowerOrderUnits.length === 0 && lowestOrder) {
    if (remainingMillis !== 0) {
      if (!highWater || !highWater.isValid || highWater <= later) {
        highWater = earlier.plus({
          ...results,
          [lowestOrder]: (results[lowestOrder] || 0) + 1,
        });
      }

      if (highWater.isValid) {
        const span = highWater - cursor;
        if (span > 0) {
          results[lowestOrder] = (results[lowestOrder] || 0) + remainingMillis / span;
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
