import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() } }));
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: jest.fn(), functions: { invoke: jest.fn() } } }));
import { supabase } from '../src/lib/supabase';
import { PRIVACY } from '../src/content/legal';
import {
  PRIVATE_DAYS,
  PRIVATE_MAX,
  PROBLEM_WORDS,
  cleanPrivate,
  dayWords,
  lastWords,
  mergeMessages,
  messageKey,
  myPrivateChats,
  reportPrivate,
  runs,
  sendPrivate,
  type PrivateMessage,
} from '../src/lib/privateChat';

const rpc = supabase.rpc as jest.Mock;
const invoke = supabase.functions.invoke as jest.Mock;
const sql = readFileSync(join(__dirname, '..', 'supabase', 'migrations', '20261025000000_private_messages.sql'), 'utf8');
const server = readFileSync(join(__dirname, '..', 'supabase', 'functions', 'livekit-token', 'index.ts'), 'utf8');
const m = (no: number, mine: boolean, at: string, text: string | null = `m${no}`): PrivateMessage => ({ id: `id${no}`, no, mine, text, at: new Date(at) });
const sent = { id: 'a', no: 3, at: '2026-12-25T10:00:00Z' };

beforeEach(() => {
  rpc.mockReset();
  invoke.mockReset().mockResolvedValue({ data: {}, error: null });
});

describe('private messages', () => {
  it('says the same length and the same days as the database', () => {
    expect(sql).toContain(`between 1 and ${PRIVATE_MAX}`);
    expect(sql).toContain(`interval '${PRIVATE_DAYS} days'`);
    expect(JSON.stringify(PRIVACY)).toContain(`${PRIVATE_DAYS} days`);
    expect(Array.from(cleanPrivate('😄'.repeat(900)))).toHaveLength(PRIVATE_MAX);
  });

  it('writes to a friend straight to the database, and only asks for an alert after it has gone', async () => {
    rpc.mockResolvedValue({ data: sent, error: null });
    expect(await sendPrivate('bayo', ' hi ', 'k', null)).toMatchObject({ id: 'a', no: 3, mine: true, text: 'hi' });
    expect(rpc).toHaveBeenCalledWith('send_private_message', { p_to: 'bayo', p_text: 'hi', p_key: 'k' });
    // The words never go along with the alert.
    expect(JSON.stringify(invoke.mock.calls)).not.toContain('hi"');
    expect(invoke.mock.calls[0][1].body).toEqual({ action: 'message_alert', to: 'bayo' });
  });

  it('writes to anyone else through the room server', async () => {
    invoke.mockResolvedValue({ data: sent, error: null });
    await sendPrivate('chi', 'hi', 'k', 'room1');
    expect(rpc).not.toHaveBeenCalled();
    expect(invoke.mock.calls[0][1].body).toEqual({ action: 'room_message', roomId: 'room1', to: 'chi', text: 'hi', key: 'k' });
    invoke.mockResolvedValue({ data: { code: 'left' }, error: null });
    expect(await sendPrivate('chi', 'hi', 'k', 'room1')).toBe('left');
  });

  it('puts every refusal in plain words, and none of them says why it is them', async () => {
    for (const code of ['closed', 'too_fast', 'too_many', 'wait_for_answer', 'paused'] as const) {
      rpc.mockResolvedValue({ data: null, error: { message: code } });
      expect(await sendPrivate('bayo', 'hi', 'k', null)).toBe(code);
    }
    rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } });
    expect(await sendPrivate('bayo', 'hi', 'k', null)).toBe('offline');
    expect(PROBLEM_WORDS.closed('Femi')).not.toMatch(/block|save|friend|removed/i);
    expect(await sendPrivate('bayo', ' \u200b ', 'k', null)).toBe('empty');
  });

  it('stays hidden while the live database does not have it', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'no function' } });
    expect(await myPrivateChats()).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } });
    await expect(myPrivateChats()).rejects.toBeTruthy();
  });

  it('still sends a report when there are no messages left to send with it', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'not_found' } }).mockResolvedValueOnce({ data: 'sent', error: null });
    expect(await reportPrivate({ id: 'f', nickname: 'Femi' }, null, 'hate', '')).toBe('sent');
    expect(rpc.mock.calls[1][0]).toBe('submit_report');
  });

  it('puts news in the right place, once, and shows a take-back', () => {
    const have = [m(1, true, '2026-12-25T10:00:00'), m(2, false, '2026-12-25T10:01:00')];
    const after = mergeMessages(have, [m(4, true, '2026-12-25T10:03:00'), m(3, false, '2026-12-25T10:02:00'), m(2, false, '2026-12-25T10:01:00', null)]);
    expect(after.map((x) => [x.no, x.text])).toEqual([[1, 'm1'], [2, null], [3, 'm3'], [4, 'm4']]);
    expect(mergeMessages(have, [])).toBe(have);
  });

  it('says the day once and the time under the last of a run', () => {
    const list = [m(1, true, '2026-12-24T22:00:00'), m(2, true, '2026-12-25T10:00:00'), m(3, true, '2026-12-25T10:01:00'), m(4, false, '2026-12-25T10:02:00'), m(5, false, '2026-12-25T10:30:00')];
    expect(runs(list).map((r) => [r.newDay, r.endsRun])).toEqual([[true, true], [true, false], [false, true], [false, true], [false, true]]);
    const now = new Date('2026-12-25T12:00:00');
    expect(['2026-12-25T01:00:00', '2026-12-24T23:00:00', '2026-12-20T10:00:00', '2026-12-01T10:00:00'].map((d) => dayWords(new Date(d), now))).toEqual(['Today', 'Yesterday', 'Sunday', 'Tue 1 Dec']);
  });

  it('says who wrote last', () => {
    const c = { person: { id: 'f', nickname: 'Femi' }, lastText: 'see\nyou', lastMine: false };
    expect([lastWords(c), lastWords({ ...c, lastMine: true }), lastWords({ ...c, lastText: null })]).toEqual(['see you', 'You: see you', 'Femi took a message back']);
  });

  it('makes a new key for every message', () => {
    const keys = new Set(Array.from({ length: 200 }, messageKey));
    expect(keys.size).toBe(200);
    keys.forEach((k) => expect(k).toMatch(/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/));
  });

  it('the alert never carries the words, and the room server checks that both are in the room', () => {
    const alert = server.slice(server.indexOf("if (action === 'message_alert')"), server.indexOf('// Invite people to the room'));
    expect(alert).toContain('sent you a message');
    expect(alert).not.toContain('body.text');
    const room = server.slice(server.indexOf("if (action === 'room_message')"), server.indexOf("if (action === 'message_alert')"));
    expect(room.indexOf('here.includes(user.id)')).toBeGreaterThan(0);
    expect(room.indexOf('here.includes(user.id)')).toBeLessThan(room.indexOf('send_room_message'));
  });
});
