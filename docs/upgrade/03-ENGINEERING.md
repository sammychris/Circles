# Integration map • original design baseline 83d292e

Use [the merged baseline](00-MERGED-BASELINE.md) for changes through merge 635dafe. The older paths below remain a starting map.

## What exists

The starter is an Expo SDK 57 project with React Native 0.86.3, React 19.2.3, TypeScript, Supabase, LiveKit, Nunito, Lucide and React Native SVG. It starts in index.ts and App.tsx. No need for a new app, HTML embedding or replacement of voice and game libraries. Check the actual checkout before implementation. The handoff worktree does not include ignored dependencies, environment files or the original uncommitted lockfile. Do not copy secrets into Git.

Read local AGENTS.md and CLAUDE.md before writing app code. Generic Expo Router instructions and the actual app entry/navigation differ. Resolve that explicitly before structural work. A navigation migration is outside the handoff. Consult matching SDK 57 docs as directed in AGENTS.md. Keep existing authentication, links, overlays and session ownership.

## Where to work

| Area | Existing entry points under repository root | Intended change |
|---|---|---|
| Startup and tabs | App.tsx, src/navigation/TabBar.tsx | Keep internal home, explore, groups, me identifiers initially. Change visible Rooms to Plans and its icon to calendar. Preserve scroll-to-top, notification dots, safe-area insets and route restoration. |
| Design | src/theme/tokens.ts, src/theme/index.ts, docs/design/tokens.json, src/components/Text.tsx, Avatar.tsx, Button.tsx, FilterChip.tsx, Glow.tsx | Add semantic roles by agreement and update token parity tests. Keep contrast and day appearance. |
| Discovery | src/screens/home/HomeScreen.tsx, TalkDoorScreen.tsx, src/screens/tabs/ExploreScreen.tsx, src/components/RoomRow.tsx, src/rooms/explore.ts, moods.ts, api.ts | Extract shared room data, ranking and visible card. Home gets active list and future preview. Plans gets scheduled and recurring discovery. Avoid competing subscriptions. |
| Hosting | src/screens/StartScreen.tsx, src/rooms/start.ts, schedule.ts, useSchedule.ts, invitations.ts, src/components/Scheduled.tsx | Share a draft across steps, pass in preselected game/subject, validate times, audience and capacity. Keep server-backed group creation. |
| Plans and friends | src/screens/tabs/GroupsScreen.tsx, src/screens/GroupScreen.tsx, ActivityScreen.tsx, AfterRoomScreen.tsx, src/lib/people.ts, activity.ts, push.ts, reminders.ts, when.ts | One schedule identity and membership model. Group, plan and notification should open the same occurrence. |
| Room | src/screens/RoomScreen.tsx, src/components/RoomCircle.tsx, MicControl.tsx, ChatSheet.tsx, InviteSheet.tsx, ReportSheet.tsx, BlockSheet.tsx, src/rooms/phase.ts, chat.ts, src/voice/ | Keep the call owner mounted. Preserve controls, permissions and room phase while switching between circle, table and chat. |
| Activities | src/screens/home/PlayDoorScreen.tsx, WatchScreen.tsx, src/components/TableAction.tsx, src/components/table/, src/games/registry.ts, src/games/mode/, src/games/{ludo,whot,chess,draughts,impostor,mafia}/ | Use actual game engines and registry constraints. Introduce selected game metadata without starting before consent. Retain Watch and existing table tools. |
| Learning | src/screens/home/LearnScreen.tsx, LearnSubjectScreen.tsx, src/components/LearnSheets.tsx, src/rooms/learn.ts, src/lib/learnLevels.ts | Reuse actual data and levels. Filter for availability and attach appropriate conversation prompts. |
| Safety and identity | src/screens/home/SupportDoorScreen.tsx, MeScreen.tsx, src/screens/HostApplyScreen.tsx, HostToolsScreen.tsx, MePages.tsx, src/components/support/, src/lib/safety.ts, profile.ts, src/content/helplines.ts, legal.ts | Preserve eligibility, one-to-one requests, verified roles, pricing, reporting, limited disclosures and consent. Retain existing sign-up and recovery screens. |

Names grouped after a directory are sibling files. This map identifies likely integration points, not a claim that every API exists.

## Data contracts to verify before coding

- Discovery needs a stable room ID, version, phase, allowed audience, permitted nickname/illustration previews, topic/mood, category, language, level, capacity, occupants, activity, permitted actions and scheduled occurrence if present. Derive open seats from authoritative occupancy. No voice samples or inferred speaking activity outside a room. Use a static live icon instead if no permitted signal exists.
- Separate viewing a candidate from joining. Disable duplicate submits, ignore stale search responses, cancel pending requests on exit, and never create a room via a render effect. A fast tab transition once led to matchmaking during review. Investigate with delayed responses and repeated taps. The exact cause was not isolated.
- Audit existing server capabilities for real reservations, waiting lists, vacancy alerts, per-occurrence reminders, presence opt-in, private reunions, game preselection and short-lived starters. Mark unavailable controls honestly. Do not equate reminder with seat. Reservations require atomic capacity checks and idempotent release. Test simultaneous last-seat claims. Weekly events need series ID, occurrence ID, local time zone and exceptions. Recompute future reminders after edits or cancellations.
- Private reunions require participant-only access, separate opt-ins, no rejected-user list and safe blocking. Never expose support visits, membership, titles or presence in generic discovery, requests, notification previews, history or analytics. Enforce visibility at the data source. Keep role checks server-side. Starters need expiry, moderation and rate limits before release.
- Keep game state independent from the voice connection. Validate turns, membership, votes and reveals on the authoritative service. Reconnect using current state. No client-visible hidden answers. Keep existing privacy and audio lifecycle tests.
- Data changes and schema work are separate review items. Never put live credentials in fixtures. Do not use the prototype as a backend specification.

## Recommended increments

1. Establish baseline, review the navigation mismatch and eliminate accidental entry. Agree the type and colour mapping. Build Home with calm loading and empty states, existing data and a deliberate muted join.
2. Reuse Explore for Plans. Add the host wizard, real schedule details and links back to People. Keep Remind me if reservations are unavailable.
3. Merge existing room controls into the circle and mini bar. Verify interruptions, mic permissions, background behaviour and disconnect on physical devices.
4. Connect actual game and practice catalogues and host selections. Add the first tested party game independently of the legacy engines.
5. Complete People, reunion consent and the private-support boundary. Verify account screens and help. Add starters only when moderation, expiry and report handling are ready.
6. Review with Sammy at phone width, compare quiet and occupied evenings and run regression checks. Preserve original rollout controls. No live release implied.
