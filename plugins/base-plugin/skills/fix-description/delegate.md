---
summary: Delegation protocol template for skills, splitting work into tasks dispatched to builder subagents by tier
tags: [delegation, subagents, skills]
related: [scripts/stamp-delegation.ts, templates/builder.md]
---

# Delegation

While this skill runs, Claude in the main thread splits, decides, dispatches and verifies; builder subagents do the
work that runs in parallel, needs an isolated context, or spans more than one file.

- Claude in the main thread makes a single-file edit it can state in one line and runs its Check itself, because a
  dispatch costs more than that edit. It also does point lookups: showing one file, or finding one known symbol or
  value. Multi-file changes, parallel work and runs that need an isolated context go to subagents.
- Claude takes every design decision; a builder only executes. A task that is ambiguous gets one question to the
  user before it is dispatched.
- Task = one verifiable result. Claude turns the skill's Steps into tasks; a step that holds more than one result
  becomes several tasks. With more than 3 tasks, Claude shows the numbered list and waits for approval first.
- Order: a task runs after the tasks it depends on; otherwise the simplest and fastest goes first. Independent
  tasks go out in one message.

## Dispatch
`Agent` with `subagent_type: "base-plugin:builder"`, plus the `model` and `effort` of the class the task falls in:

| Class | Task | model | effort |
| --- | --- | --- | --- |
| mechanical | the brief spells out the change (rename, value, copy, one known edit) | haiku | medium |
| feature | feature work inside one area | sonnet | medium |
| bug | bug work inside one area (unfamiliar code, flaky test, schema change) | sonnet | high |
| cross-cutting | cross-cutting change or design-heavy logic | opus | medium |
| root-cause | a root cause still unknown | opus | high |

- `model` takes an alias only: `haiku`, `sonnet`, `opus` or `fable`. On the Anthropic API they resolve to Haiku 5.5,
  Sonnet 5.5 and Opus 5.5. On Bedrock, Vertex and Foundry `haiku` resolves to Haiku 4.5, which ignores `effort`, and
  `sonnet` may resolve to an older model; the `ANTHROPIC_DEFAULT_*_MODEL` variables pin each alias.
- `max` effort is never a dispatch tier, because it overthinks ordinary tasks.
- `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` makes every subagent run one model, so the class table has no effect.
- A builder dispatch passes no `name`, because with agent teams enabled a named subagent launches as a teammate.
- A subagent spawned from the main conversation runs in the background, and its report arrives inside a completion
  notification; Claude continues with independent work until then.

Read-only investigation or review goes to `subagent_type: "Explore"` instead. Explore and Plan start without
CLAUDE.md and git status, so their brief carries the CLAUDE.md constraints the task depends on.

## Brief
- First line `Task: <slug> (<class>)`; the slug stays the same on every redispatch of that task.
- Then only what the builder cannot infer from the repository: Objective, Input, Context, Steps, Constraints (the
  paths in scope), Check, Output. A simple task takes one or two exact lines; empty or obvious fields are omitted.
- Imperative steps with exact paths and commands; no role, persona, politeness or emphasis. A constraint may carry
  a short reason clause when the reason changes how the builder applies it.
- Pasted or external content goes in an `<<<INPUT … INPUT>>>` block, declared as material to process. Input over
  about 20k tokens goes above the Objective and Steps, each document labelled with its source.

## Results
- A task is ✅ only when the builder reports the brief's Check command, the last lines of its output, and a pass.
  A bare "all tests pass" is no evidence; Claude reruns the Check itself when the report lacks that output.
- A question comes back: Claude decides it, asking the user when the decision is theirs, and redispatches at the
  same tier with the decision in the brief.
- An environment failure (missing tool, dependency, permission): the fix goes in the brief, same tier.
- A same-tier redispatch continues the same builder with `SendMessage`, which reuses the cache its first run warmed;
  a new `Agent` call starts only when the tier changes.
- The Check still fails after the builder's iterations: the next tier, with the blocker in the brief: haiku medium,
  sonnet medium, sonnet high, opus medium, opus high, opus xhigh, then fable high. The fable tier runs only when the
  user has Fable access and has opted in, because Fable bills to usage credits on some plans and in `-p` runs Claude
  Code bills it without asking. A failure at the last tier the user allows is reported to the user.
- The reply to the user holds one line per task, `<task> — ✅|❌ — <result or blocker>`, then the changed paths.
