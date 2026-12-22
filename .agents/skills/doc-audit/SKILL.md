---
name: doc-audit
description: Audit BladeBook's design docs for anything that has gone stale after recent changes — ADR-MASTER, counts, architecture.md prose, Open-Pending, the Kim question list, the glossary, feature notes (diagrams and the C4 map are handled by diagram-sync) — then propose a numbered list of exact edits and apply only the ones the owner approves. Use this whenever the owner asks to check, sync, sweep or tidy the docs, asks "does anything else need updating?", "is architecture.md still right?", "what's stale?", or after a new ADR or decision lands, even if they don't say "audit".
---

# doc-audit

BladeBook's design lives in many cross-referencing documents. A single decision usually touches
`docs/adr/ADR-MASTER.md`, `architecture.md`, `Open-Pending.md`, sometimes the Kim list, the glossary and a feature
note. This skill finds what a recent change left behind and fixes it — **but only with the
owner's explicit approval**.

**Living documents keep no history (owner, 2026-12-21).** `docs/architecture.md`, `docs/Open-Pending.md`, `docs/glossary.md` and `docs/Items to ask Kim About.md` say only what is true or open
now. Git is the history. A settled item is deleted from them once its answer is recorded in ADR-MASTER,
a feature note, a spec or the code; struck-through text and dated *Added / Changed / Settled* notes
don't belong in them. **Where a decision goes (owner, 2026-12-22):** business logic (product
rules, what users can do, prices, fees, deadlines, wording, screens, flows, phase moves) goes in the
feature file in `FeatureDecriptions/`; only architecture (data model, APIs, functions, jobs, events,
infrastructure, security, isolation, testing and CI) goes in `docs/adr/ADR-MASTER.md`, which follows
the same no-history rule. A ruling with both parts is split between them. The individual ADRs are retired to `docs/adr/retired/` (owner, 2026-12-21): frozen, never
edited, audited or cited — living docs, specs, feature notes and code comments don't point at them.
Section numbers in the living documents stay fixed, because other files cite
them.

The owner's standing rule: *fix nothing without explicit say-so.* So the skill has two phases
with a hard stop between them. Phase 1 reads and reports. Phase 2 edits only the items the owner
names. Never commit; the owner commits, or asks for a commit, themselves.

## Phase 1 — Assess (read-only)

### 1. Find what changed

Work out the scope before checking anything, so the report is about recent changes rather than a
re-review of the whole design:

- `git status` and `git diff --stat` for uncommitted work; `git log --oneline -10` for recent
  commits.
- Recent changes to `docs/adr/ADR-MASTER.md` (`git log -p -5 -- docs/adr/ADR-MASTER.md`).
- Anything the owner mentions in their request.

If the owner asks for a full audit, check everything; otherwise focus on what these changes
touch, and say which scope you used.

### 2. Run the checks with read-only helper agents

Split the checks across three parallel helper agents (the `Explore` type, or `general-purpose`
told it may not edit). Give each the scope from step 1 and ask it to return findings only —
file, line, the stale text quoted, why it's stale, and the source that proves it. They must not
edit anything.

**Agent A — ADR-MASTER**
- No statement in `docs/adr/ADR-MASTER.md` is contradicted by another of its sections, by a feature
  note, or by the code (`backend/`, `web/`, `infra/`, `.github/workflows/`).
- Nothing it lists as open, pending or "not built yet" is settled or built.
- Phase 2 decisions are marked Phase 2 everywhere they appear.
- It holds architecture only: a business rule (product behaviour, prices, fees, deadlines, wording)
  stated here rather than pointed to in its feature file is a finding; propose moving it.
- It carries no history: struck-through text, dated *Amended / Changed / Settled* notes. (Its
  per-section *source ADRs* lines may name the retired ADRs: that is the bridge to their reasoning.)

**Agent B — the overview documents**
- `docs/architecture.md`: *Last updated* is current; §11 points to ADR-MASTER; the §3 text lists every function; the §4 data model text and §5
  table layout carry every item type and attribute ADR-MASTER defines; the event catalog matches;
  §7 security and §10 MVP/Phase 2 lists match ADR-MASTER; §12 costs match.
- `docs/glossary.md`: every acronym used in `architecture.md` and `ADR-MASTER.md` has a row; counts
  (functions, MVP features) match.
- **Counts that drift**: Lambda functions, MVP features, item types. Compare across ADR-MASTER §2,
  `architecture.md` and the glossary.
- **Diagrams are not checked here.** `/diagram-sync` owns every diagram (the Mermaid blocks in
  `architecture.md`, `design/architecture-diagrams.html`, `design/c4-map.html`). If the changes in scope touch anything a diagram shows,
  say so in one line in the report and recommend running `/diagram-sync`.

**Agent C — tracking and feature notes**
- `docs/Open-Pending.md`: items ADR-MASTER, an owner decision or the code has settled or done are still
  listed (propose deleting them, after confirming the answer is recorded elsewhere); leftover
  history (struck-through text, dated notes); open items in ADR-MASTER appear; *As of* date is current.
- `docs/Items to ask Kim About.md`: questions the owner or Kim answered are still listed (propose
  deleting them, after confirming the answer is recorded elsewhere).
- **Citations that no longer resolve**: references elsewhere (`docs/`, `FeatureDecriptions/`,
  `AI/implementation-plan.md`) to an Open-Pending section or a Kim question number whose item is
  gone or has moved, and live pointers to deleted files.
- `FeatureDecriptions/`: anything that contradicts ADR-MASTER, and business rules that exist
  only in ADR-MASTER or a living doc rather than in their feature file.
- **Citations of retired ADRs** (`ADR-0NN`) in living docs, specs, feature notes, `AI/implementation-plan.md`
  or code comments, outside ``` diagram blocks (those are `/diagram-sync`'s) and string literals.
- Retired terms still in live text — e.g. "staging", `api-checkin`, "canary" for the post-deploy
  check — outside the glossary's Retired terms section.

### 3. Verify before reporting

Helper agents over-report. Before listing an item, open the cited lines yourself and confirm it's
real. Drop anything that is:

- **anything in `docs/adr/retired/`** — frozen on purpose; never report it;
- already fixed, or a matter of taste rather than a contradiction.

## Phase 2 — Report, then stop

Use this format. Number items continuously across both groups so the owner can approve by number.

```
## doc-audit — <scope used>

### Mechanical fixes (no decision needed)
1. `docs/architecture.md:6` — *Last updated* says 2026-11-30; §7 changed since.
   → `**Last updated:** 2026-12-21`
2. ...

### Needs your decision
7. `docs/adr/ADR-MASTER.md:269` — §8 says X but §9 now says Y.
   Options: (a) ... (b) ... — recommend (a) because ...

### Checked, nothing to change
- one line per area checked clean
```

Rules for the list:
- Give the **exact proposed wording** for every mechanical fix, so approval means approving
  that text.
- Anything that needs a design choice, a guess about intent, or a new decision goes under
  *Needs your decision*, with a recommendation — never in the mechanical list.
- Spell out acronyms on first use in proposed text, and add new ones to the glossary as their
  own item.

Then end with: *Reply with the numbers to apply (e.g. "apply 1–4, 7"), or "all mechanical".* and
**stop**. Don't edit anything in the same turn.

## Phase 3 — Apply only what was approved

- Apply exactly the approved numbers. "All mechanical" means the mechanical group only. If an
  approval is ambiguous, ask.
- Follow the house style:
  - record a business rule in its feature file and an architecture decision in ADR-MASTER, split
    between them when a ruling has both parts;
  - change ADR-MASTER in place, stating the current position only; never edit `docs/adr/retired/`;
  - settle an Open-Pending item by deleting it, once its answer is recorded in a feature file
    (business logic), ADR-MASTER (architecture), a spec or the code; if it is recorded nowhere
    else, propose where to record it first, by that rule;
  - delete an answered Kim question the same way; when a whole section is answered, delete the
    section, heading and all, and reword every citation of it ("Kim §6") to point at where the
    answer is recorded (owner, 2026-12-22);
  - in any living document, state the current position only: no struck-through text, no dated
    change notes.
- If applying an item reveals something new, don't fix it — add it to the closing report as a
  new proposed item.
- Don't edit diagrams, regenerate `design/architecture-diagrams.html`, or republish the C4 map;
  that's `/diagram-sync`'s job.
- **Never commit.**

Close with a short report: what changed per file, any approved item that couldn't be applied and
why, and any new items found along the way, numbered for a follow-up approval.
