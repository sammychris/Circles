# The nightly hour and lit doors

**Kind:** Home + rooms · **Release:** with `claude/glow-and-nightly` · **Decided by:** Sammy, 2026-12-25 ("You can add it to the system")
**Why:** the weakest moment in Circles is opening it when nobody seems to be there. Lit doors show where people are; the nightly hour is a time when they will be.

## Lit doors (Home)
- A door with people inside it, and a seat free, has warm light coming from under it (`DoorLight`: the room's own lamp glow on the bottom edge, and a thin bright sill). It stands still.
- **Never the light alone:** the door's line says "5 people here", in `text` and bold. Nobody inside: the usual line ("Play with others"), no light, and nothing about it being empty.
- Every room full: "8 here, rooms full", no light.
- What counts is what this person would find: the same rooms as the door's own list. Never invite-only rooms, never rooms with somebody blocked either way, and not the person looking.
- The line at the top ("7 people are in rooms right now") counts the same rooms, so the two always agree.
- **The support door never says anything about who is in it.** Its lamp is always on and always the same. "Listeners are here right now" stays exactly as it was.
- Watch isn't open yet, so it's never lit.

## The nightly hour
Every night at **9 pm in Lagos**, for an hour. One card on Home, right under the four doors.

| When | What the card says |
|---|---|
| Before | "9 pm", "When everyone comes in", and a bell: one tap reminds them every night, 15 minutes before |
| From 5 minutes before, until the hour is over | **Go in**, and "Open now. Be the first in" or "5 people here now" (then it's lit like a door) |
| All its rooms full | "8 here now. The next room opens for you" |
| You're in it (minimised) | "You're in it" and **Open** |
| After the hour, people still there | Still **Go in**, for one more hour |
| After that | Tomorrow's |

- **In another country** the time is the phone's own, with "9 pm in Lagos" beside it.
- **One room, then the next.** Its rooms hold 8. Going in takes you back to the people you were with, then to someone waiting alone, then to the fullest room with a seat. A new room opens only when none of those fits. Never into a room with somebody blocked, or one you were removed from.
- **Left alone during the hour:** the room stays open ("People are still coming. The next one in comes to you."). After the hour the usual 2-minute countdown is back. Nobody who is talking is ever cut off.
- It's an ordinary Talk room in every other way: mics off on the way in, the 18+ question first, report and block. Find a room in Talk can bring people here too. Nobody is in charge of it.
- It also shows in Rooms › Tonight, on a quiet door page as the next set time, and in People › Your reminders. It isn't listed as a group.
- No one else can name a room "The nightly hour".

## Changing the time
In Supabase › SQL Editor: `select public.set_nightly_hour('20:00');` Add a time zone to move it to another place: `select public.set_nightly_hour('20:00', 'Europe/London');` To stop it: `select public.set_nightly_hour(null);` A time later on starts it again. Phones move their reminders the next time Circles is opened. (An admin page can call the same thing.)
