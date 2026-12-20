---
summary: Defines the model pass that improves checks, delegation tiers, register and descriptions with evidence
tags: [standards, delegation, skills, docs-sync]
related: [.claude/skills/sync-standards/SKILL.md, .claude/skills/review-marketplace/rules.md, templates/delegate.md]
---

# Model pass

Step 4 of `SKILL.md`. The docs say what Claude Code supports; this pass is where the running model improves the
template with what it does better than the model of the last sync. Each sync leaves the template at least as
strict and as clear as it found it.

## Inputs
- The running model's own prompting page, read first
  (`https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-<family-version>`),
  then the general guidance in the `prompting` area and the model's overview page
  (`https://platform.claude.com/docs/en/models/<family-version>/overview`), all read in this run.
- The output of `/doctor prompt-audit`, which flags instructions written for older models; Claude asks the user to
  run it and paste the result, since it is an interactive command.
- The last `syncs` entry: a different model ID means this pass reads every instruction file, not only the ones
  the deltas touch.
- Evidence of failures, when present: `.claude/delegate/runs.jsonl` (tasks that escalated a tier or failed),
  eval results under `plugins/*/evals/results/`, `WARN` lines of `review.sh`, and `git log --format=%s -30` for
  repeated `fix:` commits on the same skill or check.

## Targets
1. Mechanical checks. A prose rule in `rules.md` that a script could decide becomes a check in `check-rules.ts`
   or `check-skills.ts`; this is the strongest improvement, since it keeps holding after the model changes.
2. Delegation tiers. The class table in `templates/delegate.md` and the defaults in `templates/builder.md` follow
   the current lineup: the cheapest model and effort that passes each class, from the `models` area facts and the
   escalation evidence.
3. Instruction register. Skills, agents and templates follow the prompting guidance of the running model:
   third-person native register, one objective, exact paths, a check per result, no emphasis the guidance says
   the model over-weights.
4. Retrieval surface. Each `description` and `when_to_use` states the result first and the user's literal phrases,
   and distinguishes the skill from its nearest neighbor.
5. Coverage. A capability the docs add and that a marketplace author would ship gets a spec in
   `components.md` or a skill, offered as a task rather than added unasked.

## Each improvement
- States what changes, in which file, the evidence (a guidance quote with its URL, or the failure it fixes) and
  the check that proves it.
- Without evidence it is not a task; it is one line in the report.
- A guidance quote that names a model other than the running model or the delegated tier's model is measured on
  that model only, so it needs an eval result before it changes a file.
- It never loosens a limit or deletes a rule unless the user approves that task.
