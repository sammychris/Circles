# Private messages

**Kind:** People + rooms · **Release:** with `claude/private-messages` · **Decided by:** Sammy, 2026-12-25
**His words:** friends (you both saved each other) can write any time; anyone can write to someone while they're in the same room, support rooms too ("They should be able to message each other. It's not a bad thing"). Block and report should be "like normal social media", not something that scares people.

## Who can write to whom

| | |
|---|---|
| You both saved each other | Any time, from People or from a room |
| You're in the same room, any kind | While you're both in it. The line at the top says so: "Open while you're both in this room. Save each other, and you can write any time." |
| One of you leaves the room | The chat closes for both. It opens again if you're both in a room, or save each other. What was written stays readable for whoever had it open; it isn't listed in People |
| Anyone else | No way in: no button in the app, and the database and the room server refuse |
| One of you blocked the other | Closed. For the one who blocked, the chat is gone. The other sees what they'd see after an un-save, and isn't told |

- **Saves stay secret.** A refusal never says why: "You can't write to Chi right now." No "seen", no "typing", nothing about when somebody was last here.
- **A support room is never named.** An alert says "Femi sent you a message", nothing else, and a chat never says which room it began in.
- **Messages from people in my room** (Me › Notifications) turns off everybody but friends. **Messages from friends** turns off the phone alert, not the messages.
- To switch a kind of room off again: `MESSAGE_DOORS` in `supabase/functions/livekit-token/index.ts`.

## Limits
500 characters. 5 messages in 10 seconds, 100 an hour. 20 in a row to a friend who hasn't answered, 5 to anyone else. 10 different people who aren't friends in an hour. Over 18 on both sides.

## Kept
30 days, then deleted. A message taken back disappears from both phones at once and is held for the rest of the 30 days, only so that it can still be reported. Deleting an account deletes its messages on both sides.

## Where it lives
- **People › Friends:** each friend's row opens the chat. The last line shows under the name, with "2 new" in bold when there's something to read. The People tab gets the same dot it has for invitations.
- **In a room:** tap a face, **Message Chi**. The chat slides up as a sheet; the room carries on behind it. When someone writes, a note says "Chi wrote to you. Only the two of you see it" with **Read it**. The Chat sheet lists them under "Just the two of you".
- **More** (top right of a chat): invite to a room or save, Block, Report, Danger.
- **Tap a message:** take back your own; report or block on theirs.
- **Offline:** the message stays with "Not sent", and one tap offers Try again. Closing the chat doesn't lose it.

## Report from a chat
The report sheet says it first, under its title: "The message and a few around it go with your report." Up to 20 messages, copied by the database and not by the phone, so nobody can make one up and taking it back doesn't help. Without a tapped message, the last ones go. Danger from a chat does the same.

## Added to the design
All from existing tokens, except one number:
- **Bubble** (`tokens.json › bubble`): at most 82% wide. Yours on the right in soft lamplight (`emberTint`, hairline `emberSoft`), theirs on the left in quiet dark grey (`surface`, hairline `raised`), so side and colour both say whose it is (Sammy, 2026-12-25: "the color should be a bit different"). The tint isn't an ember element: full ember belongs to Send. Text is `text` on both.
- **Composer:** the room chat's text box and round Send button, now one part used by both.
- **"2 new"** in words on a row, never only a dot.
- **No padlock** in a chat: messages aren't locked end to end, so nothing should look as if they were. A clock beside "deleted after 30 days", an open door beside "while you're both in this room".
