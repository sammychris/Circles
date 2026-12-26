import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ListedRoom, RoomInfo } from '../rooms/api';
import { MOOD_STYLE } from '../rooms/moods';
import { levelLabel, subjectById } from '../rooms/learn';
import { topicLabel } from '../rooms/start';

// Your last few rooms, kept on this phone only, for Home's "Go back in" and "For you"
// (docs/design/pages/tabs.md › Home). Support rooms are never kept and never suggested (CLAUDE.md,
// Never list). Nothing here leaves the phone. Kept per account, and wiped when you log out or delete
// your account, so nobody else on the same phone ever sees it.

const KEY = (userId: string) => `circles.rooms.${userId}`;
// An early test version kept one list for the whole phone.
const OLD_KEY = 'circles.rooms';
const KEEP = 5;
// "Go back in": a room you left in the last hour that's still open.
export const GO_BACK_MS = 60 * 60 * 1000;

export type Visit = Pick<RoomInfo, 'id' | 'door' | 'mood' | 'topic' | 'language' | 'level' | 'title'> & { leftAt: number };

export async function loadVisits(userId: string): Promise<Visit[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY(userId));
    const list = raw ? (JSON.parse(raw) as Visit[]) : [];
    return Array.isArray(list) ? list.filter((v) => v && typeof v.id === 'string' && v.door !== 'support') : [];
  } catch {
    return [];
  }
}

// While you're in a room (so a closed app or a flat battery doesn't lose it) and after leaving it.
// Support rooms are never written down.
export async function rememberVisit(userId: string, room: RoomInfo, leftAt = Date.now()): Promise<void> {
  if (room.door === 'support') return;
  const visit: Visit = {
    id: room.id,
    door: room.door,
    mood: room.mood,
    topic: room.topic ?? null,
    language: room.language ?? null,
    level: room.level ?? null,
    title: room.title,
    leftAt,
  };
  const list = [visit, ...(await loadVisits(userId)).filter((v) => v.id !== room.id)].slice(0, KEEP);
  try {
    await AsyncStorage.setItem(KEY(userId), JSON.stringify(list));
  } catch {
    // Only a suggestion is lost.
  }
}

// Logging out or deleting the account: the list goes.
export async function forgetVisits(userId: string): Promise<void> {
  try {
    await AsyncStorage.multiRemove([KEY(userId), OLD_KEY]);
  } catch {
    // Nothing else to do.
  }
}

// Web: the room this tab is in, so a refresh lands you back in it. Only in this tab, gone when it
// closes. Like the list above, never a support room.
const HERE = 'circles.here';
export type Here = { userId: string; roomId: string; door: Exclude<RoomInfo['door'], 'support'> };

export function rememberHere(userId: string, room: RoomInfo): void {
  if (Platform.OS !== 'web' || typeof sessionStorage === 'undefined' || room.door === 'support') return;
  sessionStorage.setItem(HERE, JSON.stringify({ userId, roomId: room.id, door: room.door } satisfies Here));
}

export function forgetHere(): void {
  if (Platform.OS === 'web' && typeof sessionStorage !== 'undefined') sessionStorage.removeItem(HERE);
}

// The room to land back in, if this page was just refreshed (or come back to with Back or Forward)
// while in one. A copied tab doesn't count: it would pull the room away from the first one.
export function hereAfterRefresh(userId: string): Here | null {
  if (Platform.OS !== 'web' || typeof sessionStorage === 'undefined' || typeof performance === 'undefined') return null;
  try {
    const nav = performance.getEntriesByType?.('navigation')[0] as { type?: string } | undefined;
    const here = JSON.parse(sessionStorage.getItem(HERE) ?? 'null') as Here | null;
    return here && here.userId === userId && (nav?.type === 'reload' || nav?.type === 'back_forward') ? here : null;
  } catch {
    return null;
  }
}

// The room to go back into: the most recent room you left within the hour that's still open.
export function goBackRoom(visits: Visit[], open: ListedRoom[], now = Date.now()): ListedRoom | null {
  for (const v of visits) {
    if (now - v.leftAt > GO_BACK_MS) continue;
    const room = open.find((r) => r.id === v.id && r.here > 0 && r.here < r.capacity);
    if (room) return room;
  }
  return null;
}

function when(at: number, now: number): string {
  const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? 'your room today' : days === 1 ? 'your room yesterday' : 'a room you joined before';
}

// "For you": up to 2 open rooms like ones you joined before (same door and mood, topic, or language
// and level), each with the reason. Never the room in "Go back in", never a full room.
export function forYou(visits: Visit[], open: ListedRoom[], skip: string | null, now = Date.now()): { room: ListedRoom; reason: string }[] {
  const picks: { room: ListedRoom; reason: string }[] = [];
  for (const v of visits) {
    for (const r of open) {
      if (picks.length >= 2) return picks;
      if (r.id === skip || r.id === v.id || r.here >= r.capacity || picks.some((p) => p.room.id === r.id)) continue;
      if (r.door !== v.door) continue;
      if (v.door === 'learn') {
        if (!v.language || r.language !== v.language || r.level !== v.level) continue;
        const subject = subjectById(v.language)?.name ?? 'Practice';
        const level = levelLabel(v.level);
        picks.push({ room: r, reason: `${subject}${level ? `, ${level}` : ''}, like you` });
      } else if (v.topic && r.topic === v.topic) {
        picks.push({ room: r, reason: `${topicLabel(v.topic)}, like ${when(v.leftAt, now)}` });
      } else if (v.mood && r.mood === v.mood) {
        picks.push({ room: r, reason: `${MOOD_STYLE[v.mood].label}, like ${when(v.leftAt, now)}` });
      } else if (v.door === 'play' && !v.topic && !v.mood) {
        picks.push({ room: r, reason: `A game room, like ${when(v.leftAt, now)}` });
      }
    }
  }
  return picks;
}
