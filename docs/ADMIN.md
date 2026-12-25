# The Circles admin

A small website, in the folder `admin/`, for the people who look after Circles. Built 2026-12-25 on the branch `claude/circles-admin`. **Not live.** What each page is for comes from Sammy's review of the plan in `docs/design/pages/moderation-console.md`.

## Try it now, with made-up people

**On a computer:** open the `admin` folder and double-click `index.html`. It opens in the browser, with "Sample data" at the top. Nothing in it is real, nothing is saved, and it never goes online. Refresh to start again. "See it as" shows what an admin with fewer permissions sees.

**On a phone:** `node scripts/build-admin-sample.js` puts all of it in one file, `circles-admin-sample.html`. Send that file to the phone and open it in the browser.

## The pages

| Page | What it does | Who can open it |
|---|---|---|
| Safety | Danger alerts and reports in one list: danger first, then under 18 and sexual talk, then the people most others reported. Warn, pause (24 hours, 7 or 30 days), close, stop hosting, or "nothing wrong" | Safety |
| People | Find anyone by the first letters of a nickname, old ones too. Their past, and what was sent to them | Safety |
| Hosts | Applications, and every host. A professional can't be approved until the licence was looked up | Hosts |
| Messages | Appeals, and Help & contact. Answers are read in the app | Safety (appeals), Messages (Help & contact) |
| Live rooms | Rooms open now and how many are in them. End a room, or take someone out | Rooms or Safety |
| Groups | Weekly groups and one-evening rooms anyone can see. Take one down | Rooms or Safety |
| Settings | The nightly hour, and whose phones ring for danger | Settings (phones: the owner) |
| Team | Add admins, choose what each can do, a new sign-in code, a lost phone | The owner |
| Record | Everything done, by whom and why. Undo | Everyone (an admin sees only their own) |

"Close accounts" is a permission of its own, on top of Safety.

## Rules it keeps

- The database checks every single request: a current admin, the 6-digit code done, and the right permission. The page only hides what would be refused anyway.
- Nobody handles a report about themselves or one they sent. Only the owner acts on someone on the team.
- Every action needs a note, and nothing in the record can be deleted from the page.
- In a danger alert, the person who may need help can't be warned or paused from it.
- Never shown: birth dates (only "18 or over"), emails, friends, saves, private chats, or that someone was in a support room. Who is in a support room, a one-on-one or an invite-only room can be seen only while there is an open report or danger alert from it, only by Safety admins, and looking is written in the record. Private messages: only the copies a report carries, and opening them is written down too.
- Nobody can listen to a room. There is no page for private chats.
- Lists come 30 at a time straight from the database, so they stay quick with a lot of people.

## What it added to the app

- **A note from the team:** a warning, an answer to an appeal or a reply opens once, before anything else (`TeamNoteScreen`). Never in the middle of a room.
- **Appeals** from a warning and from the paused screen. One each. The answer shows there.
- **Bans outlive the account:** the nickname and the phone of a paused or closed account are kept, so deleting it and starting again doesn't skip the pause.
- **Who was in the room** is saved with a report (nicknames, never for support rooms).

## Going live, later, only when Sammy says yes

The four database files here come after the ones in `docs/NEXT.md`, so everything there goes first or together. In this order:

1. **The database must be switched on.** Then `npx supabase db push`.
2. **The admin server:** `npx supabase functions deploy admin --use-api`, and the room server again: `npx supabase functions deploy livekit-token --use-api`. The admin server uses the room server's secrets.
3. **Supabase › Authentication:** turn on email with a password, and "Authenticator app" under Multi-factor.
4. **Sammy's own admin account**, which only Sammy makes: Supabase › Authentication › Users › Add user, with an email **not** used in the Circles app, and a long password. Then once, in the SQL Editor, with that email:
   ```sql
   insert into public.admins (user_id, name, email, role)
   select id, 'Sammy', email, 'owner' from auth.users where email = 'THE_EMAIL';
   ```
   If Sammy also uses Circles, this keeps reports about that account away from this page:
   ```sql
   update public.admins set member_id = (select id from public.profiles where lower(nickname) = lower('THE_NICKNAME')) where role = 'owner';
   ```
5. **The page:** fill in the two values in `admin/config.js` and put the folder `admin/` on a web host at an address of its own. `admin/_headers` holds its safety settings for hosts that read that file (Netlify and Cloudflare Pages do); another host needs the same ones set.
6. Open it, sign in, scan the picture with an authenticator app, and type the 6 digits.
7. **The app**, as in `docs/NEXT.md`, after the three privacy lines are approved.

**To add an admin after that:** Team › Add an admin. The page shows a code to give them. It works once, for about an hour. They choose their own password and set up their own 6-digit code.

**To undo:** take the page down and `update public.admins set removed_at = now() where role = 'admin';`. The app keeps working without the admin.

## Not checked

- The admin server and signing in were tested against a stand-in, never the real Supabase or LiveKit.
- The page's buttons were tested by a program, and its look from pictures made by a page printer. Nobody has opened it in a real browser on a phone yet.
- Someone taken out of a room holds a voice ticket for up to 10 minutes. The app can't use it again, because it asks for a new one, but a changed app could. The same is true of a host's Remove today.
