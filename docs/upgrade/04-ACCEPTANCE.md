# Implementation acceptance sheet

These are future app checks. The HTML is a design reference. It does not validate a production service.

## Visual sign-off

- Compare 320 × 640, 390 × 844 and 430 × 932 plus large text, light/dark, reduced motion and keyboard. Ignore scenario controls and desktop staging. Validate Android with gesture insets, a real keyboard and TalkBack. Verify focus restoration after overlays and accessibility announcements for seat changes.
- First room and complete CTA visible without scrolling. Row text wraps or truncates with accessible full labels. Filter strips remain discoverable. Bottom navigation and call controls stay reachable without obscuring the last list row. No tiny tap zones.
- Match screenshots using the same sample data in development fixtures. Compare Nunito and fallback metrics explicitly. Check recurring labels, invitation time zones and long Nigerian-language names.

## Walkthroughs

| Test | Pass condition |
|---|---|
| First evening | First-time user can identify a joinable room in five seconds. Listening works without automatically enabling the mic. |
| Wrong tap | Tap Home, People, Groups rapidly while data loads. No enrolment, room creation or audio permissions without a deliberate request. |
| Capacity | Two guests claim one seat. Only one succeeds. The other sees similar rooms and a vacancy alert choice. |
| Quiet | Zero live and zero future events. No invented room. Alert works and can be withdrawn. Unavailable network offers retry. |
| Host | From Games select Whot, schedule Monday and Sunday, choose invite-only friends. Preview persists edits. One group and one schedule appear. A nonmember cannot discover them. |
| Timing | Check past time, midnight, time-zone change, cancellation, private link and stale notification. Join is offered only when permitted. |
| Voice | Muted entry, raise hand, chat, table, minimise, browse Plans, return, reconnect muted, leave. One voice session. No leaked audio after exit. |
| Game | Play or pass, spectate, reveal and rotate. Disconnect during voting. Confirm one result, no early reveal, preserved voice and guest recovery. Test every existing engine separately. |
| Learn | Select a level, preview a prompt, practise or host. No wrong-language fallback. |
| Friends | One-sided save remains private. Reciprocal save unlocks friends. Blocked people disappear. A reunion requires explicit opt-in. |
| Support | Check privacy from a second account, no presence or public alerts, confidential help access, verified permissions, session timer, safety escalation and exit with no reunion. |
| Account | Existing sign-in, recovery, accessibility, sounds, reminders, blocks, legal notices and destructive confirmations still work. |

## Engineering checks for Claude

From an appropriately configured checkout use the project's package scripts for typecheck and Jest in-band, then its configured lint workflow. Review __tests__/designRules.test.ts, tabs, matching, start, schedule, scheduleServer, seats, when, phase, links, chat, support, table, gameMode and game suites. Add tests for changed behaviour. Keep server and migration tests isolated from live infrastructure. Follow the repository's approved dependency setup. Report passed, failed and skipped checks separately.

## Merged regression requirements

See [merged walkthroughs](00-MERGED-BASELINE.md) and [test run](05-CHECKS.md). Recheck private chat eligibility, quiet-night reminders, game handover, admin permissions, danger reporting and paused-account appeals. Test release-only actions against controlled test accounts.

## Original handoff evidence

The standalone prototype was exercised at 390 and 320 px, including tab changes, hosting, private listening, voting, reunion, chat and mini-bar restoration. Additional large-text and keyboard smoke checks were performed. These were headless browser checks with samples. Real devices, multiplayer, real alerts, payments and safety-service behaviour were not exercised. The original source checkout passed a no-emit type check using a Node worker with extra stack space after ordinary TypeScript exceeded its stack. Expo lint could not run without ESLint and config. No package setup was committed.
