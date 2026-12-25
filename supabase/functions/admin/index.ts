// The Circles admin server, for the admin page only (admin/, docs/ADMIN.md). The database decides who may do
// what (supabase/migrations/20261101*); this does the parts a database can't: the voice rooms, alerts on
// phones, table photos in a report, and making an admin's account.
//   { action: 'do', fn, args }                      one of ACTS: runs it as the admin, then takes the person out of
//                                                   their room and tells the people who need telling
//   { action: 'rooms' }                             the rooms with people in them, and how many
//   { action: 'room', roomId }                      who is in one room, where the team may see that
//   { action: 'photos', reportId }                  the table photos in a report, for ten minutes
//   { action: 'team_add', email, name, can, member }  the owner: a new admin, and a code for their first sign-in
//   { action: 'team_code', id }                     the owner: a new sign-in code for someone who can't get in
//   { action: 'team_reset', id }                    the owner: forgets their second step (a lost phone)
// Secrets: the same as the room server's: LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { RoomServiceClient } from 'npm:livekit-server-sdk@2';
import { ACTS, afterAct, errorCode, photoPaths, roomsForPage, type ActResult, type LiveRoom, type RoomFacts } from './rules.ts';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return json({ error: 'bad_request' }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  const url = Deno.env.get('SUPABASE_URL')!;
  const server = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  // Everything an admin does goes to the database as them, so it checks who they are and what they may do.
  const them = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  });
  const ask = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
    const { data, error } = await them.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as T;
  };

  const voice = () => {
    const [key, secret, at] = ['LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'LIVEKIT_URL'].map((k) => Deno.env.get(k));
    if (!key || !secret || !at) throw new Error('voice_down');
    return new RoomServiceClient(at.replace(/^wss:/, 'https:'), key, secret);
  };

  // An alert on the lock screen, which others can see: it never says what it's about.
  async function ring(ids: string[], text: string, data: Record<string, unknown>): Promise<void> {
    if (ids.length === 0) return;
    const { data: rows } = await server.from('push_tokens').select('token').in('user_id', ids);
    const messages = (rows ?? []).map((r) => ({ to: r.token as string, title: 'Circles', body: text, data, sound: 'default', channelId: 'invitations', priority: 'high' }));
    for (let i = 0; i < messages.length; i += 100) {
      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(messages.slice(i, i + 100)),
        signal: AbortSignal.timeout(5000),
      });
    }
  }

  // Out of every room they're in. A paused person can't get a new voice ticket, so they stay out.
  async function takeOut(person: string): Promise<boolean> {
    const service = voice();
    const live = (await service.listRooms()).filter((r) => r.numParticipants > 0).map((r) => r.name);
    let sure = true;
    for (let i = 0; i < live.length; i += 25) {
      await Promise.all(
        live.slice(i, i + 25).map(async (name) => {
          const here = await service.listParticipants(name).catch(() => null);
          if (!here) sure = false;
          else if (here.some((p) => p.identity === person)) await service.removeParticipant(name, person).catch(() => (sure = false));
        }),
      );
    }
    return sure;
  }

  try {
    if (body.action === 'do') {
      const fn = String(body.fn ?? '');
      if (!ACTS.includes(fn)) return json({ error: 'bad_request' }, 400);
      const args = (body.args ?? {}) as Record<string, unknown>;
      const result = (await ask<ActResult | null>(fn, args)) ?? {};
      const after = afterAct(fn, args, result);
      // It's done and written down by now. What follows can fail without undoing it, and then the page says so.
      const missed: string[] = [];
      const attempt = async (what: string, work: () => Promise<unknown>) => {
        try {
          if ((await work()) === false) missed.push(what);
        } catch {
          missed.push(what);
        }
      };
      await Promise.all([
        after.takeOut ? attempt('room', () => takeOut(after.takeOut!)) : null,
        after.takeOutOf ? attempt('room', () => voice().removeParticipant(after.takeOutOf!.room, after.takeOutOf!.person)) : null,
        after.endRoom ? attempt('room', () => voice().deleteRoom(after.endRoom!)) : null,
        after.note.length > 0 ? attempt('alert', () => ring(after.note, 'You have a message from the Circles team.', { kind: 'invitation', about: 'team' })) : null,
        after.booked.length > 0 ? attempt('alert', () => ring(after.booked, 'A time you booked was cancelled. You can choose another.', { kind: 'booking_cancelled' })) : null,
      ]);
      return json({ ok: true, missed: [...new Set(missed)] });
    }

    if (body.action === 'rooms') {
      // Checked first, so nobody else learns anything from how long this takes.
      await ask('admin_rooms', { p_names: [] });
      const service = voice();
      const live: LiveRoom[] = (await service.listRooms().catch(() => { throw new Error('voice_down'); }))
        .filter((r) => r.numParticipants > 0)
        .map((r) => ({ name: r.name, here: r.numParticipants }));
      const facts: RoomFacts[] = [];
      for (let i = 0; i < live.length; i += 500) facts.push(...(await ask<RoomFacts[]>('admin_rooms', { p_names: live.slice(i, i + 500).map((r) => r.name) })));
      // Support rooms left without a host. Only yes or no leaves this server.
      const { data: hostRows } = await server.from('hosts').select('user_id');
      const hosts = new Set((hostRows ?? []).map((h) => h.user_id as string));
      const noHost = new Set<string>();
      await Promise.all(
        facts
          .filter((f) => f.door === 'support' && f.kind === 'hosted')
          .map(async (f) => {
            const here = await service.listParticipants(f.name).catch(() => null);
            if (here && here.length > 0 && !here.some((p) => hosts.has(p.identity))) noHost.add(f.name);
          }),
      );
      return json({ rooms: roomsForPage(live, facts, noHost) });
    }

    if (body.action === 'room') {
      const { name } = await ask<{ name: string }>('admin_room_look', { p_room: String(body.roomId ?? '') });
      const people = await voice().listParticipants(name).catch(() => []);
      return json({ people: people.map((p) => ({ id: p.identity, nickname: p.name })) });
    }

    if (body.action === 'photos') {
      const report = await ask<{ evidence: string | null; room: { id: string } | null }>('admin_report', { p_report: Number(body.reportId), p_alert: null });
      const paths = photoPaths(report.evidence, report.room?.id);
      if (paths.length === 0) return json({ photos: [] });
      const { data } = await server.storage.from('table').createSignedUrls(paths, 600);
      return json({ photos: (data ?? []).flatMap((p) => (p.signedUrl ? [p.signedUrl] : [])), gone: (data ?? []).filter((p) => !p.signedUrl).length });
    }

    if (body.action === 'team_add') {
      await ask('admin_team');
      const email = String(body.email ?? '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.endsWith('.invalid')) return json({ error: 'bad_email' }, 400);
      if (!String(body.name ?? '').trim()) return json({ error: 'bad_name' }, 400);
      const { data: known } = await server.rpc('account_by_email', { p_email: email });
      let id = known as string | null;
      let made = false;
      if (!id) {
        const { data, error } = await server.auth.admin.createUser({ email, email_confirm: true });
        if (error || !data.user) return json({ error: 'failed' }, 500);
        id = data.user.id;
        made = true;
      }
      try {
        await ask('admin_team_save', { p_user: id, p_name: String(body.name), p_email: email, p_can: body.can ?? [], p_member_nickname: body.member ?? null, p_removed: false });
      } catch (e) {
        if (made) await server.auth.admin.deleteUser(id).catch(() => {});
        throw e;
      }
      return json({ code: await signInCode(email) });
    }

    if (body.action === 'team_code' || body.action === 'team_reset') {
      const id = String(body.id ?? '');
      const team = await ask<{ id: string; email: string | null }[]>('admin_team');
      const email = team.find((a) => a.id === id)?.email;
      await ask('admin_note_team', { p_about: id, p_kind: body.action });
      if (body.action === 'team_reset') {
        const { data } = await server.auth.admin.mfa.listFactors({ userId: id });
        for (const f of data?.factors ?? []) await server.auth.admin.mfa.deleteFactor({ userId: id, id: f.id });
        return json({ ok: true });
      }
      if (!email) return json({ error: 'not_found' }, 404);
      return json({ code: await signInCode(email) });
    }

    return json({ error: 'bad_request' }, 400);
  } catch (e) {
    const code = errorCode(e instanceof Error ? e.message : '');
    return json({ error: code }, code === 'failed' ? 500 : code === 'not_admin' || code === 'need_code' ? 401 : 400);
  }

  // A code that signs someone in once. The owner passes it on; no mail is sent. They still choose their own
  // password and set up their own second step.
  async function signInCode(email: string): Promise<string | null> {
    const { data } = await server.auth.admin.generateLink({ type: 'magiclink', email });
    return data?.properties?.email_otp ?? null;
  }
});
