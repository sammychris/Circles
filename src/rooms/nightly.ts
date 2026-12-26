import { clockWords } from '../lib/when';
import type { Light } from './api';
import type { NightlyHour, ScheduledRoom } from './schedule';

// The nightly hour (docs/design/pages/nightly-hour.md): one set time every night when everyone comes in.
// It lasts an hour. The doors open 5 minutes before, like every set room, and while people are still
// there others can come in for another hour (the room server's own limit is 2 hours after the start).

const EARLY = 5 * 60_000;
const HOUR = 60 * 60_000;

// Marks the nightly hour's meetings in a list of scheduled rooms, with its time at home for a phone in
// another country.
export function markNightly(rooms: ScheduledRoom[], hour: NightlyHour | null): ScheduledRoom[] {
  if (!hour) return rooms;
  const [h, m] = hour.time.split(':').map(Number);
  const home = clockWords(new Date(2026, 0, 1, h, m));
  const place = (hour.timeZone.split('/').pop() ?? '').replace(/_/g, ' ');
  return rooms.map((r) =>
    r.groupId === hour.groupId ? { ...r, nightly: true, atHome: clockWords(r.startsAt) === home ? null : `${home} in ${place}` } : r,
  );
}

// The night to show: the one going on (or still going, with people in it), or the next one. If its time
// was moved tonight there can be two going on: the newer one, so everybody ends up in the same place.
export function nightlyNext(rooms: ScheduledRoom[], here = 0, now = Date.now()): ScheduledRoom | null {
  const nights = rooms
    .filter((r) => r.nightly && r.startsAt.getTime() + (here > 0 ? 2 : 1) * HOUR > now)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return nights.filter((r) => r.startsAt.getTime() <= now).pop() ?? nights[0] ?? null;
}

// The hour is on: from 5 minutes before the start until an hour after it. Someone alone in one of its
// rooms can go on waiting, because people are still coming.
export function nightlyOn(startsAt: Date, now = Date.now()): boolean {
  return now >= startsAt.getTime() - EARLY && now < startsAt.getTime() + HOUR;
}

// The one line under its name. `light`: who you'd find in it now, only known on Home. Its rooms all full:
// going in opens the next one, so it says so instead of promising company.
export function nightlyLine(room: ScheduledRoom, open: boolean, light?: Light | null): string {
  if (open && light) {
    if (light.here === 0) return 'Open now. Be the first in';
    return light.seat ? `${light.here} ${light.here === 1 ? 'person' : 'people'} here now` : `${light.here} here now. The next room opens for you`;
  }
  if (open) return 'Open now';
  return room.atHome ? `When everyone comes in, ${room.atHome}` : 'When everyone comes in';
}
