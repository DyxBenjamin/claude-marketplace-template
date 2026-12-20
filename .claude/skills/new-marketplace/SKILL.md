---
name: new-marketplace
description: 'Fills the template identity (marketplace name, owner, plugin authors, install lines) so no CHANGE_ME
  placeholder is left and strict validation passes.'
when_to_use: 'Use when "configura el marketplace", "usé el template", "reemplaza los CHANGE_ME", "set up this
  marketplace", "rename the marketplace". Complement of new-plugin: runs once, before it.'
argument-hint: '[marketplace-name] [owner/repo]'
---
# New marketplace

Objective: no `CHANGE_ME` left outside `.claude/skills/`, and `claude plugin validate . --strict` passes.

Claude runs the Steps as `delegate.md` says.

## Steps
1. List the placeholders: `git grep -n CHANGE_ME -- ':!.claude/skills'`.
2. Prefill the answers from `$ARGUMENTS`, `git config user.name`, `git config user.email` and
   `git remote get-url origin`. Ask once, in one message, for what is still missing: marketplace name, owner name
   and email, GitHub `owner/repo`. Plugin authors default to the owner.
3. Check the marketplace name: letters, digits, `.`, `_`, `-`, starting with a letter or digit, no `..`, at most 128
   characters (Claude Desktop rejects longer names). It must be ASCII and must not be a name in the Reserved names
   section of https://code.claude.com/docs/en/plugins/marketplace-reference (official, community and directory
   names such as `claude-plugins-official`, `anthropic-marketplace`, `claude-community`), unless the marketplace is
   sourced from github.com/anthropics/. It must not differ from a reserved name only by a trailing dot or by a
   symbol other than `_` in place of a hyphen, and must not be `inline`, `builtin`, `skills-dir`, `synced`,
   `claude-plugin-test`, a JavaScript object member name, `org`, `org-provisioned`, `unknown`, or start with
   `claudeai-`. `validate` passes exact official names and Claude Code refuses them only when a user adds the
   marketplace, so this step is the only guard; impersonating names fail `validate`.
4. Replace every placeholder in place:
   - `.claude-plugin/marketplace.json`: `name`, `owner.name`, `owner.email`, and a `description` of this marketplace.
   - Each `plugins/*/.claude-plugin/plugin.json`: `author.name`, `author.email`.
   - `CLAUDE.md`: the `author` of the `plugin.json` template.
   - `scripts/generate-release-config.ts`: `ROOT_COMPONENT` becomes the marketplace name, so the root package `.`
     in `release-please-config.json` tags its releases `<marketplace-name>--v<version>`.
   - `README.md`: the install lines become `/plugin marketplace add <owner/repo>` and
     `/plugin install <plugin>@<marketplace-name>`, plus the one-step forms
     `claude plugin install <plugin> --marketplace <owner/repo>` (shell) and
     `/plugin install <plugin> --marketplace <owner/repo>` (session). Users without a GitHub SSH key set
     `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`. Remove the Setup section: it describes the template, not this marketplace.
5. Run `npm ci` first, then `node scripts/generate-release-config.ts`, then `claude plugin validate . --strict`.
   Fix until it passes.
6. Tell the user the GitHub settings no file can set:
   - Settings → Actions → General: allow all actions, workflow permissions "Read and write", and "Allow GitHub
     Actions to create and approve pull requests". Without them the release workflow fails with a 403.
   - `main` without rules that require a PR, signed commits or linear history: the release bot pushes to it.
   - Repository secret `ANTHROPIC_API_KEY`, only if the Evals workflow will run.
   - Distribution paths: `claude plugin marketplace add <owner/repo> --scope project` with the written
     `.claude/settings.json` committed; managed settings `extraKnownMarketplaces` plus `enabledPlugins` with
     `"autoUpdate": true`; claude.ai Organization settings sync (Team/Enterprise; private or internal repo; plugins
     with a top-level `bin/` are rejected).
   - Background auto-update is off by default for third-party marketplaces and `marketplace.json` cannot turn it on:
     users enable it in `/plugin` → Marketplaces, or managed settings set `"autoUpdate": true`.

## Output
- Identity filled and the catalog valid. Check:
  `! git grep -q CHANGE_ME -- ':!.claude/skills' && claude plugin validate . --strict`
