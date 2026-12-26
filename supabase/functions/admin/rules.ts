// The parts of the admin server that are only rules, so __tests__/admin-server.test.ts can check them.

// The database functions the page may run through 'do'. Each checks for itself who may use it.
export const ACTS = ['admin_act', 'admin_undo', 'admin_review', 'admin_host_one_on_one', 'admin_answer_appeal', 'admin_answer_message', 'admin_room_act', 'admin_take_down'];

export type ActResult = { member?: string | null; kick?: boolean; note_to?: string[]; booked?: string[]; name?: string };
export type LiveRoom = { name: string; here: number };
export type RoomFacts = { id: string; name: string; door: string; kind: string; title: string | null; private: boolean; case: boolean; danger: boolean; [k: string]: unknown };

// What's left to do once the database has done its part.
export function afterAct(fn: string, args: Record<string, unknown>, r: ActResult) {
  const room = fn === 'admin_room_act' && r.name ? r.name : null;
  return {
    takeOut: r.kick && r.member ? r.member : null,
    takeOutOf: room && args.p_act === 'remove' && r.member ? { room, person: r.member } : null,
    endRoom: room && args.p_act === 'end' ? room : null,
    note: r.note_to ?? [],
    booked: r.booked ?? [],
  };
}

// The database's own short words for what went wrong. Anything else stays on the server.
const CODES = ['not_admin', 'need_code', 'not_allowed', 'not_found', 'about_you', 'already_done', 'taken', 'need_note', 'need_rule', 'bad_time', 'bad_act', 'person_gone', 'on_the_team',
  'closed_already', 'not_host', 'at_risk', 'not_done', 'undone_already', 'cannot_undo', 'check_licence', 'paused', 'changed_since', 'room_is_private', 'is_owner', 'is_member', 'bad_name', 'no_such_nickname', 'voice_down'];
export function errorCode(message: string): string {
  return CODES.find((c) => new RegExp(`(^|[^a-z_])${c}($|[^a-z_])`).test(message)) ?? 'failed';
}

// "On the table, 2 photos by Ada: <person>/<room>/<name>.jpg, …" (describeItem in src/table/model.ts).
// The words come from the person who reported, so only photos from the report's own room count.
export function photoPaths(evidence: string | null | undefined, room: string | null | undefined): string[] {
  const found = (evidence ?? '').match(/[0-9a-f]{8}-[0-9a-f-]{27}\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.jpg/g) ?? [];
  return [...new Set(found)].filter((p) => p.split('/')[1] === room).slice(0, 20);
}

// Danger first, then a report, then support rooms without a host, then the fullest.
export function roomsForPage(live: LiveRoom[], facts: RoomFacts[], noHost: Set<string>) {
  const here = new Map(live.map((r) => [r.name, r.here]));
  return facts
    .map(({ name, ...f }) => ({ ...f, here: here.get(name) ?? 0, noHost: noHost.has(name) }))
    .sort((a, b) => Number(b.danger) - Number(a.danger) || Number(b.case) - Number(a.case) || Number(b.noHost) - Number(a.noHost) || b.here - a.here);
}
