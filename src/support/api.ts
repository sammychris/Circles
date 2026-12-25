import { supabase } from '../lib/supabase';
import { clockWords } from '../lib/when';
import { call } from '../rooms/api';

// Support: hosts, applications and one-on-one (CIRCLES_INTENT.md › Support, docs/support-section-spec.md).
// Everything goes through database functions that only ever show people their own requests.

export type HostKind = 'listener' | 'professional';

export type HostCard = {
  userId: string;
  nickname: string;
  kind: HostKind;
  // Professionals only: their real details, shown to everyone.
  fullName: string | null;
  credential: string | null;
  issuingBody: string | null;
  intro: string;
  topics: string[];
  languages: string[];
  // Trusted and offering one-on-one.
  oneOnOne: boolean;
  online: boolean;
  minutes: number;
  priceNaira: number;
  freeFirst: boolean;
  sessions: number;
  rating: number | null;
};

type CardRow = {
  user_id: string;
  nickname: string;
  kind: HostKind;
  full_name: string | null;
  credential: string | null;
  issuing_body: string | null;
  intro: string;
  topics: string[];
  languages: string[];
  one_on_one: boolean;
  online: boolean;
  minutes: number;
  price_naira: number;
  free_first: boolean;
  sessions: number;
  rating: number | string | null;
};

function toCard(r: CardRow): HostCard {
  return {
    userId: r.user_id,
    nickname: r.nickname,
    kind: r.kind,
    fullName: r.full_name,
    credential: r.credential,
    issuingBody: r.issuing_body,
    intro: r.intro,
    topics: r.topics ?? [],
    languages: r.languages ?? [],
    oneOnOne: r.one_on_one,
    online: r.online,
    minutes: r.minutes,
    priceNaira: r.price_naira,
    freeFirst: r.free_first,
    sessions: r.sessions,
    rating: r.rating === null ? null : Number(r.rating),
  };
}

// The name on a card: a professional's real name, a listener's nickname.
export function hostName(card: Pick<HostCard, 'kind' | 'fullName' | 'nickname'>): string {
  return card.kind === 'professional' && card.fullName ? card.fullName : card.nickname;
}

export const BADGE: Record<HostKind, string> = { listener: 'Trained listener', professional: 'Professional' };

// "Free", "₦15,000 · 30 min", or "First session free".
export function priceWords(card: Pick<HostCard, 'priceNaira' | 'minutes' | 'freeFirst'>): string {
  if (card.priceNaira === 0) return `Free · ${card.minutes} min`;
  const price = `₦${card.priceNaira.toLocaleString('en-NG')} · ${card.minutes} min`;
  return card.freeFirst ? `${price} · first session free` : price;
}

export async function listOneOnOneHosts(): Promise<HostCard[]> {
  const { data, error } = await supabase.rpc('list_one_on_one_hosts');
  if (error) throw error;
  return ((data ?? []) as CardRow[]).map(toCard);
}

export async function hostCard(userId: string): Promise<HostCard | null> {
  const { data, error } = await supabase.rpc('host_card', { p_user: userId });
  if (error) throw error;
  const row = ((data ?? []) as CardRow[])[0];
  return row ? toCard(row) : null;
}

export async function notifyWhenHostOn(): Promise<void> {
  const { error } = await supabase.rpc('support_notify_me');
  if (error) throw error;
}

// --- one-on-one ---
export class OneOnOneError extends Error {
  // retryIn: seconds until they can ask again ('too_many').
  constructor(
    public code: 'not_available' | 'already_waiting' | 'too_many' | 'payment_needed' | 'adults_only' | 'not_yet' | 'ended' | 'other',
    public retryIn = 0,
  ) {
    super(code);
  }
}

export function askError(message: string): OneOnOneError {
  if (message === 'adults_only') return new OneOnOneError('adults_only');
  for (const code of ['not_available', 'already_waiting', 'too_many', 'payment_needed', 'not_yet', 'ended'] as const) {
    if (message.includes(code)) return new OneOnOneError(code, Number(message.match(/too_many (\d+)/)?.[1] ?? 0));
  }
  return new OneOnOneError('other');
}

// "at about 9:45 pm", for when they can ask again.
function askAgainAt(seconds: number, now = Date.now()): string {
  return seconds > 0 ? `You can ask again at ${clockWords(new Date(now + seconds * 1000 + 59_000))}.` : 'Try again in a while.';
}

// Why asking or booking didn't work, in plain words.
export function askWords(e: unknown, name: string): string {
  const err = e instanceof OneOnOneError ? e : new OneOnOneError('other');
  switch (err.code) {
    case 'adults_only':
      return 'One-on-one is for people 18 and over.';
    case 'already_waiting':
      return "You're already waiting for an answer.";
    case 'payment_needed':
      return "Paying in the app is coming soon, so paid sessions can't be booked yet.";
    case 'too_many':
      return err.retryIn > 0
        ? `You've had a few sessions in the last hour. ${askAgainAt(err.retryIn)}`
        : 'You have three times booked already. Cancel one to book another.';
    case 'not_available':
      return `${name} isn't available right now.`;
    case 'not_yet':
      return 'It opens 5 minutes before the time.';
    case 'ended':
      return 'That session is over.';
    default:
      return "That didn't work. Check that you're online.";
  }
}

// Through the room server, so the host's phone gets an alert too.
export async function requestOneOnOne(hostId: string): Promise<string> {
  try {
    const data = await call<{ id: string }>({ action: 'one_on_one_request', hostId });
    return data.id;
  } catch (e) {
    throw askError(e instanceof Error ? e.message : '');
  }
}

export type MyRequest = {
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';
  roomId: string | null;
  hostNickname: string;
  minutes: number;
  endsAt: string | null;
};

export async function myRequest(id: string): Promise<MyRequest | null> {
  const { data, error } = await supabase.rpc('my_one_on_one', { p_id: id });
  if (error) throw error;
  const r = ((data ?? []) as { status: MyRequest['status']; room_id: string | null; host_nickname: string; minutes: number; ends_at: string | null }[])[0];
  return r ? { status: r.status, roomId: r.room_id, hostNickname: r.host_nickname, minutes: r.minutes, endsAt: r.ends_at } : null;
}

// The session you can still go back to: your call dropped, or you left by mistake. Only ever yours.
export type OpenSession = { id: string; roomId: string; nickname: string; iHost: boolean; secondsLeft: number; paused: boolean };

export async function myOpenSession(): Promise<OpenSession | null> {
  const { data, error } = await supabase.rpc('my_open_session');
  if (error) throw error;
  const r = ((data ?? []) as { id: string; room_id: string; nickname: string; i_host: boolean; seconds_left: number; paused: boolean }[])[0];
  return r ? { id: r.id, roomId: r.room_id, nickname: r.nickname, iHost: r.i_host, secondsLeft: r.seconds_left, paused: r.paused } : null;
}

// The host gives 10 more minutes. False once an hour has been added.
export async function addSessionTime(roomId: string): Promise<boolean> {
  const { error } = await supabase.rpc('add_session_time', { p_room: roomId });
  if (error && error.message.includes('most_added')) return false;
  if (error) throw error;
  return true;
}

// --- set times with a host ---
export type HostTime = { id: string; startsAt: Date; minutes: number };
export type MyHostTime = HostTime & { kind: 'room' | 'session'; bookedBy: string | null };
export type BookedTime = HostTime & { nickname: string; iHost: boolean };
export type NextRoom = { startsAt: Date; nickname: string; kind: HostKind };
type TimeRow = { id: string; starts_at: string; minutes: number; kind?: 'room' | 'session'; nickname?: string | null; i_host?: boolean };

async function timeRows(fn: string, args: Record<string, unknown> = {}): Promise<TimeRow[]> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return (data ?? []) as TimeRow[];
}
const toTime = (r: TimeRow): HostTime => ({ id: r.id, startsAt: new Date(r.starts_at), minutes: r.minutes });

export async function hostFreeTimes(hostId: string): Promise<HostTime[]> {
  return (await timeRows('host_free_times', { p_host: hostId })).map(toTime);
}
export async function myHostTimes(): Promise<MyHostTime[]> {
  return (await timeRows('my_host_times')).map((r) => ({ ...toTime(r), kind: r.kind ?? 'session', bookedBy: r.nickname ?? null }));
}
export async function myBookedTimes(): Promise<BookedTime[]> {
  return (await timeRows('my_booked_times')).map((r) => ({ ...toTime(r), nickname: r.nickname ?? 'Someone', iHost: !!r.i_host }));
}
export async function nextSupportRooms(): Promise<NextRoom[]> {
  return ((await timeRows('next_support_rooms')) as unknown as { starts_at: string; nickname: string; kind: HostKind }[]).map((r) => ({
    startsAt: new Date(r.starts_at),
    nickname: r.nickname,
    kind: r.kind,
  }));
}
export type AddTimeResult = 'ok' | 'already_set' | 'bad_time' | 'not_offering' | 'too_many';
export async function addHostTime(kind: 'room' | 'session', startsAt: Date): Promise<AddTimeResult> {
  const { error } = await supabase.rpc('add_host_time', { p_kind: kind, p_starts_at: startsAt.toISOString() });
  if (!error) return 'ok';
  const why = (['already_set', 'bad_time', 'not_offering', 'too_many'] as const).find((c) => error.message.includes(c));
  if (why) return why;
  throw error;
}
// Through the room server, so the other person's phone gets an alert.
export async function bookTime(id: string): Promise<void> {
  try {
    await call({ action: 'booking', act: 'book', timeId: id });
  } catch (e) {
    throw askError(e instanceof Error ? e.message : '');
  }
}
export async function cancelTime(id: string): Promise<void> {
  await call({ action: 'booking', act: 'cancel', timeId: id });
}
// Going into a booked session, from 5 minutes before: its private room's id.
export async function openBookedTime(id: string): Promise<string> {
  const { data, error } = await supabase.rpc('open_booked_time', { p_id: id });
  if (error) throw askError(error.message);
  return data as string;
}

// "Tell me when someone's here": one alert when someone goes into an open room behind that door.
export async function tellMeWhenSomeoneIsHere(door: 'talk' | 'play' | 'learn'): Promise<void> {
  const { error } = await supabase.rpc('tell_me_when_someone_is_here', { p_door: door });
  if (error) throw error;
}

export async function cancelRequest(id: string): Promise<void> {
  await supabase.rpc('cancel_one_on_one', { p_id: id });
}

export async function rateSession(id: string, rating: number | null, helpful: boolean | null): Promise<void> {
  const { error } = await supabase.rpc('rate_one_on_one', { p_id: id, p_rating: rating, p_helpful: helpful });
  if (error) throw error;
}

// --- hosts ---
export type HostRequest = { id: string; nickname: string; minutes: number; priceNaira: number; createdAt: string };

export async function hostRequests(): Promise<HostRequest[]> {
  const { data, error } = await supabase.rpc('host_requests');
  if (error) throw error;
  return ((data ?? []) as { id: string; nickname: string; minutes: number; price_naira: number; created_at: string }[]).map((r) => ({
    id: r.id,
    nickname: r.nickname,
    minutes: r.minutes,
    priceNaira: r.price_naira,
    createdAt: r.created_at,
  }));
}

// Yes opens the private room; returns its id. No returns null.
export async function respondToRequest(id: string, accept: boolean): Promise<string | null> {
  const { data, error } = await supabase.rpc('respond_one_on_one', { p_id: id, p_accept: accept });
  if (error) throw error;
  return (data as string | null) ?? null;
}

export type HostStatus = {
  isHost: boolean;
  application: { status: 'pending' | 'approved' | 'needs_changes' | 'rejected'; kind: HostKind; note: string | null } | null;
  profile: {
    kind: HostKind;
    intro: string;
    topics: string[];
    languages: string[];
    offers: boolean;
    minutes: number;
    price: number;
    freeFirst: boolean;
    online: boolean;
  } | null;
  hosted: number;
  trusted: boolean;
};

export async function myHostStatus(): Promise<HostStatus> {
  const { data, error } = await supabase.rpc('my_host_status');
  if (error) throw error;
  return data as HostStatus;
}

export async function setOnline(on: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_host_online', { p_on: on });
  if (error) throw error;
}

export async function updateHostProfile(p: {
  intro: string;
  topics: string[];
  languages: string[];
  offers: boolean;
  minutes: number;
  price: number;
  freeFirst: boolean;
}): Promise<void> {
  const { error } = await supabase.rpc('update_my_host_profile', {
    p_intro: p.intro,
    p_topics: p.topics,
    p_languages: p.languages,
    p_offers: p.offers,
    p_minutes: p.minutes,
    p_price: p.price,
    p_free_first: p.freeFirst,
  });
  if (error) throw error;
}

export type Application = {
  kind: HostKind;
  intro: string;
  topics: string[];
  languages: string[];
  why: string;
  fullName?: string;
  credential?: string;
  issuingBody?: string;
  licenceNumber?: string;
};

// Your last application, so asking for changes never means typing it all again. Only ever your own (RLS).
export type LastApplication = Application & { status: 'pending' | 'approved' | 'needs_changes' | 'rejected'; note: string | null; reviewedAt: Date | null };
export async function myLastApplication(): Promise<LastApplication | null> {
  const { data, error } = await supabase
    .from('host_applications')
    .select('kind, intro, topics, languages, why, full_name, credential, issuing_body, licence_number, status, review_note, reviewed_at')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    kind: data.kind as HostKind,
    intro: data.intro as string,
    topics: data.topics as string[],
    languages: data.languages as string[],
    why: data.why as string,
    fullName: (data.full_name as string | null) ?? undefined,
    credential: (data.credential as string | null) ?? undefined,
    issuingBody: (data.issuing_body as string | null) ?? undefined,
    licenceNumber: (data.licence_number as string | null) ?? undefined,
    status: data.status as LastApplication['status'],
    note: (data.review_note as string | null) ?? null,
    reviewedAt: data.reviewed_at ? new Date(data.reviewed_at as string) : null,
  };
}

export async function submitApplication(a: Application): Promise<void> {
  const { error } = await supabase.rpc('submit_host_application', {
    p_kind: a.kind,
    p_intro: a.intro,
    p_topics: a.topics,
    p_languages: a.languages,
    p_why: a.why,
    p_full_name: a.fullName ?? null,
    p_credential: a.credential ?? null,
    p_issuing_body: a.issuingBody ?? null,
    p_licence_number: a.licenceNumber ?? null,
    p_training_passed: true,
    p_agreed: true,
  });
  if (error) throw error;
}

export const TOPICS = ['Loneliness', 'Stress', 'Relationships', 'Grief', 'Work', 'Family', 'Faith', 'Money worries', 'Exams'];
export const LANGUAGES = ['English', 'Pidgin', 'Igbo', 'Yoruba', 'Hausa', 'French'];
