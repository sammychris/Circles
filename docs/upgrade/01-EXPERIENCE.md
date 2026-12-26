# Page and behaviour contract

Apply [the merged behaviour notes](00-MERGED-BASELINE.md) to each flow, especially support confidentiality, private writing, game mode and the nightly hour. Screen numbers below match Gallery.html. Each transition initiated by a tap must fire once. Preserve scroll and filters when returning. Keep Back, Close, Leave and Minimise distinct. Navigation never silently matches or creates a room.

## Arrival and navigation • 38, 01, 40

Keep the existing authenticated and returning-user routes, age eligibility, recovery and consent. First-time introduction shows the brand, illustrated people, nickname and the muted-entry promise. The guest link is a demo shortcut. No guest bypass of the existing checks. Main bar in order Home, Plans, People, Me. Keep icons, readable labels, active marker and notification dot. Reselect a tab to return to its top. Hide bar in onboarding, full room and host wizard. Bell opens Activity for invites, schedule changes, reminders and accepted friendships. Empty Activity explains what will appear.

## Find company • 01–09, 45

Top row carries interlocking circles, Circles, bell and Start a room. Below it place the heart shortcut, Live now and Find me a seat. Show All, Talk, Games, Learn, then room cards. A card shows activity icon and host nickname, speaking bars when real, subject, up to four overlapping illustrated avatars, occupied/total seats and Join muted. Put a real joinable room above the fold. Show three strong matches first. Expand to the rest inline with pagination, then Starting soon and a route to all Plans. No autoplay audio. Search live topics without revealing private meetings. Keep football, music, films, faith, relationships, work, money, politics and tech as secondary search suggestions. The HTML has basic text search only.

Talk reveals Any, Just talk, Have a laugh, Get advice. Keep these moods in the current list. Games and Learn expose their catalogues as well as open rooms. Match by eligibility, availability, blocks, language, mood and game. Prefer opted-in familiar groups over strangers where equally suitable. Find me a seat shows a preview with actual occupancy and nickname. Only an explicit Join muted commits. A labelled direct Join muted on a card is already explicit. Cancellation, back, loading or filters never enrol a visitor.

Loading reserves button positions. True empty offers a discreet alert, scheduling, friends and the next real invitation. Never fabricate a busy room. Zero search results offer clear filters. Full means choose similar or request a vacancy alert. Recheck capacity on join. If the seat disappears, show those same options. Offline or failed requests show retry separately from empty results. Live updates should preserve the card under a finger. A notification changes only on confirmation from the service.

## Host • 23–26, 46–48

One wizard, prefilled from the entry point. Step 1 selects Talk, Games or Learn, then mood, specific game or subject and level. Optional title up to 40 characters. Use a sensible activity title if blank. A quick default shortcut still shows the preview. Step 2 offers Now, Later and Weekly. Later includes tonight, tomorrow or a date. Weekly allows multiple weekdays with one local start time. Retain the app’s scheduling horizon, 15-minute increments, valid future times, time-zone conversion and five-minute early opening. Require a day. Step 3 chooses seats including host and public or invite-only. Show mutual friends only in private mode. Require a valid invitee and respect capacity. Never list a private room publicly.

Use six as default. Offer four, five and six for casual rooms in the pilot. Support uses existing trained-host rules. Use game registry limits for every game. Eight is a future experiment, never override existing game/server constraints with example numbers. Preview title, activity, level, schedule, capacity, visibility and invitees. Back keeps inputs. Final action opens muted or saves one invitation. Disable during submit. A weekly plan creates one linked group, with the same schedule in both tabs. Avoid duplicate invitations on retry.

## Plans and starters • 13–17, 37

Discover contains public gatherings. My plans includes hosted, reserved, invited and reunion events. Weekly contains eligible recurring circles. Each ticket has a type, local day/time, conversational headline, host, seats and I’m in. A reservation requires a real seat guarantee. Where only reminders exist, say Remind me until reservations are implemented. Support releasing a seat, per-event reminders, global preferences, cancellation confirmation, changed times and an explicit Join muted when open. Never label a room live based on time alone. Use one event identity across Home, Plans, People and Activity.

Conversation starters are brief invitations with Talk now or Plan a time, no popularity metrics. 80-character demo limit. Expire standalone starters after 24 hours on the server. Linked meetings keep their own date. Defer recorded voice starters until privacy, moderation and deletion are defined. No recordings in the reference.

## People and reunions • 18–19, 36–37, 48

Friends appear only after mutual choices. A private save never reveals a rejection. Show current room only when presence is explicitly enabled for eligible public rooms. No support presence. A friend can open a room preview or prefill an invite-only meeting. Groups display members, next meetup and linked meeting details. Empty views offer Find a conversation or Create a group. Do not turn a one-time invitation into group membership.

After an ordinary room, show participants eligible for private saves, Same time tomorrow and Done. Display the proposed time explicitly. Use actual meeting time or an editable local fallback, not the prototype’s fixed 8 pm. Only participants who opt in appear. A solo reservation is pending, not a confirmed group. Support and empty rooms exit quietly without social suggestions. The sample Femi auto-match illustrates consent already granted by the other participant and must not ship.

## Voice room • 27–31, 39, 43, 46, 49

Show minimise, room type, info, title and a ring of seats around the speaker or shared table. Label open seats and show invite only when permitted. Distinguish host, speaking, muted, hand raised and reconnecting with more than colour. Keep mic, hand, chat and leave reachable above keyboard and safe area. Show mic state clearly. Entry and reconnection default muted. Respect the app's waiting and permission states. Minimise keeps the room alive with a return bar and mutes in this concept. Show that change. Do not imply the room ended. Prevent a second room while one is active. Leaving disconnects and removes the mini bar.

Chat, rules, roster, report, block, mute and removal use existing permissions. Keep host-only actions out of participant views. Blocking must take effect across matching and invites. Report confirmation requires backend success. Lost connection shows a distinct state and retry, while preserving Leave. Keep audio and game state when opening another panel. Existing room and platform warnings remain.

## Games, Table and Learn • 03–05, 28, 32–35, 44

Game catalogue keeps Play now, coloured icons, short descriptions, player counts and host action. Three ways in: direct room, catalogue or Table in an ordinary conversation. Propose a game to the room, respect host and player consent, support spectators, and return to conversation without dropping voice. Preserve existing shared table features. No disabled Watch tile on Home. Keep existing Watch capabilities reachable through Table or the existing authorised route.

Two Truths and a Lie: one speaker submits three distinct statements, marks the lie privately, others vote once or spectate, reveal after voting, rotate or pass, replay or return. The server holds hidden answers. The demo uses sample votes and speakers. Would You Rather and trivia are short interaction samples. Ludo shows one illustrative turn. Other lobbies demonstrate where existing Whot, chess, draughts, impostor and Mafia modules belong. No replacement of working games.

Learn groups Nigerian languages, other languages and skills. Show available topics first, with greetings or a concrete task. Choose Beginner, Getting there or Fluent, preview a prompt, then match or host. Keep actual level matching. Cycle spoken prompts and allow passing. Never treat a general conversation as a matched lesson.

## Private help and profile • 10–12, 20–22, 41–43, 50

Support opens from the heart shortcut. Urgent help stays near the top. Separate moderated peer groups, trained one-to-one listeners and verified professionals. Show real availability or private notification. Preserve host eligibility, licence checks, consent, pricing before request, request timeouts, timers, danger escalation and post-session feedback. No public history, friendship prompts, activity titles, games, identifying alerts or visible support presence. Training screens are illustrative only and cannot grant permissions.

Me retains nickname and appearance, host application and tools, private recovery email, password management, notification controls, sounds, visibility, blocks, help/contact, terms, privacy, account controls and logout. Preserve actual legal copy, protections and deletion confirmations. The demo’s reset, verification, training and emergency placeholders are not live flows.
