# AI test users: Tobi, Zee and Kemi

Three AI users who join a real Circles voice room, hear people, and talk back with natural voices.
They only talk; they don't write in chat, but they do read what people type there.

## Next time
Sammy can just say: **"Bring back the AI test users. Follow tools/ai-testers/PEOPLE.md."** Claude does the rest. Sammy only needs to:
1. Set the cloud environment's **Network access** to **Full** (or allow the Supabase address and `*.livekit.cloud`), and back to
   **Limited** afterwards.
2. Join the room Claude names and unmute.

Claude can read the three app values from the published web app's JavaScript, so Sammy doesn't have to fetch them.

## Start
1. In a cloud session with network access that reaches Supabase and LiveKit, set the three `EXPO_PUBLIC_...`
   values (see `.env.example`; the published web app also holds them, they are public). Never save them here.
2. `bash tools/ai-testers/setup.sh` (installs everything into `/tmp/ai-testers`).
3. `cd /tmp/ai-testers/helper && node helper.js ../web > helper.log 2>&1 &`
4. First time on a machine, sign each one in: `./do tobi look`, `./do tobi tap "Log in"`, `./do tobi type "Nickname=..."`.
   Their passwords are not saved here; new accounts can be made with "Get started" instead.
5. Open a room, then for each: `./do tobi enter "Room name"`.

`./do tobi log` shows the last lines, `./do tobi stop` silences one, `./do tobi start` brings them back.

## How it works
- **Characters and voices:** `people.json`. Change how they behave there, then `./do tobi reload`: no need to leave the room.
- **Hearing:** `stt.py` (Whisper base.en) on this machine. Sound is never saved.
- **Thinking:** one open Haiku process each (`claude -p`), so replies take about half a second.
- **Speaking:** `tts.py` (Piper natural voices).
- **Pause before answering:** `"wait"` in `people.json` (seconds, from-to). They hold on while a person is still talking.
- **Turns:** one answers a person, up to two join in, and a person speaking cuts them off. They only listen when the app
  shows a real person speaking, so they do not mistake each other for people.

## Learned the hard way
- Cloud machines block the usual voice route. Use the full Chromium (`channel: 'chromium'`); the light headless one
  can't use LiveKit's backup route.
- Rebuild the web app with `--clear` after changing a setting, or it keeps the old one.
- A separate AI agent running a command per reply is too slow; espeak voices sound robotic.
- They stop after 400 lines (`MAX_LINES`) so a forgotten test doesn't keep costing.
- If the cloud machine restarts, the three drop out and the helper stops. Start it again (step 3) and `enter` the room again.
- The first request after a start sometimes fails on the cloud machine; try once more before calling it an app fault.
- They ask questions too often (12 of 19 lines in the last test, one in four was the aim). Tighten `people.json` first.

## Results so far
See `REPORT-2026-12-25.md`.
