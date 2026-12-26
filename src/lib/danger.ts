import { Linking } from 'react-native';
import { supabase } from './supabase';
import { call } from '../rooms/api';
import { attachPrivate } from './privateChat';

// The danger button (docs/BUILD_NOTES.md part 24). Pressing it alerts the Circles team straight away and
// opens the danger page (components/DangerSheet.tsx).

export type DangerPerson = { id: string; nickname: string };

export type Danger = {
  room: { id: string; oneOnOne: boolean } | null;
  // Who may be in danger. Null: the person who pressed.
  atRisk: DangerPerson | null;
  // Who the danger comes from, when they were tapped.
  threat: DangerPerson | null;
  // Everyone else in the room, to pick from when nobody was tapped.
  others: DangerPerson[];
  // What they wrote in a report, and what was on the table.
  details?: string;
  evidence?: string | null;
  // Pressed from a private chat: its messages go with the report (the one tapped, or the latest).
  privateChat?: { messageId: string | null };
  // A host pressed it for someone in their room (atRisk).
  forGuest?: boolean;
  // And the help page was sent to that person's phone.
  helpOpened?: boolean;
  // Getting away from someone right now: you leave the room, or (a trained host) they are taken out, or
  // the host leaves when they can't be. Says which it was. Null when you aren't in a room with them.
  separate: ((from: DangerPerson) => Promise<'left' | 'removed'>) | null;
  // Which of the two it will be, to say so before it's pressed.
  canRemove?: boolean;
};

// alerted: a phone's alert was accepted for sending. trying: it will be sent again.
export type DangerState = { alerted: boolean; seen: boolean; trying: boolean };

// Nothing on the danger page may hang on a weak network.
export function within<T>(work: PromiseLike<T>, ms = 12_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Took too long')), ms);
    work.then(resolve, reject).then(() => clearTimeout(timer));
  });
}

export async function raiseDanger(d: Danger): Promise<{ id: string; alerted: boolean; trying: boolean }> {
  const raised = await within(call<{ id: string; alerted: boolean; trying: boolean }>({
    action: 'danger',
    roomId: d.room?.id ?? null,
    atRiskId: d.atRisk?.id ?? null,
    threatId: d.threat?.id ?? null,
    details: d.details ?? '',
  }));
  if (d.evidence && d.room) {
    void supabase.rpc('add_report_evidence', { p_room: d.room.id, p_evidence: d.evidence }).then(
      () => {},
      () => {},
    );
  }
  const about = d.threat ?? d.atRisk;
  if (d.privateChat && about) void attachPrivate(about.id, d.privateChat.messageId).catch(() => {});
  keepTrying(raised.id);
  return raised;
}

// The team's phones ring again every minute until someone looks (the server stops after 5 times), even if
// the danger page was closed.
const TRY_MS = 30_000;
const TRY_FOR_MS = 6 * 60_000;
function keepTrying(id: string) {
  const until = Date.now() + TRY_FOR_MS;
  const timer = setInterval(() => {
    if (Date.now() > until) return clearInterval(timer);
    void dangerState(id)
      .then((s) => s.seen && clearInterval(timer))
      .catch(() => {});
  }, TRY_MS);
}

export async function dangerState(id: string): Promise<DangerState> {
  return call<DangerState>({ action: 'danger_status', id });
}

export async function dangerFrom(id: string, threatId: string): Promise<void> {
  await call({ action: 'danger_update', id, threatId });
}

export async function dangerMistake(id: string): Promise<void> {
  await call({ action: 'danger_update', id, mistake: true });
}

// Opens the phone's own dialler with the number in it. The person still presses call there.
export function dial(number: string) {
  void Linking.openURL(`tel:${number.replace(/[^\d+]/g, '')}`).catch(() => {});
}

// --- the Circles team's side ---

export type TeamAlert = {
  id: string;
  at: Date;
  presser: string | null;
  worriedAbout: string | null;
  threat: string | null;
  blocked: boolean;
  room: string | null;
  door: string | null;
  seen: boolean;
  mistake: boolean;
  done: boolean;
};

type Row = {
  id: string;
  created_at: string;
  seen_at: string | null;
  mistake_at: string | null;
  done_at: string | null;
  presser: string | null;
  worried_about: string | null;
  threat: string | null;
  blocked: boolean;
  room: string | null;
  door: string | null;
};

// Null for everyone who isn't on the Circles team.
export async function teamAlerts(): Promise<TeamAlert[] | null> {
  const { data, error } = await supabase.rpc('team_alerts');
  if (error) throw error;
  if (!Array.isArray(data)) return null;
  return (data as Row[]).map((r) => ({
    id: r.id,
    at: new Date(r.created_at),
    presser: r.presser,
    worriedAbout: r.worried_about,
    threat: r.threat,
    blocked: r.blocked,
    room: r.room,
    door: r.door,
    seen: !!r.seen_at,
    mistake: !!r.mistake_at,
    done: !!r.done_at,
  }));
}

export async function markTeamAlerts(ids: string[], done: boolean): Promise<void> {
  const { error } = await supabase.rpc('team_alert_mark', { p_ids: ids, p_done: done });
  if (error) throw error;
}

// How many of your own phones took a test alert.
export async function testTeamAlert(): Promise<number> {
  return (await call<{ phones: number }>({ action: 'danger_test' })).phones;
}

// What happened, in one line for the team's list.
export function alertWords(a: Pick<TeamAlert, 'presser' | 'worriedAbout' | 'threat' | 'blocked'>): string {
  const who = a.presser ?? 'Someone who has left Circles';
  const from = a.threat ? ` The danger is ${a.threat}${a.blocked ? ', now blocked' : ''}.` : '';
  if (a.worriedAbout && a.worriedAbout !== a.threat) return `${who} is worried about ${a.worriedAbout}.${from}`;
  return `${who} pressed danger.${from}`;
}
