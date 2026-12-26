// The Circles room server. It checks who is asking, then:
//   { action: 'match', door, mood?, excludeRoomId? }  finds a room with space (or opens one) and returns a voice ticket
//   { action: 'join', roomId }                        returns a voice ticket for one room (from the Open now list)
//   { action: 'list', door: 'talk' }                  lists open talk rooms with how many people are in them
//   { action: 'stats' }                               how many people are in rooms right now (support rooms not counted)
//   { action: 'support' }                             whether a trained host is in a support room (yes/no only)
//   { action: 'support_rooms' }                       live support rooms: title, host's nickname and badge, how many (never who)
//   { action: 'one_on_one_request', hostId }          asks a host for one-on-one, and alerts the host's phone
//   { action: 'booking', act: 'book' | 'cancel', timeId }  books or cancels a set time with a host, and tells the other
//   { action: 'delete_account' }                      deletes the person's own account and everything tied to it
//   { action: 'login', nickname, password, device? }  logs in with a nickname and password (before signing in)
//   { action: 'signup', nickname, password, device? } makes an account with a nickname and password (before signing in)
//   { action: 'set_password', password, device? }     sets or changes this account's password
//   { action: 'create', door, title, topic?, capacity?, private? }  starts a Talk or Play room (Start something)
//   { action: 'host', roomId, personId, act, reason? }  a trained host (support rooms), or whoever started the
//                                                     room (the other doors), lowers a hand, mutes or removes someone
//   { action: 'session', roomId, act: 'sync' | 'end' }  a one-on-one: its clock waits while someone is missing
//   { action: 'end_room', roomId }                    a trained host ends their support room for everyone
//   { action: 'left', roomId }                        someone left: an empty room's invitations come down
//   { action: 'danger', roomId?, atRiskId?, threatId?, details? }  saves an urgent report and alerts the Circles team's phones
//   { action: 'danger_status', id }                   whether the team was alerted and has seen it (tries again if not)
//   { action: 'danger_update', id, threatId | mistake }  who the danger is, or "pressed by mistake"
//   { action: 'danger_test' }                         the Circles team only: a test alert to their own phones
//   { action: 'report_here', roomId }                 after a report from a room you're in: who was there, for the team only
//   { action: 'hand', roomId, up }                    raises or lowers your hand in a room you're in
//   { action: 'preview', roomId }                     a room link's title and seat count, before signing up
//   { action: 'schedule', door, title, ..., startsAt | weekly }  sets a room for later, or a weekly group
//   { action: 'go_in', scheduledId }                  opens (or joins) the room for a scheduled time
//   { action: 'invite', to, roomId | scheduledId | groupId }  invites people who saved each other with you
// Secrets (set in Supabase, never in the app): LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { AccessToken, RoomServiceClient, TrackSource } from 'npm:livekit-server-sdk@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// The same ending as LOGIN_ONLY_EMAIL in src/lib/validation.ts.
const LOGIN_ONLY_EMAIL = '@users.circles.invalid';

// Signs in with an email and password and returns the tokens for the app, or null if they don't match.
// shortcut: these sign-ins all come from this server's address, so Supabase's per-address sign-in limit
// is shared by everyone; raise it in Authentication › Rate Limits before a wide launch.
async function passwordSession(email: string, password: string) {
  const auth = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
  const { data } = await auth.auth.signInWithPassword({ email, password });
  return data.session ? { access_token: data.session.access_token, refresh_token: data.session.refresh_token } : null;
}

// This sign-in was made with a code or link sent to the account's email in the last hour (Forgot password).
// The token was already checked by Supabase (getUser) when this is read.
function provedByEmail(authHeader: string, now = Date.now()): boolean {
  try {
    const part = authHeader.replace(/^Bearer /, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part)) as { amr?: { method?: string; timestamp?: number }[] };
    return (claims.amr ?? []).some((a) => ['otp', 'recovery', 'magiclink'].includes(String(a.method)) && now / 1000 - Number(a.timestamp) < 3600);
  } catch {
    return false;
  }
}

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// --- room rules (tested by __tests__/matching.test.ts; keep this block free of Deno and npm imports) ---
// BEGIN MATCHING
type Door = 'talk' | 'play' | 'support' | 'learn';
type Mood = 'chat' | 'laugh' | 'advice';

type Candidate = {
  id: string;
  door: Door;
  mood: Mood | null;
  capacity: number;
  people: string[]; // LiveKit identities (user ids) in the room right now
  // Started by a person (Start something). Anyone rooms are filled like the others while someone is in
  // them (invite-only ones never reach this list); an empty one is left alone.
  custom?: boolean;
  // Learn together: the language or skill, and the level.
  language?: string | null;
  level?: string | null;
};

// Free rooms hold 6. Support rooms, with a trained host, hold up to 10 (design direction › Rules by
// kind of room); the room circle draws 10 seats for them.
const CAPACITY: Record<Door, number> = { talk: 6, play: 6, support: 10, learn: 7 };

// Learn together (learn.md): practice rooms by language or skill, and level. Keep in step with
// src/rooms/learn.ts.
const SUBJECTS: Record<string, string> = {
  igbo: 'Igbo',
  yoruba: 'Yoruba',
  hausa: 'Hausa',
  pidgin: 'Pidgin',
  french: 'French',
  english: 'English',
  public_speaking: 'Public speaking',
  coding: 'Coding basics',
};
const LEVELS = ['beginner', 'getting_there', 'fluent'];

const TITLES: Record<string, string> = {
  'talk:chat': 'Just chat',
  'talk:laugh': 'Want to laugh',
  'talk:advice': 'Need advice',
  'talk:': 'Just chat',
  'play:': "Let's play",
  'support:': 'Someone to talk to',
};

function learnTitle(language: string): string {
  return `${SUBJECTS[language] ?? 'Practice'} practice`;
}

function roomTitle(door: Door, mood: Mood | null): string {
  return TITLES[`${door}:${mood ?? ''}`] ?? 'Just chat';
}

// Picks the room to put someone in. New people go into existing rooms before new ones open:
// the fullest room that still has a seat wins, so nobody waits alone.
// Returns null when a new room should be opened (or, for support, when no host is there).
function pickRoom(
  candidates: Candidate[],
  opts: {
    door: Door;
    mood: Mood | null;
    me: string;
    avoid: Set<string>;
    hosts: Set<string>;
    excludeRoomId?: string;
    language?: string | null;
    level?: string | null;
    // Rooms a host removed this person from.
    removedFrom?: Set<string>;
  },
): Candidate | null {
  const fits = candidates.filter((room) => {
    if (room.door !== opts.door) return false;
    if (room.custom && room.people.every((p) => p === opts.me)) return false;
    if (room.id === opts.excludeRoomId) return false;
    if (opts.removedFrom?.has(room.id)) return false;
    // Learn rooms: the same language (or skill) and the same level.
    if (room.door === 'learn' && (room.language !== opts.language || room.level !== opts.level)) return false;
    // A talk room with no mood is a "Just chat" room.
    if (opts.mood && (room.mood ?? (room.door === 'talk' ? 'chat' : null)) !== opts.mood) return false;
    const others = room.people.filter((p) => p !== opts.me);
    if (others.length >= room.capacity) return false;
    if (others.some((p) => opts.avoid.has(p))) return false;
    // Never an unhosted support room: there must be a trained host in it already, or the newcomer is one.
    if (room.door === 'support' && !opts.hosts.has(opts.me) && !others.some((p) => opts.hosts.has(p))) return false;
    return true;
  });
  fits.sort((a, b) => b.people.length - a.people.length);
  return fits[0] ?? null;
}

// Home's lit doors: who is inside behind each door, counted the way this person would find it. The same
// rooms the door's own list shows: never support rooms (they're not even looked up for this), never
// invite-only ones, never one with somebody blocked, either way. Yourself isn't company, so you're not in
// `here`. `seat`: at least one of those rooms has room for one more. `open` is everyone in these rooms, you
// included, for the line at the top. `nightly`: the same for the nightly hour.
type LitRoom = { door: Door; capacity: number; private?: boolean; nightly_id?: string | null; people: string[] };
type Light = { here: number; seat: boolean };
function doorLights(rooms: LitRoom[], me: string, avoid: Set<string>): { open: number; doors: Record<'talk' | 'play' | 'learn', Light>; nightly: Light } {
  const off = (): Light => ({ here: 0, seat: false });
  const doors = { talk: off(), play: off(), learn: off() };
  const nightly = off();
  let open = 0;
  for (const room of rooms) {
    if (room.door === 'support' || room.private || room.people.some((p) => avoid.has(p))) continue;
    open += room.people.length;
    const others = room.people.filter((p) => p !== me).length;
    if (others === 0) continue;
    for (const light of room.nightly_id ? [doors[room.door], nightly] : [doors[room.door]]) {
      light.here += others;
      light.seat ||= others < room.capacity;
    }
  }
  return { open, doors, nightly };
}

// Start something: the topics a Talk room can have, and the room sizes people can choose.
const TOPICS = ['football', 'music', 'movies', 'faith', 'relationships', 'work', 'money', 'politics', 'tech', 'other'];
const SIZES = [4, 5, 6];
const TITLE_MAX = 40;

const LOOKALIKES: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'i',
  'а': 'a', 'с': 'c', 'е': 'e', 'о': 'o', 'р': 'p', 'х': 'x', 'у': 'y', 'і': 'i', 'ѕ': 's', 'к': 'k',
  'м': 'm', 'т': 't', 'н': 'h', 'в': 'b', 'ο': 'o', 'α': 'a', 'ι': 'i', 'ε': 'e', 'κ': 'k', 'ν': 'v', 'ρ': 'p',
};
// Words a room name may not contain, even with spaces, accents or lookalike letters: anything that
// passes for the Circles team, or for a support room (those always have a trained host).
const RESERVED_JOINED = [
  'circles', 'official', 'moderator', 'someonetotalkto', 'crisis', 'helpline', 'hotline', 'therapist', 'therapy',
  'counsellor', 'counselor', 'counselling', 'counseling', 'suicide', 'selfharm', 'trainedhost', 'trainedlistener',
  'supportgroup', 'supportroom', 'peersupport', 'nightlyhour',
];
const RESERVED_WORDS = /\b(admin|administrator|mod|mods|staff|host)\b/;
// l, 1 and I look the same, so "CircIes" is "Circles".
const oneShape = (s: string) => s.replace(/l/g, 'i');
const RUDE_JOINED = /(fuck|nigger|nigga|faggot|motherf)/;
const RUDE_WORDS = /\b(bitch|whore|siut|cunt|asshoie|dickhead|pussy|paedophi|pedophi|ashawo|oiosho)/;

// Keep in step with src/rooms/start.ts (__tests__/start.test.ts checks both give the same answers).
function titleBreaksRules(title: string): 'number' | 'link' | 'reserved' | 'rude' | null {
  // Phone numbers: at least 7 digits once everything but letters and digits is taken out.
  if (/\p{Nd}{7,}/u.test(title.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, ''))) return 'number';
  if (/(https?:|www\.|\.(com|ng|net|org|io|me|ly|co)\b|@[a-z0-9_]{3,})/i.test(title)) return 'link';
  const plain = Array.from(title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase())
    .map((ch) => LOOKALIKES[ch] ?? ch)
    .join('')
    .replace(/[^a-z]+/g, ' ')
    .trim();
  const joined = plain.replace(/ /g, '');
  if (RESERVED_JOINED.some((word) => oneShape(joined).includes(oneShape(word))) || RESERVED_WORDS.test(plain)) return 'reserved';
  if (RUDE_JOINED.test(joined) || RUDE_WORDS.test(oneShape(plain))) return 'rude';
  return null;
}

// A room title someone typed: plain words, 3 to 40 characters. Titles are shown to strangers.
// Returns null when it can't be used.
function cleanTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const title = raw
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const length = Array.from(title).length;
  if (length < 3 || length > TITLE_MAX) return null;
  if (titleBreaksRules(title)) return null;
  return title;
}

// A room someone started closes once nobody has been in it for a while, so old links stop working.
// active_at is the last time the server saw someone in it (joining, or in a room list).
const CUSTOM_EMPTY_MINUTES = 15;
function customRoomEnded(
  room: { custom?: boolean; created_at?: string; active_at?: string | null },
  peopleHere: number,
  now = Date.now(),
): boolean {
  if (!room.custom || peopleHere > 0) return false;
  const created = room.created_at ? new Date(room.created_at).getTime() : 0;
  const active = room.active_at ? new Date(room.active_at).getTime() : 0;
  return now - Math.max(created, active) > CUSTOM_EMPTY_MINUTES * 60 * 1000;
}
// Scheduled rooms (Start something › Once or every week). A room can be set from 5 minutes to 7 days
// ahead; a weekly group meets on 1 to 7 days at one time. People can go in from 5 minutes before the
// start until 2 hours after.
const SCHEDULE_MIN_MS = 5 * 60 * 1000;
const SCHEDULE_MAX_MS = 7 * 24 * 60 * 60 * 1000;
const GO_IN_EARLY_MS = 5 * 60 * 1000;
const GO_IN_LATE_MS = 2 * 60 * 60 * 1000;

type When = { kind: 'once'; startsAt: string } | { kind: 'weekly'; days: number[]; time: string; timeZone: string };

// What someone asked for, checked. Null when it can't be used.
function cleanWhen(body: Record<string, unknown>, now = Date.now()): When | null {
  if (typeof body.startsAt === 'string') {
    const at = Date.parse(body.startsAt);
    if (!Number.isFinite(at) || at < now + SCHEDULE_MIN_MS || at > now + SCHEDULE_MAX_MS) return null;
    return { kind: 'once', startsAt: new Date(at).toISOString() };
  }
  const weekly = body.weekly as { days?: unknown; time?: unknown; timeZone?: unknown } | undefined;
  if (!weekly || typeof weekly !== 'object') return null;
  const days = Array.isArray(weekly.days) ? [...new Set(weekly.days)] : [];
  if (days.length < 1 || days.length > 7 || !days.every((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6)) return null;
  if (typeof weekly.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(weekly.time)) return null;
  // Region names only ("Africa/Lagos", "UTC"), as Postgres knows them; anything else is Lagos time.
  const timeZone =
    typeof weekly.timeZone === 'string' && weekly.timeZone.length <= 64 && /^(UTC|[A-Z][A-Za-z_]+(\/[A-Z][A-Za-z0-9_+-]+){1,2})$/.test(weekly.timeZone)
      ? weekly.timeZone
      : 'Africa/Lagos';
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    return null;
  }
  return { kind: 'weekly', days: (days as number[]).sort(), time: weekly.time, timeZone };
}

// Can people go into a scheduled room yet? From 5 minutes before until 2 hours after the start.
function goInWindow(startsAt: string, now = Date.now()): 'not_yet' | 'open' | 'ended' {
  const at = Date.parse(startsAt);
  if (now < at - GO_IN_EARLY_MS) return 'not_yet';
  if (now > at + GO_IN_LATE_MS) return 'ended';
  return 'open';
}
// END MATCHING

// Danger alerts: rung again every minute until someone on the team has seen them, five times at most.
const RESEND_MS = 60_000;
const MAX_SENDS = 5;

const DOORS: Door[] = ['talk', 'play', 'support', 'learn'];
const MOODS: Mood[] = ['chat', 'laugh', 'advice'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const apiKey = Deno.env.get('LIVEKIT_API_KEY');
  const apiSecret = Deno.env.get('LIVEKIT_API_SECRET');
  const livekitUrl = Deno.env.get('LIVEKIT_URL');
  if (!apiKey || !apiSecret || !livekitUrl) return json({ error: 'Voice is not set up yet' }, 500);

  const service = new RoomServiceClient(livekitUrl.replace(/^wss:/, 'https:'), apiKey, apiSecret);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }

  // The random code the app keeps on this phone (src/lib/device.ts), as a hash. Null when it has none.
  const device = typeof body.device === 'string' && /^[0-9a-f]{32}$/.test(body.device) ? await sha256(body.device) : null;
  // This phone has logged in to this account: wrong tries made elsewhere never keep it out.
  async function knowDevice(userId: string) {
    if (!device) return;
    await admin
      .from('login_devices')
      .upsert({ user_id: userId, device, last_at: new Date().toISOString() })
      .then(() => {}, () => {});
  }

  // A room link, before the visitor has an account (docs/design/pages/link-first.md › Link preview).
  // Only the room's title and how many seats are taken: never who is in it. Support rooms are never
  // shown by link (CLAUDE.md, Never list), so they look like a room that has ended.
  if (body.action === 'preview') {
    const { data: room } = await admin
      .from('rooms')
      .select('id, door, mood, title, topic, capacity, status, custom, created_at, active_at, livekit_room_name')
      .eq('id', String(body.roomId ?? ''))
      .maybeSingle();
    if (!room || room.door === 'support' || room.status !== 'open') return json({ status: 'ended' });
    let here = 0;
    let counted = true;
    try {
      here = (await service.listParticipants(room.livekit_room_name)).length;
    } catch {
      counted = false;
    }
    if (counted && customRoomEnded(room, here)) return json({ status: 'ended' });
    return json({
      status: 'open',
      room: { id: room.id, door: room.door, mood: room.mood, topic: room.topic, title: room.title, capacity: room.capacity },
      here,
    });
  }

  // Log in with nickname and password. The account's email (real, or the login-only one) stays on the
  // server, so nobody can find out someone's email from their nickname.
  if (body.action === 'login') {
    const nickname = String(body.nickname ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    if (!/^[a-z0-9_]{2,20}$/.test(nickname) || !password || password.length > 72) return json({ status: 'wrong' });
    // ilike ignores capitals, like the unique nickname index; _ is escaped so it isn't a wildcard.
    const { data: profile } = await admin.from('profiles').select('id').ilike('nickname', nickname.replace(/_/g, '\\_')).maybeSingle();
    // Wrong tries count against where they come from: a phone that has logged in to this account before,
    // or else the network address (20261020000000_login_tries.sql).
    const { data: known } =
      profile && device
        ? await admin.from('login_devices').select('user_id').eq('user_id', profile.id).eq('device', device).maybeSingle()
        : { data: null };
    const ip = req.headers.get('cf-connecting-ip') ?? (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
    const source = known ? `dev:${device}` : `net:${await sha256(ip || 'unknown')}`;
    const { data: locks, error: locksError } = await admin
      .from('login_tries')
      .select('source')
      .eq('nickname', nickname)
      .in('source', known ? [source] : [source, 'all'])
      .gt('locked_until', new Date().toISOString());
    // If the tries can't be read, refuse: guessing must never go uncounted.
    if (locksError) return json({ error: 'Could not log in' }, 500);
    if ((locks ?? []).length > 0) return json({ status: 'locked' });
    const email = profile ? (await admin.auth.admin.getUserById(profile.id)).data.user?.email : null;
    const session = email ? await passwordSession(email, password) : null;
    if (!session) {
      const { data: locked } = await admin.rpc('login_failed', { p_nickname: nickname, p_source: source });
      return json({ status: locked === true ? 'locked' : 'wrong' });
    }
    await admin.from('login_tries').delete().eq('nickname', nickname).eq('source', source);
    await knowDevice(profile!.id as string);
    return json({ status: 'ok', ...session });
  }

  // Sign up (before signing in): a nickname and a password, made together in one step so a half-made
  // account is never left behind. The age is asked later, inside the app, before the first room.
  if (body.action === 'signup') {
    const nickname = String(body.nickname ?? '').trim();
    const password = String(body.password ?? '');
    if (!/^[A-Za-z0-9_]{2,20}$/.test(nickname) || /[0-9]{7,}/.test(nickname)) return json({ status: 'bad_nickname' });
    // 72 bytes is the most a password can be (bcrypt), not 72 letters.
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) return json({ status: 'bad_password' });
    // New accounts an hour from one network address. Only accounts actually made count, and the limit
    // is generous because Nigerian mobile networks share addresses. If the count can't be read, refuse.
    // shortcut: trusts the first x-forwarded-for entry; check it can't be faked before a wide launch.
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 64) || 'unknown';
    const { count, error: countError } = await admin
      .from('signup_attempts')
      .select('id', { count: 'exact', head: true })
      .eq('ip', ip)
      .gte('at', new Date(Date.now() - 60 * 60_000).toISOString());
    if (countError || (count ?? 0) >= 20) return json({ status: 'too_many' });
    const { data: taken } = await admin.from('profiles').select('id').ilike('nickname', nickname.replace(/_/g, '\\_')).maybeSingle();
    if (taken) return json({ status: 'taken' });
    const email = `${crypto.randomUUID()}${LOGIN_ONLY_EMAIL}`;
    const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (createError || !created.user) return json({ error: 'Could not make the account' }, 500);
    const { error: profileError } = await admin.from('profiles').insert({ id: created.user.id, nickname });
    if (profileError) {
      // Taken a moment ago, held for 90 days after someone changed it, or reserved: undo the account.
      await admin.auth.admin.deleteUser(created.user.id).catch(() => {});
      const why = profileError.message;
      if (why.includes('reserved')) return json({ status: 'reserved' });
      if (why.includes('nickname_taken') || profileError.code === '23505') return json({ status: 'taken' });
      return json({ error: 'Could not make the account' }, 500);
    }
    await admin.from('signup_attempts').insert({ ip });
    await knowDevice(created.user.id);
    const session = await passwordSession(email, password);
    // Made, but signing in hit a limit: the app logs in with the same nickname and password instead.
    if (!session) return json({ status: 'made_log_in' });
    return json({ status: 'ok', ...session });
  }

  // 1. Who is asking? Use their own sign-in, so Row Level Security applies to what we read for them.
  const authHeader = req.headers.get('Authorization') ?? '';
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Please sign in' }, 401);
  const user = userData.user;

  // `admin` (the server's own key) reads what people can't read themselves: bans, hosts, others' blocks.
  const action = String(body.action ?? (body.roomId ? 'join' : ''));

  // Who is in each LiveKit room right now, by room name. A room nobody is in doesn't exist in LiveKit.
  // Set when LiveKit couldn't be reached: rooms then look empty, so nothing is closed for being empty.
  let livekitDown = false;
  async function peopleOrNone(names: string[]): Promise<Map<string, string[]>> {
    try {
      return await peopleIn(names);
    } catch {
      livekitDown = true;
      return new Map<string, string[]>();
    }
  }

  async function peopleIn(names: string[]): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    if (names.length === 0) return result;
    const live = await service.listRooms(names);
    await Promise.all(
      live
        .filter((r) => r.numParticipants > 0)
        .map(async (r) => {
          const list = await service.listParticipants(r.name);
          result.set(r.name, list.map((p) => p.identity));
        }),
    );
    return result;
  }

  // Rooms people started: note the ones with people in them, and close the ones left empty too long.
  type Tracked = { id: string; custom?: boolean; created_at?: string; active_at?: string | null; livekit_room_name: string };
  // emptied_at: since when nobody has been in a room. Its invitations are hidden until someone is back.
  async function noteEmpty(rows: Tracked[], people: Map<string, string[]>): Promise<void> {
    const ids = (empty: boolean) => rows.filter((r) => ((people.get(r.livekit_room_name)?.length ?? 0) === 0) === empty).map((r) => r.id);
    const [gone, back] = [ids(true), ids(false)];
    await Promise.all([
      gone.length > 0 ? admin.from('rooms').update({ emptied_at: new Date().toISOString() }).in('id', gone).is('emptied_at', null) : null,
      back.length > 0 ? admin.from('rooms').update({ emptied_at: null }).in('id', back).not('emptied_at', 'is', null) : null,
    ]);
  }
  async function trackCustomRooms(rows: Tracked[], people: Map<string, string[]>): Promise<void> {
    const now = Date.now();
    const here = (r: Tracked) => people.get(r.livekit_room_name)?.length ?? 0;
    if (!livekitDown) await noteEmpty(rows, people).catch(() => {});
    const active = rows.filter((r) => r.custom && here(r) > 0).map((r) => r.id);
    const ended = livekitDown ? [] : rows.filter((r) => customRoomEnded(r, here(r), now)).map((r) => r.id);
    await Promise.all([
      active.length > 0 ? admin.from('rooms').update({ active_at: new Date(now).toISOString() }).in('id', active) : null,
      ended.length > 0 ? admin.from('rooms').update({ status: 'closed' }).in('id', ended) : null,
    ]).catch(() => {});
  }

  // People this person blocked, and people who blocked them. They're never put in a room together.
  async function avoidList(): Promise<Set<string>> {
    const { data } = await admin
      .from('blocks')
      .select('blocker_id, blocked_id')
      .or(`blocker_id.eq.${user.id},blocked_id.eq.${user.id}`);
    return new Set((data ?? []).map((b) => (b.blocker_id === user.id ? b.blocked_id : b.blocker_id) as string));
  }

  // Deleting your account removes everything tied to it (nickname, date of birth, saves, blocks).
  // Always allowed, even for a paused account (the app stores and the law require it).
  if (action === 'delete_account') {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) return json({ error: 'Could not delete the account' }, 500);
    return json({ status: 'deleted' });
  }

  // A password for logging in with your nickname. Supabase needs an email for passwords, so an account
  // without one gets a login-only address that never receives mail (.invalid is reserved for this).
  if (action === 'set_password') {
    const password = String(body.password ?? '');
    if (password.length < 8 || password.length > 72) return json({ error: 'Passwords are 8 to 72 characters' }, 400);
    // Changing a password needs the one you have now, so a phone left open can't take an account over. Not
    // after a "Forgot password" code or link in the last hour, or for an account that never had one.
    if (user.email && !provedByEmail(authHeader)) {
      const { data: has } = await admin.rpc('has_password', { p_user: user.id });
      if (has !== false) {
        const current = String(body.current ?? '');
        if (!current) return json({ error: 'need_current' }, 403);
        // Wrong ones are counted like wrong log-ins (login_tries), on their own count.
        const count = { nickname: `pw:${user.id}`.slice(0, 20), source: `pw:${user.id}` };
        const { data: lock } = await admin
          .from('login_tries')
          .select('source')
          .eq('nickname', count.nickname)
          .eq('source', count.source)
          .gt('locked_until', new Date().toISOString())
          .maybeSingle();
        if (lock) return json({ error: 'locked' }, 403);
        if (current.length > 72 || !(await passwordSession(user.email, current))) {
          const { data: locked } = await admin.rpc('login_failed', { p_nickname: count.nickname, p_source: count.source });
          return json({ error: locked === true ? 'locked' : 'wrong_current' }, 403);
        }
        await admin.from('login_tries').delete().eq('nickname', count.nickname).eq('source', count.source);
      }
    }
    const email = user.email || `${user.id}${LOGIN_ONLY_EMAIL}`;
    const { error } = await admin.auth.admin.updateUserById(user.id, user.email ? { password } : { password, email, email_confirm: true });
    if (error) return json({ error: 'Could not save the password' }, 500);
    // A new password signs the account out everywhere, so this phone gets a fresh sign-in.
    const session = await passwordSession(email, password);
    if (!session) return json({ error: 'Could not sign in again' }, 500);
    await knowDevice(user.id);
    return json({ status: 'saved', ...session });
  }

  // --- list and stats: no voice, so no 18+ or nickname check needed beyond being signed in ---
  if (action === 'stats') {
    const ringing = ringAgain().catch(() => {});
    const edge = (globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (edge) edge.waitUntil(ringing);
    const { data: rooms } = await admin
      .from('rooms')
      .select('id, livekit_room_name, door, capacity, private, nightly_id, custom, created_at, active_at')
      .eq('status', 'open');
    const counted = (rooms ?? []).filter((r) => r.door !== 'support');
    const [people, avoid] = await Promise.all([peopleOrNone(counted.map((r) => r.livekit_room_name as string)), avoidList()]);
    await trackCustomRooms(counted as Tracked[], people);
    let total = 0;
    people.forEach((list) => (total += list.length));
    return json({ people: total, rooms: people.size, ...doorLights(counted.map((r) => ({ ...r, people: people.get(r.livekit_room_name as string) ?? [] })) as LitRoom[], user.id, avoid) });
  }

  // Is any trained host in a support room or online to open one? A yes/no only: never who, never how many.
  if (action === 'support') {
    const [{ data: hostRows }, { data: rooms }, avoid] = await Promise.all([
      admin.from('hosts').select('user_id'),
      // Group support rooms only: a host busy in a one-on-one isn't a room anyone can come into.
      admin.from('rooms').select('id, livekit_room_name').eq('status', 'open').eq('door', 'support').eq('kind', 'hosted').eq('private', false),
      avoidList(),
    ]);
    const hostIds = new Set((hostRows ?? []).map((h) => h.user_id as string));
    const people = await peopleIn((rooms ?? []).map((r) => r.livekit_room_name as string)).catch(
      () => new Map<string, string[]>(),
    );
    let hostInRoom = false;
    people.forEach((list) => {
      // Only rooms this person could go into, the same as the list below and joining.
      if (list.some((p) => hostIds.has(p)) && !list.some((p) => avoid.has(p))) hostInRoom = true;
    });
    // For hosts: people left in a room without one, so the host who dropped (or another) can go back in.
    let needsHost: { roomId: string; here: number } | null = null;
    if (hostIds.has(user.id)) {
      for (const r of rooms ?? []) {
        const list = people.get(r.livekit_room_name as string) ?? [];
        if (list.length > 0 && !list.some((p) => hostIds.has(p) || avoid.has(p)) && list.length > (needsHost?.here ?? 0)) {
          needsHost = { roomId: r.id as string, here: list.length };
        }
      }
    }
    // Home's "Listeners are on now": someone to talk to in a room, or for one-on-one. Still only a yes or no.
    const { data: online } = await supabase.rpc('list_one_on_one_hosts');
    return json({ hostInRoom, iAmHost: hostIds.has(user.id), needsHost, listenersOn: hostInRoom || ((online ?? []) as unknown[]).length > 0 });
  }

  // Live support rooms for the support page: only rooms with a host in them, and only how many people,
  // never who (CLAUDE.md, Never list). The host's nickname and badge are shown: hosting is a public role.
  if (action === 'support_rooms') {
    const [{ data: hostRows }, { data: rooms }, avoid] = await Promise.all([
      admin.from('host_profiles').select('user_id, kind'),
      admin.from('rooms').select('id, title, capacity, livekit_room_name').eq('status', 'open').eq('door', 'support').eq('kind', 'hosted').eq('private', false),
      avoidList(),
    ]);
    const badge = new Map((hostRows ?? []).map((h) => [h.user_id as string, h.kind as string]));
    const { data: allHosts } = await admin.from('hosts').select('user_id');
    const hostIds = new Set((allHosts ?? []).map((h) => h.user_id as string));
    const names = (rooms ?? []).map((r) => r.livekit_room_name as string);
    const live = await service.listRooms(names).catch(() => []);
    const list = [];
    for (const r of rooms ?? []) {
      if (!live.some((l) => l.name === r.livekit_room_name && l.numParticipants > 0)) continue;
      const people = await service.listParticipants(r.livekit_room_name as string).catch(() => []);
      const host = people.find((p) => hostIds.has(p.identity));
      if (!host) continue;
      // The same check as joining and the other room lists: rooms with someone blocked, either way, aren't listed.
      if (people.some((p) => avoid.has(p.identity))) continue;
      list.push({
        id: r.id,
        title: r.title ?? 'Someone to talk to',
        here: people.length,
        capacity: r.capacity,
        host: host.name ?? 'Host',
        hostKind: badge.get(host.identity) ?? 'listener',
      });
    }
    list.sort((a, b) => Number(a.here >= a.capacity) - Number(b.here >= b.capacity) || b.here - a.here);
    return json({ rooms: list });
  }

  if (action === 'list') {
    const door = (DOORS.includes(body.door as Door) ? body.door : 'talk') as Door;
    if (door === 'support') return json({ rooms: [] }); // never listed
    // Invite-only rooms are never listed: only their link opens them.
    const { data: rooms } = await admin
      .from('rooms')
      .select('id, title, mood, topic, language, level, capacity, custom, created_at, active_at, livekit_room_name')
      .eq('status', 'open')
      .eq('private', false)
      .eq('door', door);
    const names = (rooms ?? []).map((r) => r.livekit_room_name as string);
    const [people, avoid] = await Promise.all([peopleOrNone(names), avoidList()]);
    await trackCustomRooms((rooms ?? []) as Tracked[], people);
    const list = (rooms ?? [])
      .map((r) => ({ ...r, people: people.get(r.livekit_room_name as string) ?? [] }))
      .filter((r) => r.people.length > 0 && !r.people.some((p) => avoid.has(p)))
      .map((r) => ({
        id: r.id,
        title: r.title,
        mood: r.mood,
        topic: r.topic,
        language: r.language,
        level: r.level,
        capacity: r.capacity,
        here: r.people.length,
      }))
      .sort((a, b) => Number(a.here >= a.capacity) - Number(b.here >= b.capacity) || b.here - a.here);
    return json({ rooms: list });
  }

  // Who was in the room when this person's report was sent, for the Circles team (not support rooms, whose
  // people are never listed, and only for someone who is in the room themselves).
  async function saveWhoWasHere(roomId: string | null): Promise<void> {
    if (!roomId) return;
    const { data: where } = await admin.from('rooms').select('id, livekit_room_name').eq('id', roomId).neq('door', 'support').maybeSingle();
    if (!where) return;
    const people = await service.listParticipants(where.livekit_room_name as string).catch(() => []);
    if (!people.some((p) => p.identity === user.id)) return;
    const { data: mine } = await admin
      .from('reports')
      .select('id')
      .eq('reporter_id', user.id)
      .eq('room_id', roomId)
      .in('status', ['open', 'reviewing'])
      .gte('updated_at', new Date(Date.now() - 5 * 60_000).toISOString())
      .order('updated_at', { ascending: false })
      .limit(1);
    if (!mine || mine.length === 0) return;
    const here = people.filter((p) => p.identity !== user.id).map((p) => ({ id: p.identity, name: (p.name ?? '').slice(0, 20) }));
    await admin.from('reports').update({ here }).eq('id', mine[0].id);
  }

  if (action === 'report_here') {
    await saveWhoWasHere(String(body.roomId ?? '')).catch(() => {});
    return json({ status: 'ok' });
  }

  // Raise or lower your own hand, in a room you're in right now. The server sets it, so a hand is the
  // only thing a person can change about themselves in a room.
  if (action === 'hand') {
    const { data: handBan } = await admin.from('bans').select('until').eq('user_id', user.id).maybeSingle();
    if (handBan && (!handBan.until || new Date(handBan.until) > new Date())) return json({ error: 'Your account is paused' }, 403);
    const { data: handRoom } = await admin
      .from('rooms')
      .select('livekit_room_name')
      .eq('id', String(body.roomId ?? ''))
      .maybeSingle();
    if (!handRoom) return json({ error: 'Room not found' }, 404);
    let current: Record<string, string> = {};
    try {
      current = (await service.getParticipant(handRoom.livekit_room_name, user.id)).attributes ?? {};
    } catch {
      return json({ error: 'You are not in this room' }, 409);
    }
    const up = body.up === true;
    // Nothing to change: do nothing, so a hand can't be made to flash.
    if (up === !!current.hand) return json({ status: 'ok' });
    // At most one change every few seconds per person.
    const last = Number(current.handChangedAt ?? 0);
    if (Date.now() - last < 3000) return json({ error: 'Too fast', status: 'too_fast' }, 429);
    try {
      const now = String(Date.now());
      await service.updateParticipant(handRoom.livekit_room_name, user.id, {
        attributes: { hand: up ? now : '', handChangedAt: now },
      });
    } catch {
      return json({ error: 'Could not change your hand' }, 500);
    }
    return json({ status: 'ok' });
  }

  // Lock-screen alerts through Expo's push service (it passes them on to Firebase for Android).
  // Phones that no longer have Circles are forgotten. Returns how many phones' alerts were accepted.
  async function sendAlerts(userIds: string[], body: string, data: Record<string, unknown>): Promise<number> {
    // Me › Notifications: people who turned this kind of alert off don't get it.
    const pref = data.about === 'message' ? 'messages' : data.kind === 'invitation' ? 'invitations' : data.kind === 'one_on_one_request' ? 'host_requests' : null;
    if (pref) {
      const { data: off } = await admin.from('notification_prefs').select('user_id').in('user_id', userIds).eq(pref, false);
      const skip = new Set((off ?? []).map((r) => r.user_id as string));
      userIds = userIds.filter((id) => !skip.has(id));
      if (userIds.length === 0) return 0;
    }
    const { data: rows } = await admin.from('push_tokens').select('token').in('user_id', userIds);
    const messages = (rows ?? []).map((r) => ({
      to: r.token as string,
      title: 'Circles',
      body,
      data,
      sound: 'default',
      channelId: data.kind === 'danger' ? 'danger' : 'invitations',
      priority: 'high',
    }));
    if (messages.length === 0) return 0;
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages.slice(0, 100)),
      signal: AbortSignal.timeout(5000),
    });
    const out = (await res.json().catch(() => null)) as { data?: { status?: string; details?: { error?: string } }[] } | null;
    const gone = (out?.data ?? []).flatMap((t, i) => (t?.details?.error === 'DeviceNotRegistered' ? [messages[i].to] : []));
    if (gone.length > 0) await admin.from('push_tokens').delete().in('token', gone);
    return (out?.data ?? []).filter((t) => t?.status === 'ok').length;
  }

  // --- the danger button (docs/BUILD_NOTES.md part 24): always allowed, even for a paused account ---
  const isPerson = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

  // Tries the team's phones once. Lock screens can be seen by others, so the alert names nobody.
  // Only the first of two calls at the same moment sends.
  // Someone on the team who is the danger themselves is never told.
  async function sendDanger(id: string, sends: number): Promise<boolean> {
    const { data: mine } = await admin
      .from('danger_alerts')
      .update({ sends: sends + 1, last_send_at: new Date().toISOString() })
      .eq('id', id)
      .eq('sends', sends)
      .select('id, threat_id');
    if (!mine || mine.length === 0) return false;
    const { data: team } = await admin.from('team_members').select('user_id');
    const ids = (team ?? []).map((t) => t.user_id as string).filter((t) => t !== mine[0].threat_id);
    const body = sends === 0 ? 'Someone pressed danger. Open Circles now.' : 'Still waiting: someone pressed danger. Open Circles now.';
    const phones = ids.length > 0 ? await sendAlerts(ids, body, { kind: 'danger' }).catch(() => 0) : 0;
    if (phones === 0) return false;
    await admin.from('danger_alerts').update({ alerted_at: new Date().toISOString() }).eq('id', id).is('alerted_at', null);
    return true;
  }

  // Saves the report and the alert, then alerts the team. The alert goes out even if the report can't
  // be saved. Null when neither could be.
  async function raiseDanger(opts: { roomId: string | null; atRiskId: string; threatId: string | null; details: string }) {
    const about = opts.threatId ?? (opts.atRiskId !== user.id ? opts.atRiskId : null);
    const { data: named } = about ? await admin.from('profiles').select('nickname').eq('id', about).maybeSingle() : { data: null };
    const aboutName = (named?.nickname as string | undefined)?.slice(0, 20) ?? null;
    await supabase
      .rpc('submit_report', { p_reported: about, p_reported_name: aboutName, p_room: opts.roomId, p_reason: 'danger', p_details: opts.details })
      .then(() => {}, () => {});
    await saveWhoWasHere(opts.roomId).catch(() => {});
    // Pressed again a moment later about the same thing: the same alert.
    let again = admin
      .from('danger_alerts')
      .select('id, alerted_at, sends')
      .eq('presser_id', user.id)
      .eq('at_risk_id', opts.atRiskId)
      .is('mistake_at', null)
      .is('done_at', null)
      .gte('created_at', new Date(Date.now() - 2 * 60_000).toISOString());
    again = opts.threatId ? again.eq('threat_id', opts.threatId) : again.is('threat_id', null);
    const { data: same } = await again.order('created_at', { ascending: false }).limit(1);
    if (same && same.length > 0) return { id: same[0].id as string, alerted: !!same[0].alerted_at, trying: (same[0].sends as number) < MAX_SENDS };
    const { count } = await admin
      .from('danger_alerts')
      .select('id', { count: 'exact', head: true })
      .eq('presser_id', user.id)
      .gte('created_at', new Date(Date.now() - 60 * 60_000).toISOString());
    // More than 10 in an hour are saved but ring no phone, so one person can't drown out the rest.
    const quiet = (count ?? 0) >= 10;
    const { data: made, error } = await admin
      .from('danger_alerts')
      .insert({
        presser_id: user.id,
        at_risk_id: opts.atRiskId,
        threat_id: opts.threatId,
        threat_nickname: opts.threatId ? aboutName : null,
        room_id: opts.roomId,
        sends: quiet ? MAX_SENDS : 0,
      })
      .select('id')
      .single();
    if (error || !made) return null;
    return { id: made.id as string, alerted: quiet ? false : await sendDanger(made.id as string, 0), trying: !quiet };
  }

  // Alerts nobody has seen ring again from anyone's app asking who is online, so it doesn't depend on
  // the phone of the person who pressed.
  async function ringAgain() {
    const { data: waiting } = await admin
      .from('danger_alerts')
      .select('id, sends')
      .is('seen_at', null)
      .is('mistake_at', null)
      .is('done_at', null)
      .lt('sends', MAX_SENDS)
      .gte('created_at', new Date(Date.now() - 30 * 60_000).toISOString())
      .lt('last_send_at', new Date(Date.now() - RESEND_MS).toISOString())
      .limit(5);
    for (const a of waiting ?? []) await sendDanger(a.id as string, a.sends as number);
  }

  if (action === 'danger') {
    const wanted = typeof body.roomId === 'string' && body.roomId.length <= 64 ? body.roomId : null;
    const { data: where } = wanted ? await admin.from('rooms').select('id').eq('id', wanted).maybeSingle() : { data: null };
    // Someone who has just deleted their account is left out, never a reason to refuse.
    const asked = [body.atRiskId, body.threatId].filter(isPerson);
    const { data: real } = asked.length > 0 ? await admin.from('profiles').select('id').in('id', asked) : { data: [] };
    const known = new Set((real ?? []).map((p) => p.id as string));
    const atRiskId = isPerson(body.atRiskId) && known.has(body.atRiskId) ? body.atRiskId : user.id;
    const threatId = isPerson(body.threatId) && known.has(body.threatId) && body.threatId !== user.id ? body.threatId : null;
    const said = typeof body.details === 'string' ? body.details.trim().slice(0, 400) : '';
    const first = threatId ? 'Pressed danger: this person is the danger.' : atRiskId === user.id ? 'Pressed danger for themselves.' : 'Pressed danger: this person may be in danger.';
    const raised = await raiseDanger({ roomId: (where?.id as string | undefined) ?? null, atRiskId, threatId, details: said ? `${first} ${said}` : first });
    if (!raised) return json({ error: 'Could not tell the team' }, 500);
    return json(raised);
  }

  if (action === 'danger_status' || action === 'danger_update') {
    const { data: alert } = isPerson(body.id)
      ? await admin.from('danger_alerts').select('id, sends, last_send_at, alerted_at, seen_at, mistake_at, done_at').eq('id', body.id).eq('presser_id', user.id).maybeSingle()
      : { data: null };
    if (!alert) return json({ error: 'Not found' }, 404);
    if (action === 'danger_update') {
      let change: Record<string, unknown> | null = null;
      if (body.mistake === true) change = { mistake_at: new Date().toISOString() };
      else if (isPerson(body.threatId) && body.threatId !== user.id) {
        const { data: threat } = await admin.from('profiles').select('nickname').eq('id', body.threatId).maybeSingle();
        if (threat) change = { threat_id: body.threatId, threat_nickname: String(threat.nickname).slice(0, 20) };
      }
      if (!change) return json({ error: 'Nothing to change' }, 400);
      const { error } = await admin.from('danger_alerts').update(change).eq('id', alert.id);
      if (error) return json({ error: 'Could not save that' }, 500);
      return json({ status: 'ok' });
    }
    // Nobody has looked yet: the phones ring again every minute, a few times, while the page is open.
    let alerted = !!alert.alerted_at;
    const waited = !alert.last_send_at || Date.now() - Date.parse(alert.last_send_at as string) >= RESEND_MS;
    if (!alert.seen_at && !alert.mistake_at && !alert.done_at && (alert.sends as number) < MAX_SENDS && waited) {
      alerted = (await sendDanger(alert.id as string, alert.sends as number)) || alerted;
    }
    return json({ alerted, seen: !!alert.seen_at || !!alert.done_at, trying: (alert.sends as number) < MAX_SENDS });
  }

  if (action === 'danger_test') {
    const { data: teamRow } = await admin.from('team_members').select('user_id').eq('user_id', user.id).maybeSingle();
    if (!teamRow) return json({ error: 'Only for the Circles team' }, 403);
    return json({ phones: await sendAlerts([user.id], 'Test: danger alerts reach this phone.', { kind: 'danger' }).catch(() => 0) });
  }

  // Looking after a room: lower someone's hand ("Not now" or "Let in"), mute them (they can unmute
  // themselves), or remove them (they can't come back into this room while it's open). In support rooms
  // that's a trained host; in the other rooms, whoever started the room. A trained host is a guest there.
  if (action === 'host') {
    const [{ data: hostRow }, { data: hostRoom }] = await Promise.all([
      admin.from('hosts').select('user_id').eq('user_id', user.id).maybeSingle(),
      admin.from('rooms').select('id, door, custom, created_by, livekit_room_name').eq('id', String(body.roomId ?? '')).maybeSingle(),
    ]);
    if (!hostRoom) return json({ error: 'Room not found' }, 404);
    const mayHost = hostRoom.door === 'support' ? !!hostRow : !!hostRoom.custom && hostRoom.created_by === user.id;
    if (!mayHost) return json({ error: 'Only the person looking after this room can do this' }, 403);
    const personId = String(body.personId ?? '');
    const act = String(body.act ?? '');
    try {
      await service.getParticipant(hostRoom.livekit_room_name, user.id);
    } catch {
      return json({ error: 'You are not in this room' }, 409);
    }
    let target;
    try {
      target = await service.getParticipant(hostRoom.livekit_room_name, personId);
    } catch {
      return json({ error: 'They are not in this room' }, 409);
    }
    const { data: otherHost } =
      hostRoom.door === 'support' ? await admin.from('hosts').select('user_id').eq('user_id', personId).maybeSingle() : { data: null };
    if (otherHost || personId === user.id) return json({ error: 'Not for hosts' }, 403);
    if (act === 'lower') {
      const now = String(Date.now());
      await service.updateParticipant(hostRoom.livekit_room_name, personId, { attributes: { hand: '', handChangedAt: now } });
      return json({ status: 'ok' });
    }
    if (act === 'mute') {
      const mic = (target.tracks ?? []).find((t) => t.source === TrackSource.MICROPHONE);
      if (mic) await service.mutePublishedTrack(hostRoom.livekit_room_name, personId, mic.sid, true);
      return json({ status: 'ok' });
    }
    // "May be in danger", from apps that don't have the danger page yet: the same alert.
    if (act === 'escalate') {
      const raised = await raiseDanger({ roomId: hostRoom.id as string, atRiskId: personId, threatId: null, details: 'A host pressed danger: this person may be in danger.' });
      if (!raised) return json({ error: 'Could not tell the team' }, 500);
      return json({ status: 'ok', ...raised });
    }
    if (act === 'remove') {
      const reason = ['unkind', 'sexual', 'spam', 'off_topic', 'other'].includes(String(body.reason)) ? String(body.reason) : null;
      if (!reason) return json({ error: 'Choose a reason' }, 400);
      // A second removal from the same room starts the 3 hours again.
      await admin.from('room_removals').delete().eq('room_id', hostRoom.id).eq('user_id', personId);
      const { error } = await admin.from('room_removals').upsert({
        room_id: hostRoom.id,
        user_id: personId,
        removed_nickname: target.name?.slice(0, 20) ?? null,
        by_host: user.id,
        reason,
      });
      if (error) return json({ error: 'Could not remove them' }, 500);
      await service.removeParticipant(hostRoom.livekit_room_name, personId);
      return json({ status: 'ok' });
    }
    return json({ error: 'Unknown host action' }, 400);
  }

  // A one-on-one, for the two people in it only. 'sync' counts who is there: the clock stops while one of
  // them is missing, and a session whose time is up closes. 'end' closes it for both.
  if (action === 'session') {
    const roomId = String(body.roomId ?? '');
    const { data: mine } = await admin
      .from('one_on_one_requests')
      .select('id')
      .eq('room_id', roomId)
      .eq('status', 'accepted')
      .or(`user_id.eq.${user.id},host_id.eq.${user.id}`)
      .maybeSingle();
    const { data: sessionRoom } = mine
      ? await admin.from('rooms').select('id, livekit_room_name').eq('id', roomId).maybeSingle()
      : { data: null };
    if (!mine || !sessionRoom) return json({ error: 'This room has ended', status: 'ended' }, 410);
    if (body.act === 'end') {
      await admin.from('one_on_one_requests').update({ ended_at: new Date().toISOString() }).eq('id', mine.id).is('ended_at', null);
    }
    let here = 0;
    try {
      here = (await service.listParticipants(sessionRoom.livekit_room_name as string)).length;
    } catch {
      // Nobody is in it (LiveKit forgets empty rooms), or LiveKit can't be reached: the clock waits.
    }
    const { data: rows, error } = await admin.rpc('sync_one_on_one', { p_room: roomId, p_here: here });
    const now = (rows as { seconds_left: number; paused: boolean; danger: boolean; open: boolean }[] | null)?.[0];
    if (error || !now) return json({ error: 'Could not check the session' }, 500);
    if (!now.open) {
      await admin.from('rooms').update({ status: 'closed' }).eq('id', roomId);
      await service.deleteRoom(sessionRoom.livekit_room_name as string).catch(() => {});
    }
    return json({ status: 'ok', secondsLeft: now.seconds_left, paused: now.paused, danger: now.danger, open: now.open });
  }

  // "End the room": a trained host closes their support room for everyone, after the goodbye their app
  // gave people. Only from inside it.
  if (action === 'end_room') {
    const [{ data: hostRow }, { data: endRoom }] = await Promise.all([
      admin.from('hosts').select('user_id').eq('user_id', user.id).maybeSingle(),
      admin.from('rooms').select('id, door, kind, livekit_room_name').eq('id', String(body.roomId ?? '')).maybeSingle(),
    ]);
    if (!hostRow || !endRoom || endRoom.door !== 'support' || endRoom.kind !== 'hosted') return json({ error: 'Only the host can end this room' }, 403);
    try {
      await service.getParticipant(endRoom.livekit_room_name, user.id);
    } catch {
      return json({ error: 'You are not in this room' }, 409);
    }
    await admin.from('rooms').update({ status: 'closed' }).eq('id', endRoom.id);
    await service.deleteRoom(endRoom.livekit_room_name).catch(() => {});
    return json({ status: 'ok' });
  }

  // Someone left a room people started: once nobody is in it, its invitations stop saying "going on now".
  if (action === 'left') {
    const { data: leftRoom } = await admin
      .from('rooms')
      .select('id, custom, created_at, active_at, livekit_room_name')
      .eq('id', String(body.roomId ?? ''))
      .neq('door', 'support')
      .maybeSingle();
    if (leftRoom) {
      const name = leftRoom.livekit_room_name as string;
      const people = await peopleOrNone([name]);
      // The person leaving may still be counted for a moment.
      people.set(name, (people.get(name) ?? []).filter((p) => p !== user.id));
      if (!livekitDown) await noteEmpty([leftRoom as Tracked], people);
    }
    return json({ status: 'ok' });
  }

  if (
    action !== 'match' &&
    action !== 'join' &&
    action !== 'create' &&
    action !== 'schedule' &&
    action !== 'go_in' &&
    action !== 'invite' &&
    action !== 'one_on_one_request' &&
    action !== 'booking' &&
    action !== 'room_message' &&
    action !== 'message_alert'
  ) {
    return json({ error: 'Unknown action' }, 400);
  }

  // --- voice: nobody speaks before the 18+ question and a nickname (CLAUDE.md, Never list) ---
  const { data: ban } = await admin.from('bans').select('until').eq('user_id', user.id).maybeSingle();
  if (ban && (!ban.until || new Date(ban.until) > new Date())) return json({ error: 'Your account is paused' }, 403);

  const { data: profile } = await supabase.from('profiles').select('nickname').eq('id', user.id).maybeSingle();
  const nickname = profile?.nickname ?? '';
  if (!nickname) return json({ error: 'Choose a nickname first' }, 403);

  const { data: birth } = await supabase.from('birth_dates').select('date_of_birth').eq('id', user.id).maybeSingle();
  const eighteenYearsAgo = new Date();
  eighteenYearsAgo.setFullYear(eighteenYearsAgo.getFullYear() - 18);
  if (!birth?.date_of_birth || new Date(birth.date_of_birth) > eighteenYearsAgo) {
    return json({ error: 'Circles is for adults' }, 403);
  }

  // Alerts go out after the reply where the server allows it, and one that fails is only a missed nudge.
  async function inBackground(work: Promise<unknown>): Promise<void> {
    const quiet = work.catch(() => {});
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (runtime) runtime.waitUntil(quiet);
    else await quiet;
  }

  // The app's words for why asking or booking didn't work. 'too_many 240' carries the seconds to wait.
  function askCode(message: string): string {
    const many = message.match(/too_many \d+/)?.[0];
    return many ?? ['not_available', 'already_waiting', 'too_many', 'payment_needed', 'not_yet', 'ended'].find((c) => message.includes(c)) ?? 'other';
  }

  // Ask a host for one-on-one (CIRCLES_INTENT.md › Support). The database checks everything (trusted,
  // online, blocks, one waiting request, the price); this only adds an alert on the host's phone, which
  // never names who asked.
  if (action === 'one_on_one_request') {
    const hostId = typeof body.hostId === 'string' && /^[0-9a-f-]{36}$/i.test(body.hostId) ? body.hostId : null;
    // Codes go back as the error text only (400): the app's own room errors key off status and 409.
    if (!hostId) return json({ error: 'not_available' }, 400);
    const { data: id, error } = await supabase.rpc('request_one_on_one', { p_host: hostId });
    if (error) return json({ error: askCode(error.message) }, askCode(error.message) === 'other' ? 500 : 400);
    // They still see it in Hosting while the request waits.
    await inBackground(sendAlerts([hostId], 'Someone asked you for a one-on-one. Open Hosting to answer.', { kind: 'one_on_one_request' }));
    return json({ status: 'ok', id });
  }

  // A set time with a host ("See Miriam again"). The database checks everything; this adds an alert for the
  // other person. Lock screens can be seen by others, so it never says what the time was for.
  if (action === 'booking') {
    const timeId = typeof body.timeId === 'string' && /^[0-9a-f-]{36}$/i.test(body.timeId) ? body.timeId : null;
    if (!timeId) return json({ error: 'not_available' }, 400);
    const cancel = body.act === 'cancel';
    const { data: tell, error } = await supabase.rpc(cancel ? 'cancel_host_time' : 'book_host_time', { p_id: timeId });
    if (error) return json({ error: askCode(error.message) }, askCode(error.message) === 'other' ? 500 : 400);
    if (typeof tell === 'string') {
      const words = cancel ? 'A time you had was cancelled. Open Circles to see.' : 'Someone booked a time with you. Open Hosting to see.';
      await inBackground(sendAlerts([tell], words, { kind: cancel ? 'booking_cancelled' : 'one_on_one_request' }));
    }
    return json({ status: 'ok' });
  }

  // --- private messages (docs/design/pages/private-messages.md) ---
  // Someone you aren't friends with can be written to only while you're both in the same room, any kind of
  // room (Sammy, 2026-12-25). LiveKit says who is in it at this moment; the database checks everything else.
  // To turn it off behind a door, take that door out of this list.
  const MESSAGE_DOORS: string[] = ['talk', 'play', 'learn', 'support'];
  if (action === 'room_message') {
    if (!isPerson(body.to) || !isPerson(body.key) || typeof body.text !== 'string') return json({ error: 'Bad request' }, 400);
    const { data: at } = await admin.from('rooms').select('door, livekit_room_name').eq('id', String(body.roomId ?? '')).maybeSingle();
    let here: string[] = [];
    if (at && MESSAGE_DOORS.includes(at.door as string)) {
      try {
        here = (await peopleIn([at.livekit_room_name])).get(at.livekit_room_name) ?? [];
      } catch {
        return json({ error: 'Could not reach the room' }, 503);
      }
    }
    // The same answer whichever of the two isn't there. Unless it went already and only the answer got lost.
    if (!here.includes(user.id) || !here.includes(body.to)) {
      const { data: went } = await admin.from('private_messages').select('id, no, created_at').eq('from_id', user.id).eq('key', body.key).maybeSingle();
      return json(went ? { id: went.id, no: went.no, at: went.created_at } : { code: 'left' });
    }
    const { data: made, error } = await admin.rpc('send_room_message', { p_from: user.id, p_to: body.to, p_text: body.text, p_key: body.key });
    if (error) {
      const code = ['closed', 'empty', 'too_fast', 'too_many', 'wait_for_answer'].find((c) => error.message.includes(c));
      return code ? json({ code }) : json({ error: 'Could not send' }, 500);
    }
    return json(made);
  }

  // A friend's message just went (the app sends those straight to the database): ring their phone, if it's
  // time to. It goes out as a kind every version of the app knows: an older one opens People, a newer one the
  // chat itself. The words never leave the app, because anyone can see a lock screen. Messages in a room ring
  // nobody: they show in the room.
  if (action === 'message_alert') {
    if (!isPerson(body.to)) return json({ error: 'Bad request' }, 400);
    const { data: due } = await admin.rpc('private_alert_due', { p_from: user.id, p_to: body.to });
    if (due === true) await inBackground(sendAlerts([body.to], `${nickname} sent you a message`, { kind: 'invitation', about: 'message', from: user.id, name: nickname }));
    return json({ status: 'ok' });
  }

  // Invite people to the room you're in, a scheduled room, or a group you're in. Only people who saved
  // each other with you get one (the database skips anyone else without saying). Never a support room.
  if (action === 'invite') {
    const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
    const to = Array.isArray(body.to) ? [...new Set((body.to as unknown[]).filter(isId))] : [];
    if (to.length === 0 || to.length > 20) return json({ error: 'Choose up to 20 people', status: 'bad_invite' }, 400);
    const roomId = typeof body.roomId === 'string' && body.roomId.length <= 64 ? body.roomId : null;
    const scheduledId = isId(body.scheduledId) ? body.scheduledId : null;
    const groupId = isId(body.groupId) ? body.groupId : null;
    if ([roomId, scheduledId, groupId].filter(Boolean).length !== 1) return json({ error: 'Invite to one room', status: 'bad_invite' }, 400);
    if (roomId) {
      // A live room: only someone in it right now can invite to it.
      const { data: r } = await admin.from('rooms').select('livekit_room_name, door, status').eq('id', roomId).maybeSingle();
      if (!r || r.status !== 'open' || r.door === 'support') return json({ error: 'This room has ended', status: 'ended' }, 410);
      const here = (await peopleOrNone([r.livekit_room_name as string])).get(r.livekit_room_name as string) ?? [];
      if (!here.includes(user.id)) return json({ error: 'This room has ended', status: 'ended' }, 410);
    }
    const { data: newlyInvited, error } = await admin.rpc('send_invitations', {
      p_from: user.id,
      p_to: to,
      p_room: roomId,
      p_scheduled: scheduledId,
      p_group: groupId,
    });
    if (error) {
      if (error.message.includes('too_many')) return json({ error: 'That’s a lot of invitations. Try again later.', status: 'too_many' }, 429);
      if (error.message.includes('ended') || error.message.includes('bad_invite')) {
        return json({ error: 'This room has ended', status: 'ended' }, 410);
      }
      return json({ error: 'Could not send the invitations' }, 500);
    }
    // An alert on the lock screen for each person newly invited, sent after this reply so the sender
    // never waits on it (and the reply's timing gives nothing away). Lock screens can be seen by
    // others, so a private room is only "a private room" (notifications.md); groups keep their name.
    const invited = Array.isArray(newlyInvited) ? (newlyInvited as string[]) : [];
    if (invited.length > 0) {
      const alert = async () => {
        const { data: named } = roomId
          ? await admin.from('rooms').select('title, private').eq('id', roomId).maybeSingle()
          : scheduledId
            ? await admin.from('scheduled_rooms').select('title, private').eq('id', scheduledId).maybeSingle()
            : await admin.from('groups').select('title:name').eq('id', groupId).maybeSingle();
        const what = (named as { private?: boolean } | null)?.private ? 'a private room' : ((named?.title as string | undefined) ?? 'a room');
        await sendAlerts(invited, `${nickname} invited you to ${what}`, { kind: 'invitation' });
      };
      // One that can't be sent is only a missed nudge: the invitation is still in People.
      await inBackground(alert());
    }
    // Never how many went out: that would hint at who saved you, or who left Circles.
    return json({ status: 'ok' });
  }

  // Schedule a room for later, or a weekly group (Start something › Once or every week). Never a support
  // room. A few a day, so nobody floods Explore. The person who sets it is a regular and gets a reminder.
  if (action === 'schedule') {
    const door: Door | null = body.door === 'talk' || body.door === 'play' || body.door === 'learn' ? body.door : null;
    const title = cleanTitle(body.title);
    const when = cleanWhen(body);
    if (!door) return json({ error: 'Rooms you start can be Talk, Play or Learn', status: 'bad_room' }, 400);
    if (!title) return json({ error: 'That title can’t be used', status: 'bad_title' }, 400);
    if (!when) return json({ error: 'Pick a time from 5 minutes to 7 days ahead', status: 'bad_time' }, 400);
    const topic = door === 'talk' && TOPICS.includes(String(body.topic)) ? String(body.topic) : null;
    const language = door === 'learn' && SUBJECTS[String(body.language)] ? String(body.language) : null;
    const level = door === 'learn' && LEVELS.includes(String(body.level)) ? String(body.level) : null;
    if (door === 'learn' && (!language || !level)) return json({ error: 'Choose a language and level', status: 'bad_room' }, 400);
    const sizes = door === 'learn' ? [...SIZES, CAPACITY.learn] : SIZES;
    const capacity = sizes.includes(Number(body.capacity)) ? Number(body.capacity) : CAPACITY[door];
    const isPrivate = body.private === true;
    if (when.kind === 'once') {
      const { count } = await admin
        .from('scheduled_rooms')
        .select('id', { count: 'exact', head: true })
        .is('group_id', null)
        .eq('created_by', user.id)
        .gte('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
      if ((count ?? 0) >= 5) return json({ error: 'You’ve scheduled a few rooms already today', status: 'too_many' }, 429);
      const { data: made, error } = await admin
        .from('scheduled_rooms')
        .insert({ door, title, topic, language, level, capacity, starts_at: when.startsAt, private: isPrivate, created_by: user.id })
        .select('id, starts_at')
        .single();
      if (error || !made) return json({ error: 'Could not schedule the room' }, 500);
      await admin.from('reminders').insert({ user_id: user.id, scheduled_id: made.id });
      return json({ status: 'ok', scheduledId: made.id, startsAt: made.starts_at });
    }
    const { count: groups } = await admin
      .from('groups')
      .select('id', { count: 'exact', head: true })
      .eq('created_by', user.id)
      .is('ended_at', null);
    if ((groups ?? 0) >= 3) return json({ error: 'You already run three weekly groups', status: 'too_many' }, 429);
    const { data: group, error } = await admin
      .from('groups')
      .insert({
        name: title,
        door,
        topic,
        language,
        level,
        capacity,
        days: when.days,
        start_time: when.time,
        time_zone: when.timeZone,
        private: isPrivate,
        created_by: user.id,
      })
      .select('id')
      .single();
    if (error || !group) return json({ error: 'Could not start the group' }, 500);
    await admin.from('group_members').insert({ group_id: group.id, user_id: user.id });
    return json({ status: 'ok', groupId: group.id });
  }

  // Unfinished Find the Impostor rounds are cleared after two hours, even if nobody plays again
  // (the Privacy Policy promises this).
  await admin
    .from('impostor_rounds')
    .delete()
    .lt('created_at', new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString())
    .then(
      () => {},
      () => {},
    );

  // Photos put on the table are deleted 3 hours later, except ones a report points to (the Privacy
  // Policy promises this). The oldest first, a few at a time, so joining stays quick.
  try {
    const { data: expired } = await admin.rpc('expired_table_photos', { p_limit: 50 });
    const paths = ((expired ?? []) as unknown[]).map((row) => (typeof row === 'string' ? row : (row as { expired_table_photos?: string }).expired_table_photos)).filter(
      (path): path is string => typeof path === 'string' && path.length > 0,
    );
    if (paths.length > 0) await admin.storage.from('table').remove(paths);
  } catch {
    // Tried again on the next join.
  }

  const { data: hostRows } = await admin.from('hosts').select('user_id');
  const hosts = new Set((hostRows ?? []).map((h) => h.user_id as string));
  const isHost = hosts.has(user.id);
  const avoid = await avoidList();
  // Rooms a host removed this person from, in the last 3 hours (rooms are reused, so a removal can't
  // last for ever; a few hours covers the room it happened in).
  const { data: removalRows } = await admin
    .from('room_removals')
    .select('room_id, reason, by_host')
    .eq('user_id', user.id)
    .gte('created_at', new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString());
  const removedFrom = new Set((removalRows ?? []).map((r) => r.room_id as string));
  // Every support room is a new one, so there the host counts, not the room: nobody comes straight back in.
  const removedBy = new Map((removalRows ?? []).map((r) => [r.by_host as string, r.reason as string]));
  const removedWhy = new Map((removalRows ?? []).map((r) => [r.room_id as string, r.reason as string]));

  type RoomRow = {
    id: string;
    door: Door;
    mood: Mood | null;
    topic?: string | null;
    title: string | null;
    capacity: number;
    status: string;
    custom?: boolean;
    created_at?: string;
    active_at?: string | null;
    language?: string | null;
    level?: string | null;
    kind?: string;
    private?: boolean;
    created_by?: string | null;
    live_at?: string | null;
    nightly_id?: string | null;
    livekit_room_name: string;
  };
  const ROOM_FIELDS = 'id, nightly_id, door, mood, topic, language, level, title, capacity, status, custom, private, kind, created_by, live_at, created_at, active_at, livekit_room_name';
  // A one-on-one: how long is left (only for the two people in it).
  type Session = { seconds_left: number; paused: boolean; danger: boolean; open: boolean; request_id: string };
  let session = null as Session | null;
  let room: RoomRow | null = null;

  if (action === 'create') {
    // Start something: a Talk or Play room with the person's own title. Never a support room: those
    // only ever open for trained hosts, through the door.
    const door: Door | null = body.door === 'talk' || body.door === 'play' || body.door === 'learn' ? body.door : null;
    const title = cleanTitle(body.title);
    if (!door) return json({ error: 'Rooms you start can be Talk, Play or Learn', status: 'bad_room' }, 400);
    if (!title) return json({ error: 'That title can’t be used', status: 'bad_title' }, 400);
    const topic = door === 'talk' && TOPICS.includes(String(body.topic)) ? String(body.topic) : null;
    const language = door === 'learn' && SUBJECTS[String(body.language)] ? String(body.language) : null;
    const level = door === 'learn' && LEVELS.includes(String(body.level)) ? String(body.level) : null;
    if (door === 'learn' && (!language || !level)) return json({ error: 'Choose a language and level', status: 'bad_room' }, 400);
    const sizes = door === 'learn' ? [...SIZES, CAPACITY.learn] : SIZES;
    const capacity = sizes.includes(Number(body.capacity)) ? Number(body.capacity) : CAPACITY[door];
    // A few rooms an hour is plenty for anyone, and stops one person flooding the lists.
    const { count } = await admin
      .from('rooms')
      .select('id', { count: 'exact', head: true })
      .eq('custom', true)
      .eq('created_by', user.id)
      .gte('created_at', new Date(Date.now() - 60 * 60 * 1000).toISOString());
    if ((count ?? 0) >= 3) return json({ error: 'You’ve started a few rooms already', status: 'too_many' }, 429);
    const id = crypto.randomUUID();
    const { data: created, error } = await admin
      .from('rooms')
      .insert({
        id,
        door,
        mood: null,
        topic,
        language,
        level,
        kind: 'peer',
        title,
        capacity,
        status: 'open',
        custom: true,
        private: body.private === true,
        created_by: user.id,
        livekit_room_name: `circles-${id}`,
      })
      .select(ROOM_FIELDS)
      .single();
    if (error || !created) return json({ error: 'Could not open a room' }, 500);
    room = created as RoomRow;
  } else if (action === 'go_in') {
    // A scheduled room: from 5 minutes before its time, the first person in opens its room, and everyone
    // after joins that same room.
    const { data: s } = await admin
      .from('scheduled_rooms')
      .select('id, group_id, door, title, topic, language, level, capacity, starts_at, private, created_by, room_id, cancelled')
      .eq('id', String(body.scheduledId ?? ''))
      .maybeSingle();
    if (!s || s.cancelled) return json({ error: 'This room has ended', status: 'ended' }, 410);
    // Someone Sammy removed: their rooms don't open.
    const { data: hostBan } = s.created_by
      ? await admin.from('bans').select('until').eq('user_id', s.created_by).maybeSingle()
      : { data: null };
    if (hostBan && (!hostBan.until || Date.parse(hostBan.until as string) > Date.now())) {
      return json({ error: 'This room has ended', status: 'ended' }, 410);
    }
    let nightly = false;
    if (s.group_id) {
      const { data: g } = await admin.from('groups').select('ended_at, nightly').eq('id', s.group_id).maybeSingle();
      if (!g || g.ended_at) return json({ error: 'This room has ended', status: 'ended' }, 410);
      nightly = !!g.nightly;
    }
    // Private ones: only the person who set it, its regulars, people with a reminder for it, and people invited.
    if (s.private && s.created_by !== user.id) {
      const [{ data: member }, { data: reminder }, { data: invited }] = await Promise.all([
        s.group_id
          ? admin.from('group_members').select('user_id').eq('group_id', s.group_id).eq('user_id', user.id).maybeSingle()
          : Promise.resolve({ data: null }),
        admin.from('reminders').select('user_id').eq('scheduled_id', s.id).eq('user_id', user.id).maybeSingle(),
        admin
          .from('invitations')
          .select('id')
          .eq('to_user', user.id)
          .or(s.group_id ? `scheduled_id.eq.${s.id},group_id.eq.${s.group_id}` : `scheduled_id.eq.${s.id}`)
          .limit(1),
      ]);
      if (!member && !reminder && !(invited && invited.length > 0)) return json({ error: 'This room has ended', status: 'ended' }, 410);
    }
    if (avoid.has(s.created_by as string)) return json({ error: 'This room has ended', status: 'ended' }, 410);
    const window = goInWindow(s.starts_at as string);
    if (window === 'not_yet') return json({ error: 'Not open yet', status: 'not_yet', startsAt: s.starts_at }, 409);
    if (window === 'ended') return json({ error: 'This room has ended', status: 'ended' }, 410);

    if (nightly) {
      // The nightly hour: as many rooms as it takes. The database picks, one person at a time, so a rush at
      // 9 pm fills one room before the next opens and nobody is left on their own (nightly_room).
      const { data: open } = await admin.from('rooms').select('id, livekit_room_name').eq('nightly_id', s.id).eq('status', 'open');
      const people = await peopleOrNone((open ?? []).map((r) => r.livekit_room_name as string));
      const { data: id, error } = await admin.rpc('nightly_room', {
        p_scheduled: s.id,
        p_user: user.id,
        p_here: Object.fromEntries((open ?? []).map((r) => [r.id, people.get(r.livekit_room_name as string) ?? []])),
        p_avoid: [...avoid],
        p_removed: [...removedFrom],
      });
      const { data } = error ? { data: null } : await admin.from('rooms').select(ROOM_FIELDS).eq('id', id as string).maybeSingle();
      if (!data) return json({ error: 'Could not open a room' }, 500);
      room = data as RoomRow;
    } else if (s.room_id) {
      const { data } = await admin.from('rooms').select(ROOM_FIELDS).eq('id', s.room_id).maybeSingle();
      if (data && data.status === 'open') room = data as RoomRow;
    }
    if (!room) {
      const id = crypto.randomUUID();
      const { data: created, error } = await admin
        .from('rooms')
        .insert({
          id,
          door: s.door,
          mood: null,
          topic: s.topic,
          language: s.language,
          level: s.level,
          kind: 'peer',
          title: s.title,
          capacity: s.capacity,
          status: 'open',
          custom: true,
          private: s.private,
          created_by: s.created_by,
          livekit_room_name: `circles-${id}`,
        })
        .select(ROOM_FIELDS)
        .single();
      if (error || !created) return json({ error: 'Could not open a room' }, 500);
      // Two people at the same moment: only one room wins, and the other is closed straight away.
      const { data: claimed } = await admin
        .from('scheduled_rooms')
        .update({ room_id: id })
        .eq('id', s.id)
        .or(s.room_id ? `room_id.is.null,room_id.eq.${s.room_id}` : 'room_id.is.null')
        .select('room_id');
      if (claimed && claimed.length > 0) {
        room = created as RoomRow;
      } else {
        await admin.from('rooms').update({ status: 'closed' }).eq('id', id);
        const { data: again } = await admin.from('scheduled_rooms').select('room_id').eq('id', s.id).maybeSingle();
        const { data: winner } = again?.room_id
          ? await admin.from('rooms').select(ROOM_FIELDS).eq('id', again.room_id).maybeSingle()
          : { data: null };
        if (!winner) return json({ error: 'Could not open a room' }, 500);
        room = winner as RoomRow;
      }
    }
    if (removedFrom.has(room.id)) {
      return json({ error: "You can't rejoin this room", status: 'removed', reason: removedWhy.get(room.id) ?? null }, 403);
    }
    const people = (await peopleOrNone([room.livekit_room_name])).get(room.livekit_room_name) ?? [];
    const others = people.filter((p: string) => p !== user.id);
    if (others.length >= room.capacity) return json({ error: 'This room is full' }, 409);
    if (others.some((p: string) => avoid.has(p))) return json({ error: 'This room is full' }, 409);
  } else if (action === 'join') {
    const { data } = await admin
      .from('rooms')
      .select(ROOM_FIELDS)
      .eq('id', String(body.roomId ?? ''))
      .maybeSingle();
    // Support rooms are only ever reached through the "Need someone to talk to" door: its list of live
    // rooms (a hosted, listed room), or a one-on-one, which only its two people can enter, until its
    // time is up. Anything else looks like a room that has ended (CLAUDE.md, Never list).
    if (!data || data.status !== 'open') return json({ error: 'This room has ended', status: 'ended' }, 410);
    if (data.kind === 'one_on_one') {
      const { data: mine } = await admin
        .from('one_on_one_requests')
        .select('id')
        .eq('room_id', data.id)
        .eq('status', 'accepted')
        .or(`user_id.eq.${user.id},host_id.eq.${user.id}`)
        .maybeSingle();
      if (mine) {
        const there = (await peopleOrNone([data.livekit_room_name as string])).get(data.livekit_room_name as string) ?? [];
        const both = there.some((p) => p !== user.id) ? 2 : 1;
        const { data: rows } = await admin.rpc('sync_one_on_one', { p_room: data.id, p_here: both });
        session = (rows as Session[] | null)?.[0] ?? null;
      }
      if (!session?.open) return json({ error: 'This room has ended', status: 'ended' }, 410);
    } else if (data.door === 'support' && !isHost && (data.kind !== 'hosted' || data.private)) {
      return json({ error: 'This room has ended', status: 'ended' }, 410);
    }
    room = data as RoomRow;
    if (removedFrom.has(room.id)) {
      return json({ error: "You can't rejoin this room", status: 'removed', reason: removedWhy.get(room.id) ?? null }, 403);
    }
    const people = (await peopleOrNone([room.livekit_room_name])).get(room.livekit_room_name) ?? [];
    if (!livekitDown && customRoomEnded(room, people.length)) {
      await admin.from('rooms').update({ status: 'closed' }).eq('id', room.id);
      return json({ error: 'This room has ended', status: 'ended' }, 410);
    }
    const others = people.filter((p: string) => p !== user.id);
    if (others.length >= room.capacity) return json({ error: 'This room is full' }, 409);
    if (others.some((p: string) => avoid.has(p))) return json({ error: 'This room is full' }, 409);
    const removedHere = room.door === 'support' ? others.find((p: string) => removedBy.has(p)) : undefined;
    if (removedHere) return json({ error: "You can't rejoin this room", status: 'removed', reason: removedBy.get(removedHere) ?? null }, 403);
    if (room.door === 'support' && room.kind !== 'one_on_one' && !isHost && !others.some((p: string) => hosts.has(p))) {
      return json({ error: 'No host here right now', status: 'no_host' }, 409);
    }
  } else {
    const door = DOORS.includes(body.door as Door) ? (body.door as Door) : 'talk';
    const mood = door === 'talk' && MOODS.includes(body.mood as Mood) ? (body.mood as Mood) : null;
    const language = door === 'learn' && SUBJECTS[String(body.language)] ? String(body.language) : null;
    const level = door === 'learn' && LEVELS.includes(String(body.level)) ? String(body.level) : null;
    if (door === 'learn' && (!language || !level)) return json({ error: 'Choose a language and level' }, 400);
    const { data: rows } = await admin
      .from('rooms')
      .select(ROOM_FIELDS)
      .eq('status', 'open')
      .eq('private', false)
      .eq('door', door);
    const all = (rows ?? []) as RoomRow[];
    const people = await peopleOrNone(all.map((r) => r.livekit_room_name));
    await trackCustomRooms(all, people);
    const candidates: Candidate[] = all.map((r) => ({
      id: r.id,
      door: r.door,
      mood: r.mood,
      capacity: r.capacity,
      people: people.get(r.livekit_room_name) ?? [],
      custom: !!r.custom,
      language: r.language ?? null,
      level: r.level ?? null,
    }));
    const picked = pickRoom(candidates, {
      door,
      mood,
      me: user.id,
      avoid: door === 'support' ? new Set([...avoid, ...removedBy.keys()]) : avoid,
      hosts,
      excludeRoomId: typeof body.excludeRoomId === 'string' ? body.excludeRoomId : undefined,
      removedFrom,
      language,
      level,
    });

    if (picked) {
      room = all.find((r) => r.id === picked.id) ?? null;
    } else if (door === 'support' && !isHost) {
      // Never an unhosted support room. The app shows the help options and when to come back.
      return json({ status: 'no_host' });
    } else {
      // Reuse an empty room of the same kind before opening a new one.
      const newMood: Mood | null = door === 'talk' ? (mood ?? 'chat') : null;
      // Not for support: each time a host opens one it's a new room, with its own start and its own count.
      const empty = door === 'support' ? undefined : candidates.find(
        (c) =>
          c.people.length === 0 &&
          !c.custom &&
          !removedFrom.has(c.id) &&
          c.id !== body.excludeRoomId &&
          (c.mood ?? (door === 'talk' ? 'chat' : null)) === newMood &&
          (door !== 'learn' || (c.language === language && c.level === level)),
      );
      // The support rooms from before, with nobody left in them, are over.
      if (door === 'support' && !livekitDown) {
        const over = candidates.filter((c) => c.people.length === 0).map((c) => c.id);
        if (over.length > 0) await admin.from('rooms').update({ status: 'closed' }).in('id', over);
      }
      if (empty) {
        room = all.find((r) => r.id === empty.id) ?? null;
      } else {
        const id = crypto.randomUUID();
        const { data: created, error } = await admin
          .from('rooms')
          .insert({
            id,
            door,
            mood: newMood,
            language,
            level,
            kind: door === 'support' ? 'hosted' : 'peer',
            title: door === 'learn' && language ? learnTitle(language) : roomTitle(door, newMood),
            capacity: CAPACITY[door],
            status: 'open',
            created_by: user.id,
            livekit_room_name: `circles-${id}`,
          })
          .select(ROOM_FIELDS)
          .single();
        if (error || !created) return json({ error: 'Could not open a room' }, 500);
        room = created as RoomRow;
      }
    }
  }

  if (!room) return json({ error: 'Could not find a room' }, 500);
  if (room.custom) await admin.from('rooms').update({ active_at: new Date().toISOString(), emptied_at: null }).eq('id', room.id);

  // A support room with a host that reaches 3 people counts as a room hosted, once per room and day
  // (support_host_sessions; one-on-one unlocks at 5 for trained listeners).
  // From then on the room has started: it may finish even when people go (src/rooms/phase.ts).
  let started = false;
  if (room.door === 'support' && room.kind === 'hosted') {
    const here = (await peopleOrNone([room.livekit_room_name])).get(room.livekit_room_name) ?? [];
    const everyone = [...new Set([...here, user.id])];
    const hostsHere = everyone.filter((p) => hosts.has(p));
    started = !!room.live_at && everyone.length >= 2;
    if (everyone.length >= 3 && hostsHere.length > 0) {
      started = true;
      if (!room.live_at) await admin.from('rooms').update({ live_at: new Date().toISOString() }).eq('id', room.id);
      await admin
        .from('support_host_sessions')
        .upsert(hostsHere.map((h) => ({ host_id: h, room_id: room!.id })), { onConflict: 'host_id,room_id,on_day', ignoreDuplicates: true })
        .then(() => {}, () => {});
    }
  }

  // A host going into a support room: everyone who asked "Notify me when a host is on" gets one alert,
  // then the list is cleared. The words never say "support": lock screens can be seen by others.
  if (isHost && room.door === 'support' && room.kind === 'hosted') {
    const notify = async () => {
      const { data: waiting } = await admin.from('support_notify').select('user_id');
      const ids = (waiting ?? []).map((w) => w.user_id as string).filter((id) => id !== user.id);
      if (ids.length === 0) return;
      await admin.from('support_notify').delete().in('user_id', ids);
      await sendAlerts(ids, 'A room you asked about is open now.', { kind: 'support_open' });
    };
    await inBackground(notify());
  }

  // "Tell me when someone's here": people who found nobody get one alert when someone goes into an open room
  // behind that door. Never about invite-only rooms, never to people blocked either way.
  if (room.door !== 'support' && !room.private) {
    const door = room.door;
    await inBackground(
      (async () => {
        const { data: waiting } = await admin
          .from('people_notify')
          .select('user_id')
          .eq('door', door)
          .gte('created_at', new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString())
          .limit(50);
        const ids = (waiting ?? []).map((w) => w.user_id as string);
        // In a room already: nothing to wait for any more.
        if (ids.includes(user.id)) await admin.from('people_notify').delete().eq('user_id', user.id).eq('door', door);
        const tell = ids.filter((id) => id !== user.id && !avoid.has(id));
        if (tell.length === 0) return;
        await admin.from('people_notify').delete().eq('door', door).in('user_id', tell);
        const where = door === 'play' ? 'a game room' : door === 'learn' ? 'a Learn room' : 'a Talk room';
        await sendAlerts(tell, `Someone is in ${where} now. Come and say hello.`, { kind: 'people_here' });
      })(),
    );
  }

  // In the nightly hour the app keeps someone's room open while they wait, so it needs to know the start.
  const { data: night } = room.nightly_id
    ? await admin.from('scheduled_rooms').select('starts_at').eq('id', room.nightly_id).maybeSingle()
    : { data: null };
  // The ticket only lets this person into this one room, for ten minutes. The nickname is the only name in it.
  const token = new AccessToken(apiKey, apiSecret, {
    identity: user.id,
    name: nickname,
    // Short: a ticket is only needed to get in (LiveKit renews it while you stay), so a removed person
    // can't use an old one to come back.
    ttl: '10m',
    // host: a trained host, in support rooms only. starter: whoever started this room, who looks after it.
    metadata: JSON.stringify({ host: isHost && room.door === 'support', starter: !!room.custom && room.created_by === user.id }),
  });
  token.addGrant({
    room: room.livekit_room_name,
    roomJoin: true,
    canPublish: true,
    // Voice everywhere; a shared screen too, except in support rooms. Never a camera.
    canPublishSources: room.door === 'support' ? [TrackSource.MICROPHONE] : [TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE],
    canSubscribe: true,
    // Room chat travels over LiveKit between the people in the room only, with the sender set by
    // LiveKit (it can't be faked) and nothing stored.
    canPublishData: true,
    // No canUpdateOwnMetadata: names, the host flag and raised hands are only ever set by this server,
    // so nobody can rename themselves or pretend to be a trained host.
  });

  return json({
    status: 'ok',
    token: await token.toJwt(),
    url: livekitUrl,
    roomName: room.livekit_room_name,
    room: {
      id: room.id,
      door: room.door,
      mood: room.mood,
      topic: room.topic ?? null,
      language: room.language ?? null,
      level: room.level ?? null,
      title: room.title ?? roomTitle(room.door, room.mood),
      capacity: room.capacity,
      oneOnOne: room.kind === 'one_on_one',
      endsAt: session ? new Date(Date.now() + session.seconds_left * 1000).toISOString() : null,
      sessionId: session?.request_id ?? null,
      started,
      nightlyId: room.nightly_id ?? null,
      nightlyAt: night?.starts_at ?? null,
    },
    isHost,
  });
});
