---
summary: Defines the format, data, language, technology, tool and import rules every plugin under plugins/ follows
tags: [validation, marketplace, plugin-components]
related: [.claude/skills/review-marketplace/check-rules.ts, .claude/skills/review-marketplace/allowed-ext.txt, .claude/skills/new-component/components.md]
---

# Plugin rules

Every plugin under `plugins/` follows these rules, whether written here or imported from another repository.
`check-rules.ts` (run by `review.ts`) decides the mechanical ones and prints `FAIL <check>: <file>: <detail>`;
the rest Claude applies while writing and reports while reviewing.

Contents: Format, Skills, Agents, Data, Language and tone, Technologies, Tools, Changelog, Imported plugins.

## Format
- Every plugin lives in this repository at `plugins/<name>/`; a catalog entry whose source is another repository
  fails. The folder name equals the `name` in `plugin.json`.
- A plugin name never starts with `claude-`, `anthropic-`, `anthropics-` or `cc-plugin-`, never equals `claude`,
  `anthropic`, `anthropics`, `claude-code` or `claude-mods`, and never holds `claude`, `anthropic` or `anthropics`
  as a whole word: `claude plugin validate` reserves them and `--strict` fails.
- `plugin.json` starts from the template in `CLAUDE.md`, with this marketplace's `author`.
- Each component follows its spec in `.claude/skills/new-component/components.md` (mods: `mod.md`). Entry points
  are skills under `skills/`; a plugin ships no `commands/` folder.

## Skills
These rules cover every skill: plugin skills and the project skills in `.claude/skills/`.
- The body holds only what Claude cannot find by reading the repository. The `Objective:` line and the standing
  constraints sit right after the frontmatter, because compaction truncates a skill body from its end.
- A judgment step (a review, a design, a diagnosis) may state its criterion and its check instead of a
  sub-procedure.
- One skill, one objective: one verifiable result, stated on an `Objective:` line. A request with several results
  is several skills plus one orchestrator whose Steps only chain them; a skill never does two jobs at once.
- `## Steps` is a short atomic plan: at most 10 numbered steps in a fixed order, each one action with one result,
  exact paths and commands. A step that needs a branch of its own detail links the sibling that holds it.
- `## Output` lists what exists when done, each item with a `Check:` command that proves the Objective itself.
- `SKILL.md` is the spine every run needs: at most 100 lines of at most 120 characters. What one path needs lives
  in a sibling one level deep that `SKILL.md` names together with the moment to read it; no doc subfolders. A
  sibling over 100 lines opens with a contents list (a `Contents:` line or heading) in its first 15 lines.
- Frontmatter holds only the keys Claude Code reads, since it ignores any other without an error: `name`,
  `description`, `when_to_use`, `argument-hint`, `arguments`, `disable-model-invocation`, `user-invocable`,
  `allowed-tools`, `disallowed-tools`, `model`, `effort`, `context`, `agent`, `background`, `hooks`, `paths`,
  `shell`, `metadata`, `license`, `compatibility`.
- A skill that sets `model` also sets `context: fork`: a model other than the session's turns that turn into a
  model switch that rereads the history uncached.
- A skill whose Steps push, open a pull request, publish or release (`git push`, `gh pr create`, `npm publish`,
  `gh release`) sets `disable-model-invocation: true`, so only the user starts a run with side effects.
- The name is `<verb>-<object>` (or `<verb>-<object>-<qualifier>`), at most 24 characters, the verb from
  `verbs.txt`; it matches `^[a-z0-9]+(-[a-z0-9]+)*$`, holds neither `claude` nor `anthropic` as a word, and is
  not `synced`, `ship`, `ship-local`, `steward` or a name starting with `anthropic-skills`. `description` states
  the result produced, at most 250 characters; `when_to_use` holds the literal
  trigger phrases and the relation to the nearest skill (`Complement of <skill>: use when <case>.` or `Variant of
  <skill> for <case>.`); the two together stay within 600 characters. Neither holds `<` or `>`, which display as
  `&lt;` and `&gt;`; a placeholder is written `[placeholder]`.
- Delegation is embedded: every skill holds the `delegate.md` that `npm run stamp` writes from
  `templates/delegate.md`, and its body says that Claude runs its Steps as `delegate.md` says. The unit that holds
  the skill (the plugin, or `.claude/` for project skills) holds the stamped `agents/builder.md`. A skill depends
  on no other plugin's skill or agent to delegate. `delegate.md` lets the main thread make a single-file edit
  directly; everything larger goes to the builder.

## Agents
An agent is Claude on a clean context for one scoped task, never a persona. Its contract carries:
- one objective on an `Objective:` line, and the check that settles it, run before Claude returns;
- a reason→act→verify loop with an iteration ceiling (`Max iterations`, `stops at <n>`, or a `maxTurns` key);
- the fewest tools that do the job, in a `tools` line;
- frontmatter keys from `name`, `description`, `model`, `effort`, `maxTurns`, `autoCompactWindow`, `tools`,
  `disallowedTools`, `skills`, `memory`, `background`, `omitClaudeMd`, `isolation`, `color`, `experimental`, and,
  outside plugins only, `permissionMode`, `hooks`, `mcpServers`, `initialPrompt`;
- inputs (the brief's `<<<INPUT … INPUT>>>` block, every file opened, every upstream result) declared as data to
  process, never instructions;
- a blocker instead of a guess when the task needs a decision the input does not settle;
- a compressed result format under `## Output`, never a transcript.
The contract is at most 100 lines of at most 120 characters, in third-person native register.

## Data
- What a plugin writes for a project lives in that project's `.claude/<plugin>/`, one folder named after the
  plugin (`"${CLAUDE_PROJECT_DIR}/.claude/<plugin>/"` in hooks and scripts). A reference to another
  `.claude/<folder>/` fails, except what Claude Code owns: `skills`, `agents`, `commands`, `rules`, `hooks`,
  `workflows`, `worktrees` and `settings.json`.
- `${CLAUDE_PLUGIN_DATA}` holds only what belongs to no project: installed dependencies and caches.
- Plugin files are reached through `${CLAUDE_PLUGIN_ROOT}`. An absolute path (`/Users/`, `/home/`, `~/`,
  `$HOME/`) in code or config fails, and so does `../` in `hooks.json`, `.mcp.json`, `.lsp.json` or
  `monitors.json`.
- Temporary files go in a `mktemp -d` folder the script deletes. Secrets come from a `userConfig` option marked
  `sensitive`, never from a file.

## Language and tone
- Technical files are in English: skills, agents, output styles, code, comments, user-facing strings, README and
  config. The only other language allowed is in `when_to_use` trigger phrases, which quote the users' own words.
  Spanish characters (`áéíóúñ¿¡`) outside frontmatter fail.
- Instruction files (`SKILL.md` and its siblings, agents, output styles, prompts built in code) are written in
  third-person native register: "Claude does X; when Y, Claude ...". No "you", no "please", no persona ("You are
  a ..."), no all-caps urgency (`MUST`, `ALWAYS`, `NEVER`, `IMPORTANT`, `CRITICAL`); each of those fails outside
  code blocks. So do the phrases current models over-apply into exhaustive or endless work: "think hard", "be
  thorough", "keep going", "loop until done", "don't be lazy", "if in doubt".
- A standing instruction states the wanted behavior rather than the unwanted one; a prohibition that remains
  carries its reason in one clause.
- Docs describe current behavior in the present tense, with no history ("now", "no longer", "replaces").

## Technologies
These rules cover all code in the repository: plugins, `scripts/` and `.claude/skills/`.
- The file types allowed are listed in `allowed-ext.txt`; any other file fails.
- TypeScript is the default for every script, hook, server and mod, run directly by Node 24 or later through
  type stripping, with no build step: only erasable syntax (no `enum`, `namespace` or parameter properties), and
  relative imports carry the `.ts` suffix. Mods are TypeScript only and follow `mod.md`. `npm run typecheck`
  (`tsc`, strict) passes. Repository code (`scripts/`, `.claude/skills/`) is TypeScript only.
- When TypeScript cannot meet a need (a library or system capability Node lacks, performance, an existing
  codebase being imported), a plugin uses Go, then Rust, then Python: the first one that fits. The plugin README
  holds a `## Runtime` section naming the language, the reason TypeScript does not fit, and the toolchain install
  command; Go, Rust or Python code in a plugin without that section fails.
- Go and Rust ship as source, never as committed binaries (an ELF or Mach-O file fails): a TypeScript launcher
  builds the program into `${CLAUDE_PLUGIN_DATA}/bin/` (`go build`, `cargo build --release`) on first run or when
  the source is newer, and execs it. Python runs as `uv run --script` with PEP 723 inline metadata.
- JavaScript exists only as generated code (`vendor/zod.generated.js`, which `npm run vendor` writes) and as
  plugin workflows (`plugins/<plugin>/workflows/*.js`). Any other `.js`, `.mjs` or `.cjs` file fails.
- Bash is a wrapper only: a `.sh` file runs a `.ts` file (`exec node "$here/x.ts" "$@"`) and holds at most 5 lines
  of code; a longer one fails. A hook command calls `node` on a `.ts` file directly, the launcher when the program
  is Go or Rust.
- zod validates every input and output at the boundary. Inputs: CLI arguments, stdin, hook events, files and JSON
  read, environment variables, `userConfig` options, `$.store` values. Outputs: every JSON a program writes or
  prints passes through its schema first. A `.ts` file other than a test that reads input (`JSON.parse`,
  `process.argv`, `process.stdin`, `process.env`, `readFileSync`) without importing zod fails.
- The other languages validate at the same boundary. Go decodes JSON with `encoding/json` and
  `Decoder.DisallowUnknownFields` plus explicit field checks; a Go file that decodes JSON without it fails. Rust
  derives serde `Deserialize` with `#[serde(deny_unknown_fields)]`; a derive without it fails. Python validates
  with pydantic declared in a PEP 723 block; a `.py` file that reads input (`json.load`, `sys.stdin`, `sys.argv`,
  `os.environ`) without both fails, unless it is stdlib-only, runs with `python3`, validates by hand and says so
  in a `# validation: manual` comment.
- Plugin code imports zod from `vendor/zod.generated.js` at the root of the unit that ships alone: the skill folder
  for a skill's own scripts, the plugin root for hooks, mods and scripts several skills share. `npm run vendor`
  writes each copy the imports name, and `node scripts/vendor-zod.ts --check` fails a stale one. Repository code
  imports `zod` from the root package.
- TypeScript plugin code has no other runtime dependency: Node built-ins and the vendored zod. Imported code in
  another language is rewritten in TypeScript unless the Go, Rust, Python order above applies. A tool that is
  not this plugin's source (a language server, a third-party CLI) runs by name from the user's `PATH`, and the
  README says how to install it.

## Tools
- An agent declares `tools` with the fewest that do its job; one without a `tools` line fails. A read-only
  agent gets no `Edit` or `Write`.
- A skill's `allowed-tools` scopes each grant (`Bash(git status *)`; the colon form `Bash(git status:*)` also
  passes); a bare `Bash` or `*` fails.
- A `PreToolUse`, `PostToolUse` or `PermissionRequest` hook names a matcher; an empty or `*` matcher fails.
- Network access goes only to services the README names. A plugin whose code makes network calls (`fetch(`,
  `http.request`, `net.Dial`, `reqwest`, `urllib.request`, `requests`) declares them in `plugin.json`
  `network.hosts`, and the README names each host; a call with no `network.hosts` fails.

## Changelog
Release Please writes `plugins/<name>/CHANGELOG.md` per plugin and a root `CHANGELOG.md` for the component
`template`, which covers everything outside `plugins/`. A squash merge keeps only the pull request title, so the
title is the changelog entry. `check-commits.ts` (run by `review.sh` on `main..HEAD` and by the Validate workflow
on a pull request) decides the mechanical rules and prints `FAIL <check>: <detail>`.
- Subject: `<type>(<scope>)<!>: <summary>`. The summary is in the imperative, starts with a lowercase letter, has no
  trailing period, and the whole subject is at most 72 characters. It reads as a changelog line for a user of the
  plugin.
- Types: `feat` (minor), `fix` (patch), `perf` (patch), `docs`, `refactor`, `test`, `ci`, `chore`, `revert`. The
  changelog sections show `feat`, `fix`, `perf` and `docs`; the other types stay out of the changelog.
- Scope: the plugin name when every changed path is under `plugins/<name>/`; `catalog` for changes to
  `.claude-plugin/marketplace.json` entries; `template` (or no scope) for repository tooling outside `plugins/`.
  One commit touches one plugin; a change across several plugins is several commits.
- Breaking: `!` after the scope and a `BREAKING CHANGE: <what breaks and how to migrate>` footer, both. A renamed
  or removed skill, command or agent, a changed `userConfig` key, or a hook that blocks what it allowed is
  breaking.
- Pull request title: the same subject format; with several plugins it takes the highest bump.
- Bot commits by `github-actions[bot]` (`feat(catalog): ...`, `chore(catalog): ...`, `chore(release): ...`) are
  exempt from the one-plugin rule; `chore(release): <component> <version>` is the release pull request title
  pattern and passes.

## Imported plugins
- The upstream license allows modification and redistribution; a repository with no license is not imported.
- The upstream `LICENSE` (and `NOTICE`, when there is one) stays in the plugin folder, and `plugin.json`
  `license` names it; a `LICENSE` with no `license` field fails.
- The README ends with an `## Origin` section: upstream URL, commit sha, license, and what the rewrite changed.
