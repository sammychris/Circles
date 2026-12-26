import { ACTS, afterAct, errorCode, photoPaths, roomsForPage } from '../supabase/functions/admin/rules';

const ada = '11111111-1111-4111-8111-111111111111';

describe('what the admin server does after the database', () => {
  it('takes a paused person out of their room, and tells the people who booked them', () => {
    expect(afterAct('admin_act', { p_act: 'pause' }, { member: ada, kick: true, note_to: [], booked: ['b'] })).toEqual({ takeOut: ada, takeOutOf: null, endRoom: null, note: [], booked: ['b'] });
  });
  it('a warning rings their phone and leaves them where they are', () => {
    expect(afterAct('admin_act', { p_act: 'warn' }, { member: ada, kick: false, note_to: [ada] })).toMatchObject({ takeOut: null, note: [ada] });
  });
  it('ends the room, or takes one person out of it', () => {
    expect(afterAct('admin_room_act', { p_act: 'end' }, { name: 'v' })).toMatchObject({ endRoom: 'v', takeOutOf: null });
    expect(afterAct('admin_room_act', { p_act: 'remove' }, { name: 'v', member: ada })).toMatchObject({ endRoom: null, takeOutOf: { room: 'v', person: ada } });
  });
  it('only runs the functions on its list', () => {
    expect(ACTS).not.toContain('admin_team_save');
    expect(ACTS.every((a) => a.startsWith('admin_'))).toBe(true);
  });
  it("passes on the database's short words and nothing else", () => {
    expect(errorCode('need_note')).toBe('need_note');
    expect(errorCode('P0001: already_done')).toBe('already_done');
    expect(errorCode('relation "public.reports" does not exist')).toBe('failed');
  });
  it("finds a report's photos, only from its own room", () => {
    const said = `On the table, 2 photos by Ada: ${ada}/room-1/abc-0.jpg, ${ada}/room-1/abc-1.jpg and ${ada}/room-2/abc-1.jpg`;
    expect(photoPaths(said, 'room-1')).toEqual([`${ada}/room-1/abc-0.jpg`, `${ada}/room-1/abc-1.jpg`]);
    expect(photoPaths(said, null)).toEqual([]);
    expect(photoPaths(null, 'room-1')).toEqual([]);
  });
  it('lists rooms with danger first, and never their voice names', () => {
    const f = (id: string, more = {}) => ({ id, name: `v-${id}`, door: 'talk', kind: 'peer', title: id, private: false, case: false, danger: false, ...more });
    const list = roomsForPage([{ name: 'v-a', here: 5 }, { name: 'v-b', here: 1 }, { name: 'v-c', here: 2 }], [f('a'), f('b', { danger: true }), f('c', { door: 'support' })], new Set(['v-c']));
    expect(list.map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(JSON.stringify(list)).not.toContain('v-');
  });
});
