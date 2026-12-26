import { call } from '../rooms/api';
import { cleanChat } from '../rooms/chat';
import { submitReport, type ReportReason } from './safety';
import { supabase } from './supabase';
import { pastDay, sameDay } from './when';

// Private messages between two people (docs/design/pages/private-messages.md). Friends (people who saved
// each other) can write any time; anyone else only while both are in the same room. The database and the
// room server hold those rules; this only asks. Nothing is kept on the phone.

export const PRIVATE_MAX = 500;
export const PRIVATE_MAX_LINES = 12;
// Kept this long, then deleted (private_message_days in the database says the same).
export const PRIVATE_DAYS = 30;

export type PrivatePerson = { id: string; nickname: string };

// One line in a list of chats.
export type PrivateChat = {
  person: PrivatePerson;
  // You saved each other. Without it, the chat is only for while you're in a room together.
  friend: boolean;
  // Null: the last message was taken back.
  lastText: string | null;
  lastMine: boolean;
  lastAt: Date;
  unread: number;
};

// text null: taken back.
export type PrivateMessage = { id: string; no: number; mine: boolean; text: string | null; at: Date; key?: string };

export const cleanPrivate = (text: string) => cleanChat(text, PRIVATE_MAX, PRIVATE_MAX_LINES);

// The live database doesn't have private messages yet (this app is newer than it): they stay hidden.
const missing = (error: { code?: string; message?: string }) => error.code === 'PGRST202' || error.code === '42883';

// Null when private messages aren't there at all.
export async function myPrivateChats(): Promise<PrivateChat[] | null> {
  const { data, error } = await supabase.rpc('my_private_chats');
  if (error) {
    if (missing(error)) return null;
    throw error;
  }
  type Row = { person_id: string; nickname: string | null; friend: boolean; last_text: string | null; last_mine: boolean; last_at: string; unread: number };
  return ((data as Row[] | null) ?? []).map((r) => ({
    person: { id: r.person_id, nickname: r.nickname ?? 'Someone' },
    friend: r.friend,
    lastText: r.last_text === null ? null : cleanPrivate(r.last_text),
    lastMine: r.last_mine,
    lastAt: new Date(r.last_at),
    unread: r.unread,
  }));
}

type Raw = { id: string; no: number; mine: boolean; text: string | null; at: string; key: string | null };
const toMessage = (m: Raw): PrivateMessage => ({ id: m.id, no: m.no, mine: m.mine, text: m.text === null ? null : cleanPrivate(m.text), at: new Date(m.at), ...(m.key ? { key: m.key } : {}) });

export type ChatPage = { friend: boolean; rev: number; more: boolean; messages: PrivateMessage[] };

// after: only what changed since then. before: earlier ones. open: it's on the screen, so it counts as read.
export async function loadPrivateChat(personId: string, opts: { after?: number; before?: number; open?: boolean } = {}): Promise<ChatPage> {
  const { data, error } = await supabase.rpc('private_chat', {
    p_person: personId,
    p_after: opts.after ?? null,
    p_before: opts.before ?? null,
    p_open: opts.open ?? false,
  });
  if (error) throw error;
  const d = data as { friend: boolean; rev: number; more: boolean; messages: Raw[] };
  return { friend: d.friend, rev: Number(d.rev), more: d.more, messages: d.messages.map(toMessage) };
}

// Why a message didn't go. 'closed' is the answer for everything about the other person, so nobody can tell
// a block from an un-save or a switch that's off.
export type SendProblem = 'closed' | 'left' | 'too_fast' | 'too_many' | 'wait_for_answer' | 'paused' | 'adults_only' | 'empty' | 'offline';
const PROBLEMS: SendProblem[] = ['closed', 'left', 'too_fast', 'too_many', 'wait_for_answer', 'paused', 'adults_only', 'empty'];
const problemIn = (text: string | undefined): SendProblem => PROBLEMS.find((p) => text?.includes(p)) ?? 'offline';

export const PROBLEM_WORDS: Record<SendProblem, (name: string) => string> = {
  closed: (name) => `You can't write to ${name} right now.`,
  left: (name) => `${name} isn't in the room any more.`,
  too_fast: () => 'Slow down a little. Try again in a few seconds.',
  too_many: () => "That's a lot of messages. Try again in an hour.",
  wait_for_answer: (name) => `Wait for ${name} to answer first.`,
  paused: () => 'Your account is paused.',
  adults_only: () => 'Messages are for people 18 and over.',
  empty: () => 'There was nothing to send.',
  offline: () => "That didn't send. Check your connection.",
};

// roomId: the room you're both in, for someone who isn't a friend. The room server checks you're both there.
export async function sendPrivate(to: string, text: string, key: string, roomId: string | null): Promise<PrivateMessage | SendProblem> {
  type Sent = { id: string; no: number; at: string };
  const clean = cleanPrivate(text);
  if (!clean) return 'empty';
  const done = (d: Sent): PrivateMessage => ({ id: d.id, no: d.no, mine: true, text: clean, at: new Date(d.at), key });
  if (roomId) {
    try {
      const d = await call<Partial<Sent> & { code?: string }>({ action: 'room_message', roomId, to, text: clean, key });
      return d.code ? problemIn(d.code) : done(d as Sent);
    } catch (e) {
      return (e as Error).message.includes('paused') ? 'paused' : 'offline';
    }
  }
  const { data, error } = await supabase.rpc('send_private_message', { p_to: to, p_text: clean, p_key: key });
  if (error) return problemIn(error.message);
  // Their phone rings if it should; the message has gone either way.
  void call({ action: 'message_alert', to }).catch(() => {});
  return done(data as Sent);
}

export async function takeBackPrivate(id: string): Promise<void> {
  const { error } = await supabase.rpc('take_back_private_message', { p_id: id });
  if (error) throw error;
}

// A message key: random, so trying again never sends twice.
export function messageKey(): string {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, i) => (bytes[i] = Math.floor(Math.random() * 256)));
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// --- reporting ---

// Sends the report with the messages themselves, copied by the database, not by this phone.
// messageId: the one that was tapped; null for the latest ones.
export async function reportPrivate(person: PrivatePerson, messageId: string | null, reason: ReportReason, details: string): Promise<'sent' | 'merged'> {
  const { data, error } = await supabase.rpc('report_private_messages', { p_person: person.id, p_message: messageId, p_reason: reason, p_details: details });
  // Nothing left between you to send along (deleted after 30 days): a report without messages.
  if (error?.message.includes('not_found')) return submitReport(person, null, reason, details);
  if (error) throw error;
  return data === 'merged' ? 'merged' : 'sent';
}

// After a danger alert, which saves its own report: the messages go with that one.
export async function attachPrivate(personId: string, messageId: string | null): Promise<void> {
  const { error } = await supabase.rpc('attach_private_messages', { p_person: personId, p_message: messageId });
  if (error) throw error;
}

// People who wrote to you and whose chat is closed now, so they can still be reported.
export async function closedPrivateChats(): Promise<PrivatePerson[]> {
  const { data, error } = await supabase.rpc('closed_private_chats');
  if (error) return [];
  return ((data as { person_id: string; nickname: string | null }[] | null) ?? []).map((r) => ({ id: r.person_id, nickname: r.nickname ?? 'Someone' }));
}

// --- the page ---

// What's new on top of what's shown: by id, in the chat's own order.
export function mergeMessages(have: PrivateMessage[], news: PrivateMessage[]): PrivateMessage[] {
  if (news.length === 0) return have;
  const byId = new Map(have.map((m) => [m.id, m]));
  news.forEach((m) => byId.set(m.id, m));
  return [...byId.values()].sort((a, b) => a.no - b.no);
}

// Which messages start a new day, and which end a run (the time is said once, under the last one).
const RUN_MS = 5 * 60_000;
export function runs(list: PrivateMessage[]): { m: PrivateMessage; newDay: boolean; endsRun: boolean }[] {
  return list.map((m, i) => {
    const before = list[i - 1];
    const after = list[i + 1];
    return {
      m,
      newDay: !before || !sameDay(before.at, m.at),
      endsRun: !after || after.mine !== m.mine || !sameDay(after.at, m.at) || after.at.getTime() - m.at.getTime() > RUN_MS,
    };
  });
}

// "Today", "Yesterday", "Friday", "Fri 16 Oct".
export function dayWords(at: Date, now = new Date()): string {
  if (sameDay(at, now)) return 'Today';
  if (sameDay(at, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Yesterday';
  return pastDay(at, now);
}

// The second line of a friend's row.
export function lastWords(c: Pick<PrivateChat, 'lastText' | 'lastMine' | 'person'>): string {
  if (c.lastText === null) return c.lastMine ? 'You took a message back' : `${c.person.nickname} took a message back`;
  const line = c.lastText.replace(/\s+/g, ' ');
  return c.lastMine ? `You: ${line}` : line;
}
