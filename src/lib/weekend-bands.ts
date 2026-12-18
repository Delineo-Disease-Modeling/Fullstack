// "Weekend bands": which stretches of an outcome chart's hour axis fall on a
// Saturday or a Sunday. The chart's x values are hours since the run's start
// date (the map's clock is the start date plus those hours, printed in UTC),
// and the simulator's movement schedule runs on the same calendar: Algorithms
// gen_patterns steps `start_time + i hours` and sends workers and students out
// on weekdays only. Checked on public run 178 (starts Thursday 00:00Z): school
// attendance is large on Thursday and Friday, 3 people at most on Saturday and
// none on Sunday, and large again on Monday from x = 104 (the first school
// hour of Monday).
//
// The x value is the hour that ENDS at that number, so the stretch of line
// right after x = a is the hour that starts at a. A band `from` to `to` covers
// the hours that start from `from` up to `to`. A run does not have to start at
// midnight (public runs 150 and 160 start at 04:00Z), so a day begins at
// 24 * k - s on the axis, where s is how many hours past UTC midnight the start
// date is. Pure functions only, so they can be tested without a browser. No
// React and no store.

export type WeekendBand = { from: number; to: number };

const HOURS_PER_DAY = 24;
const MS_PER_HOUR = 3600000;
const MS_PER_DAY = 86400000;
const SUNDAY = 0;
const SATURDAY = 6;

// No real chart spans this many days (a run is a few hundred hours). A time
// that far out is bad data, and walking its days would only freeze the page.
const MAX_DAYS = 3660;

// The bands for a chart that plots `times`, given the run's start date as the
// string the API sends (an ISO date; read like the map's clock reads it).
// Anything that is not a readable start date, or fewer than two distinct
// plotted hours, gives no bands. Bands are sorted, never overlap or touch, and
// stay inside the plotted hours, so they can be drawn as they are.
export function weekendBands(
  startDate: unknown,
  times: readonly number[]
): WeekendBand[] {
  if (typeof startDate !== 'string' || startDate.trim() === '') {
    return [];
  }
  const startMs = new Date(startDate).getTime();
  if (!Number.isFinite(startMs)) {
    return [];
  }

  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const time of times) {
    // Number.isFinite is false for anything that is not a finite number.
    if (Number.isFinite(time)) {
      first = Math.min(first, time);
      last = Math.max(last, time);
    }
  }
  if (!(first < last)) {
    return [];
  }

  // Hours the start date is past UTC midnight, and that day's weekday.
  const pastMidnight =
    (((startMs % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY) / MS_PER_HOUR;
  const startWeekday = new Date(startMs).getUTCDay();

  const firstDay = Math.floor((first + pastMidnight) / HOURS_PER_DAY);
  const lastDay = Math.floor((last + pastMidnight) / HOURS_PER_DAY);
  // Past the safe integers `day += 1` stops advancing and the loop never ends.
  if (
    !Number.isSafeInteger(firstDay) ||
    !Number.isSafeInteger(lastDay) ||
    lastDay - firstDay > MAX_DAYS
  ) {
    return [];
  }

  const bands: WeekendBand[] = [];
  for (let day = firstDay; day <= lastDay; day += 1) {
    const weekday = (((startWeekday + day) % 7) + 7) % 7;
    if (weekday !== SATURDAY && weekday !== SUNDAY) {
      continue;
    }
    const from = Math.max(first, day * HOURS_PER_DAY - pastMidnight);
    const to = Math.min(last, (day + 1) * HOURS_PER_DAY - pastMidnight);
    if (!(to > from)) {
      continue;
    }
    // Saturday and Sunday are one band.
    const previous = bands[bands.length - 1];
    if (previous && previous.to >= from) {
      previous.to = to;
    } else {
      bands.push({ from, to });
    }
  }
  return bands;
}
