# Circles Together • Claude implementation handoff

Sammy’s independent design and product decisions, merged with the practical strengths of the existing app. The reference is frozen for implementation review. No production code is changed in this branch’s handoff commit.

## Start with the merged feature set

Read [the merged baseline](00-MERGED-BASELINE.md) before using the frozen preview. The upgrade branch now includes private messaging, nightly gatherings, game continuity, safety changes and the separate admin console. The walkthrough describes a visual target. It does not supersede these features. See [integration checks](05-CHECKS.md) for test evidence.

## Resume here

1. Open the Desktop folder **Circles_upgrade**. Check the current branch is **upgrade**. The original visual reference was prepared against watch-and-games-plan at 83d292ee7955ebf7e51e734f7bbc95abddec1b03. The sibling Circles_app checkout has independent local edits. Do not copy its working tree over this one.
2. Read the project’s CLAUDE.md, AGENTS.md, intent, architecture, build plan, progress, next, current design rules and token tests. Then read this packet. The project’s older references describe the baseline. This packet defines the proposed UI delta. Where older docs freeze layout or feature placement, list the exact differences before implementation. Preserve existing safety, identity, billing, data and runtime behaviour.
3. Open [the working concept](Circles-Together.html) in a browser. No build or login required. Use [the illustrated index](Gallery.html) to see the key paths at phone width. The left scenario rail and top 36 px of mobile prototype controls are for evaluation only. Never ship the demo harness, example users or sample availability.
4. Read [interaction spec](01-EXPERIENCE.md), [visual system](02-VISUAL.md), [source map and delivery sequence](03-ENGINEERING.md) and [release gates](04-ACCEPTANCE.md). [Browser measurements](measured-web.json) describe the actual CSS. [Screen index](screens.json) records demo action IDs, image names and whether a screen scrolls. Exact vector drawings, strings, fallback states and selector details remain in the HTML.
5. Before any code work, give Sammy a short plan and identify dependencies. The handoff itself does not authorize a production change, backend migration, purchase, external message, push or deployment.

## What must survive

The reason to open Circles is a little company at the end of the day. Show a conversation someone can join within five seconds. No cameras, follower counts, public ranking, compulsory introductions or pressure to speak. A visitor can join quietly, play, leave freely, and reconnect by mutual choice. Support stays discreet and accessible. Games help people talk. The product is still useful on an empty evening.

## Next Claude session

Copy the block in [CLAUDE-PROMPT.txt](CLAUDE-PROMPT.txt) into Claude Code when this checkout is open. Keep this handoff in the repository. Use the gallery for visual review and the prototype for behaviour. The target is a native experience using the existing code, never an embedded copy of this page.
