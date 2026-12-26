# Visual implementation guide

The merged theme adds steady door lighting, a private message bubble cap of 82% and a board label size of 12. Reuse the existing doorLight and bubble values. Keep private chat visually distinct from the wider public chat. See [merged notes](00-MERGED-BASELINE.md).

## Two references, one deliberate translation

The exact web source is Circles-Together.html. See measured-web.json for computed styles and first-example bounds at 390 × 844 CSS pixels. These are observed values, not platform-independent pixels. The measure for a selector describes its first visible instance. The active navigation label and selected filter are the first such instances. The source CSS resolves variants. Gallery screenshots include sample data and the demo strip. Ignore the strip, outer device shadow, scenario rail and desktop tagline when coding the app.

The web body uses "Segoe UI", system-ui, sans-serif. Invitations use bold Georgia with a generic serif fallback. The mini control labels inherit the UI family. The brand uses live type and an SVG pair of linked circles. The two rings are centred at 12,16 and 21,16 with radius 9, stroke 3 in a 34 × 32 viewBox. Display at 33 × 31. Do not bundle proprietary web fonts from Windows.

**Recommended native translation, pending visual approval.** Preserve the existing Nunito family loaded in App.tsx. Use Nunito_400Regular for 400, Nunito_700Bold for 600–700 compact controls, and Nunito_800ExtraBold for titles and major actions. Use a platform serif in bold for the ticket headline only if it matches the reference well on both platforms. Otherwise use Nunito ExtraBold and show the comparison to Sammy. No new font package required. Avoid synthetic weight on an already weighted face. Keep text scaling enabled. Retain the existing token sizes where they meet the intent. Add new semantic variants for the compact feed only, keeping docs/design/tokens.json and src/theme/tokens.ts in sync.

| Role | Browser size / line • weight • tracking | Native starting point in dp, before system scaling |
|---|---|---|
| Wordmark | 25 / 35 • 700 • −1.2 | 25 / 34 extraBold, −0.6 |
| Section header | 22 / 27.5 • 700 • −0.65 | 22 / 28 extraBold, −0.3 |
| Room name | 18 / 22.5 • 700 • −0.45 | heading 18 / 24 extraBold |
| Ticket headline | 22 / 26.4 • 700 serif • −0.45 | 22 / 28 bold serif or extraBold fallback |
| Body | 15 / 21 • 400 | body 16 / 24 regular |
| Row title | 15 / 21 • 600 | bodyStrong 16 / 22 bold |
| Secondary copy | 13 / 19.5 • 400 | meta 14 / 20 regular |
| Category and host | 11 / 15.4 • 700 • +1.1 uppercase | tiny 12 / 16 bold, +0.8. Preserve mixed case for names if legibility suffers |
| Support and text action | 14 / 19.6 • 600 | metaStrong 14 / 20 bold |
| Filter | 14 / 19.6 • 600 idle, 700 selected | 14 / 20 bold with selected border |
| Compact CTA | 13 / 18.2 • 700 | 14 / 20 bold. Retain 18 / 24 extraBold for major full-width actions |
| Seat and centre | 13 / 18.2 • 400 | 14 / 20 regular |
| Navigation | 13 idle, 14 active | 12 / 16 bold with active marker |
| Text input | 16 / 22.4 • 400 | body 16 / 24 |

## Palette

The browser values below are the frozen reference. The right column is the proposed role in the existing night theme. Prefer the project’s semantic tokens. Introduce scoped overrides only for meaningful discrepancies after comparing real renders. Preserve the day palette and contrast.

| Role | Browser | Existing native anchor |
|---|---|---|
| Canvas | #271E1B to #1E1816 at 44% | bg #1F1814 and bgDeep #17100D |
| Room surface | #302723 with category tint at top right | raised #322A25 |
| Soft control | #3A302B, filters #342B27 | raised |
| Border | #42352F | line #453C36 |
| Primary text | #FFF6E9 | text #F5EFE5 |
| Secondary text | #CBBEB4 | textSoft #CDC3B7 |
| Main button | #FFAE57, ink #2C1808 | ember #F4A14E, onEmber #20140E |
| Link | #FFC589 | emberText #F9BC6C |
| Active filter | #553822, ink #FFCB92, outline #E39F56 | emberSoft, emberText, ember |
| Live | #87D9AE | live #54C99A |
| Leave | #FFB4A4 | danger or accessible danger text on dark |
| Talk / Games / Learn | #A7CEFF / #FFCA82 / #9CE2BF | semantic category tints |
| Ticket | #624131 to #362920 at 72%, outline #694533 | dedicated ticket surface |
| Listening | #452C1B to #30241E, heart #FFB361 | emberTint, emberText |

The six sample avatar backgrounds are #EBB4FF, #F8BF68, #8ADCCA, #FA9988, #8FB5FE and #FFE1A5. Ink #302122. See face() in the HTML for exact SVG paths. Use the existing avatar system and a stable per-user selection. Never generate a new identity on re-render. Preserve the private nickname model.

## Geometry

- Mobile reference at 390 wide, content width 358. Side gutters 16, compact 10 at 365 and below. App baseline uses 24. Use a scoped dense-discovery gutter, never change the global gutter to solve Home. Preserve existing safe areas. Test 320 wide first.
- Header is a single flexible row of mark, name, bell and start pill. Support strip has 13 top gap, 10 × 13 padding, 17 radius, 1 border and warm heart. Compact filters use 7 gap, 9 × 7 padding and 24 radius. Show an icon or strong active outline with selected semantics.
- Live cards have 12 vertical gap, radius 20, border 1 and 14 vertical × 15 horizontal padding. Room name margin 6 above and 12 below. Avatars 32 with 2 border overlap by 9. Capacity stays next to action. CTA reference 40 high, 10 × 13 padding. Native minimum target 44, major buttons 56. Allow wrapping before clipping.
- Tickets have 15 padding, 20 radius and a dashed divider below the title. Category/time header, title, host/capacity, seat CTA, reminder status. Do not convert an unavailable action into a highlighted button.
- Room stage at most 350 wide × 318 high. Seat centres follow x = 50 + 38 sin(2πi/n), y = 50 − 38 cos(2πi/n) percent. Use RoomCircle’s existing layout and 64/48 native avatar tokens where possible. Web avatars 52 or 43 for larger rooms. A visible speaker ring and name supplement the waveform. Do not animate a muted or disconnected speaker.
- Icon boxes 42 square, radius 15. Use Lucide from the app for consistent symbols, 24 standard, 20 controls, 16 metadata and 2 stroke. Avoid shipping emoji substitutes from the demo. Form input radius 12, padding 12 and 16 text, native 56 height. Wizard uses a three-segment progress line and one bottom action.
- Retain the existing 76 bottom bar plus safe area, 24 × 4 selected pill, 8 activity dot. Compact mic/hand/chat/leave in-room bar replaces tabs. Keep primary mic accessible. Show the return bar only for an active minimised room.
- Motion guidance uses the existing 150/250/350 ms timing roles and 900 ms breath. Respect reduced motion. No continuous glow or scale changes on list cards. Maintain focus order and feedback without reliance on colour or sound.
