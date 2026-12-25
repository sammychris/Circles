import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import type { ScheduledRoom } from '../rooms/schedule';
import { registerPush } from './push';

// Reminders on this phone (Remind me, and a weekly group's meetings): the phone itself shows "Ludo
// night starts in 15 minutes", so nothing has to be sent from a server. Tapping it opens the room.
// Scheduled rooms are never support rooms, so a lock-screen reminder never reveals one.
// Kept per account; logging out clears them all.

const BEFORE_MS = 15 * 60_000;
const CHANNEL = 'reminders';
const KEY = (userId: string) => `circles.phoneReminders.${userId}`;
// Booked times with a host, kept apart from the room reminders above.
const BOOKED = (userId: string) => `circles.bookedReminders.${userId}`;
const supported = Platform.OS !== 'web';

// In a room right now? Then invitation alerts wait quietly in the list instead of sounding over the
// room (above all a calm support room). Set by the room screen.
let inRoom = false;
export function setInRoom(on: boolean) {
  inRoom = on;
}

// While the app is open, a reminder still shows as a banner.
if (supported) {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const quiet = inRoom && n.request.content.data?.kind === 'invitation';
      return { shouldShowBanner: !quiet, shouldShowList: true, shouldPlaySound: !quiet, shouldSetBadge: false };
    },
  });
}

// The phone's permission to show reminders. Asked once, the first time someone sets one.
export async function allowReminders(): Promise<boolean> {
  if (!supported) return false;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Reminders', importance: Notifications.AndroidImportance.DEFAULT });
    }
    const now = await Notifications.getPermissionsAsync();
    const granted = now.granted || (now.canAskAgain && (await Notifications.requestPermissionsAsync()).granted);
    // Allowed: invitation alerts can reach this phone too.
    if (granted) void registerPush();
    return granted;
  } catch {
    return false;
  }
}

async function loadIds(userId: string): Promise<Record<string, string>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY(userId))) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

async function saveIds(userId: string, ids: Record<string, string>) {
  try {
    await AsyncStorage.setItem(KEY(userId), JSON.stringify(ids));
  } catch {
    // Set up again next time.
  }
}

// The end of "Ludo night is set for 8 pm. …": a promise only when the phone will really remind them.
export function reminderNote(allowed: boolean): string {
  if (allowed) return "We'll remind you.";
  return supported ? 'Turn on notifications for Circles to get a reminder.' : '';
}

// Makes this phone's reminders match the rooms it should remind about: the ones you set "Remind me"
// for, and your weekly groups' meetings. Called whenever the lists are loaded. One at a time, so two
// pages loading together never set the same reminder twice (or lose one that then can't be cancelled).
let queue: Promise<void> = Promise.resolve();
export function syncReminders(userId: string, rooms: ScheduledRoom[]): Promise<void> {
  if (!supported) return Promise.resolve();
  queue = queue.then(() => syncNow(userId, rooms));
  return queue;
}

async function syncNow(userId: string, rooms: ScheduledRoom[]): Promise<void> {
  try {
    const granted = (await Notifications.getPermissionsAsync()).granted;
    if (!granted) return;
    const ids = await loadIds(userId);
    const now = Date.now();
    // Me › Notifications › Room reminders off: none on this phone.
    const on = await remindersOn(userId);
    const wanted = on ? rooms.filter((r) => (r.reminded || r.regular) && r.startsAt.getTime() - BEFORE_MS > now) : [];
    const keep = new Set(wanted.map((r) => r.id));
    for (const [roomId, notificationId] of Object.entries(ids)) {
      if (!keep.has(roomId)) {
        await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
        delete ids[roomId];
      }
    }
    for (const r of wanted) {
      if (ids[r.id]) continue;
      ids[r.id] = await Notifications.scheduleNotificationAsync({
        content: {
          title: `${r.title} starts in 15 minutes`,
          body: 'Tap to go in when it opens.',
          data: { scheduledId: r.id, startsAt: r.startsAt.toISOString() },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(r.startsAt.getTime() - BEFORE_MS),
          channelId: CHANNEL,
        },
      });
    }
    await saveIds(userId, ids);
  } catch {
    // A reminder that can't be set is only a missed nudge; the room is still listed.
  }
}

// Your booked times with a host: one reminder 15 minutes before, with words that say nothing about what
// it's for (anyone can see a lock screen).
export function syncBookedReminders(userId: string, times: { id: string; startsAt: Date }[]): Promise<void> {
  if (!supported) return Promise.resolve();
  queue = queue.then(async () => {
    try {
      if (!(await Notifications.getPermissionsAsync()).granted) return;
      const ids = JSON.parse((await AsyncStorage.getItem(BOOKED(userId))) ?? '{}') as Record<string, string>;
      const wanted = times.filter((t) => t.startsAt.getTime() - BEFORE_MS > Date.now());
      for (const [id, notificationId] of Object.entries(ids)) {
        if (wanted.some((t) => t.id === id)) continue;
        await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
        delete ids[id];
      }
      for (const t of wanted) {
        if (ids[t.id]) continue;
        ids[t.id] = await Notifications.scheduleNotificationAsync({
          content: { title: 'Your booked time is in 15 minutes', body: 'Tap to open Circles.', data: { kind: 'booked' } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(t.startsAt.getTime() - BEFORE_MS), channelId: CHANNEL },
        });
      }
      await AsyncStorage.setItem(BOOKED(userId), JSON.stringify(ids));
    } catch {
      // The time is still listed in the app.
    }
  });
  return queue;
}

// Room reminders on or off, kept on this phone (reminders are set by the phone itself).
// Per account, so the next person to log in on this phone starts with reminders on.
const REMINDERS_OFF = (userId: string) => `circles.remindersOff.${userId}`;
export async function remindersOn(userId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(REMINDERS_OFF(userId))) !== '1';
  } catch {
    return true;
  }
}
export async function setRemindersOn(userId: string, on: boolean): Promise<void> {
  try {
    if (on) await AsyncStorage.removeItem(REMINDERS_OFF(userId));
    else await AsyncStorage.setItem(REMINDERS_OFF(userId), '1');
  } catch {
    // Stays as it was.
  }
}

// Logging out: no more reminders for that account on this phone.
export function clearReminders(userId: string | null): Promise<void> {
  if (!supported) return Promise.resolve();
  // After any sync already running, so nothing is set again behind it.
  queue = queue.then(() => clearNow(userId));
  return queue;
}

async function clearNow(userId: string | null): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    if (userId) await AsyncStorage.multiRemove([KEY(userId), BOOKED(userId)]);
  } catch {
    // Nothing else to do.
  }
}

// Tapping a reminder (also when it opened the app): the scheduled room it's about, and when it starts.
// Tapping an invitation alert: Groups, where the invitation is. A danger alert (the Circles team): the alerts.
export function onReminderTap(
  open: (scheduledId: string, startsAt: Date | null) => void,
  onInvitation?: () => void,
  // Every other alert, by its kind ('booked', 'support_open', 'people_here', 'one_on_one_request'…).
  onOther?: (kind: string, data: Record<string, unknown>) => void,
  onDanger?: () => void,
): () => void {
  if (!supported) return () => {};
  const take = (response: Notifications.NotificationResponse | null) => {
    const data = response?.notification.request.content.data;
    const at = typeof data?.startsAt === 'string' ? new Date(data.startsAt) : null;
    if (data?.kind === 'invitation') {
      Notifications.clearLastNotificationResponse();
      // A friend's message travels as an invitation, which older versions know what to do with.
      if (data.about === 'message') return onOther?.('message', data);
      // So does a note from the Circles team.
      if (data.about === 'team') return onOther?.('team_note', data);
      onInvitation?.();
      return;
    }
    if (data?.kind === 'danger') {
      Notifications.clearLastNotificationResponse();
      onDanger?.();
      return;
    }
    if (typeof data?.scheduledId !== 'string') {
      if (typeof data?.kind !== 'string') return;
      Notifications.clearLastNotificationResponse();
      onOther?.(data.kind, data);
      return;
    }
    // Handled once: logging in again (or as someone else) never reopens it.
    Notifications.clearLastNotificationResponse();
    open(data.scheduledId, at && !isNaN(at.getTime()) ? at : null);
  };
  try {
    take(Notifications.getLastNotificationResponse());
  } catch {
    // Nothing was tapped.
  }
  const sub = Notifications.addNotificationResponseReceivedListener(take);
  return () => sub.remove();
}
