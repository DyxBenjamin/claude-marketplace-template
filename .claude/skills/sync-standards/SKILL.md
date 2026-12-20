---
name: sync-standards
description: 'Brings the template in step with current Claude standards (Claude Code docs, plugin and skill formats,
  naming, model IDs, prompting guidance), applies the running model''s improvements, and records each verified
  fact and the sync in the ledger.'
when_to_use: 'Use when "revisa los estándares de Claude", "actualiza la plantilla", "mantenimiento del repo",
  "salió un modelo nuevo", "nueva versión de Claude Code", "sync standards", or review-marketplace prints WARN
  standards. Complement of review-marketplace: that checks the repo against its rules, this the rules against Claude.'
argument-hint: '[area ...]'
---
# Sync standards

Objective: every area in `standards.json` is verified against its official sources today, each drift is fixed in
the template or recorded in `deferred`, and the sync (date, model ID, Claude Code version) is recorded, with
`check-standards.ts --online` and `review.sh` both printing `ok`.

Claude runs the Steps as `delegate.md` says.

## Files
- `standards.json`: the ledger index. `areas` maps official sources to the repo files they govern and says what to
  extract; `outOfScope` lists docs pages the template does not cover, with the reason.
- `facts.json`: the ledger records. `facts` holds each verified standard with its source URL and date; `deferred`
  holds drift left unfixed on purpose; `syncs` records each run. `check-standards.ts` holds the schema of both
  files and is the only definition of it.
- `research.md`: the research brief for one area and the shape of the facts and deltas it returns (step 3).
- `improve.md`: the model pass, what the running model improves beyond the docs and the evidence each item needs
  (step 4).

## Steps
1. Run `node .claude/skills/sync-standards/check-standards.ts --online`. It prints the last sync, `FAIL` and `WARN`
   lines, `NEW <page>` for each docs index page no area or `outOfScope` entry claims, and `GONE <url>` for each
   source the index no longer lists. Note `claude --version` and the session's exact model ID for step 7.
2. Settle the index: each `NEW` page joins the `sources` of the area it governs, or `outOfScope` with a one-line
   reason; a page that adds a capability with no area yet gets a new area with its `files` and `extract`. Each
   `GONE` source is replaced by the page that took its content (a moved page, never a silent drop). Rerun step 1
   until it prints no `NEW` and no `GONE`.
3. Research every area (only the areas in `$ARGUMENTS` when given), one read-only task per area dispatched
   together, each with the brief in `research.md`. Each returns verified facts and the deltas between those facts
   and the area's `files`, every item with its source URL and a verbatim quote.
4. Run the model pass in `improve.md`: the running model reads the prompting guidance and its own model's
   overview page, plus the repo's evidence, and lists improvements, each tied to a guidance line or an
   observed failure.
5. Merge the deltas and improvements into one numbered task list, deduplicated, each task with its file, the
   change, its delegation class and the check that proves it. Show it and wait for the user's approval; a task
   the user declines goes to `deferred` with the reason and today's date.
6. Apply the approved tasks per `delegate.md`. A task that changes a rule in `rules.md` changes its mechanical
   check (`check-rules.ts`, `check-skills.ts`) in the same task; a change under `templates/` is followed by
   `npm run stamp`; a renamed field or path is changed everywhere `git grep` finds it.
7. Update `facts.json` (and `standards.json` for index changes): every fact re-verified carries today's date; a
   fact no longer true is rewritten from the new source or deleted; a fixed `deferred` item is deleted; a new
   `syncs` entry holds today's date, the exact model ID, the Claude Code version and a one-line summary.
8. Run `node .claude/skills/sync-standards/check-standards.ts --online` and
   `.claude/skills/review-marketplace/review.sh`; fix until both print `ok`.
9. Report one line per task (`<task> — ✅|❌ — <result>`), the `deferred` items, and the next skill: `ship-plugin`
   when a plugin changed, a `chore:` or `docs:` commit when only repo tooling changed.

## Rules
- A fact comes from an official source fetched in this run (code.claude.com, platform.claude.com, anthropic.com,
  json.schemastore.org), never from model memory; a claim no source confirms is reported as unverified.
- The template follows the docs; where the repo is deliberately stricter (single-objective skills, zod, no
  `commands/`), the strict rule stays and only a contradiction with the docs is drift.
- Facts and docs are written in English, in the present tense, with no history; `syncs` is the only record.
- A check is never loosened, and a rule never deleted, without the user's decision on that task.

## Output
- Ledger current. Check: `node .claude/skills/sync-standards/check-standards.ts --online` exits 0, prints `ok`
  and a last sync dated today.
- Template valid after the changes. Check: `.claude/skills/review-marketplace/review.sh` prints `ok`.
