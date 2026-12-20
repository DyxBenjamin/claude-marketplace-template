---
name: ship-plugin
description: 'Commits plugin changes on a branch, one conventional commit per plugin with the prefix that yields the
  intended version bump, and opens a pull request whose title the release workflow reads.'
when_to_use: 'Use when "publica el plugin", "haz el release", "commitea y abre el PR", "sube los cambios del
  plugin", "ship this plugin". Complement of review-marketplace: runs after it prints ok.'
argument-hint: '[plugin] [patch|minor|major]'
disable-model-invocation: true
---
# Ship plugin

Objective: the changes are committed on a non-default branch with a conventional subject per plugin, and an open
pull request into `main` carries the same conventional title.

Claude runs the Steps as `delegate.md` says.

## Steps
1. Run `.claude/skills/review-marketplace/review.sh`; any `FAIL` stops here and goes to `review-marketplace`.
2. Group the changed files (`git status --short`, or `git diff --name-only main...` on a branch) by plugin folder.
   The release workflow assigns a commit to a plugin by the paths it touches, so each plugin gets its own commit.
   Changes to `.claude-plugin/marketplace.json` entries use the scope `catalog`; changes outside `plugins/` use
   `template` (or no scope) with `feat:`, `fix:`, `ci:`, `docs:` or `chore:` and land in the root `CHANGELOG.md`.
3. Pick each plugin's prefix from what changed and from `$ARGUMENTS`, per the Changelog section of
   `.claude/skills/review-marketplace/rules.md`:
   - `fix(<plugin>):` or `perf(<plugin>):` gives a patch, for a correction that changes no interface.
   - `feat(<plugin>):` gives a minor, for a new skill, agent, hook, command or option.
   - `feat(<plugin>)!:` and a `BREAKING CHANGE:` footer give a major, for a renamed or removed skill or command, a
     changed `userConfig` key, or a hook that blocks what it allowed.
   - `docs:`, `refactor:`, `test:`, `ci:`, `chore:`, `revert:` release nothing on their own.
   When the user's intended bump and the changes disagree, Claude says so and asks which one holds.
4. On `main`, create a branch first: `<type>/<plugin>-<short-slug>`.
5. Commit each group with `git add <its paths>` and a subject `<type>(<plugin>): <what changed>`; the body says
   why. The commit message ends with the attribution lines the session requires.
6. Ask before pushing, because a push and a pull request are visible to others. Then `git push -u origin <branch>`
   and `gh pr create --base main --title "<the commit subject>" --body "<what and why>"`. With several plugins,
   the title takes the highest bump. Squash merges keep only the PR title, which becomes the changelog line.
7. Tell the user what follows the merge: the release workflow opens one release PR per bumped plugin; merging it
   bumps `plugin.json`, writes the changelog, and tags the plugin release `<plugin>--v<version>`. Dependency
   ranges on the plugin resolve against that tag form.

## Output
- Conventional commits on a branch. Check:
  `node .claude/skills/review-marketplace/check-commits.ts --range main..HEAD` prints `ok`, and
  `git branch --show-current` is not `main`.
- Pull request open with a conventional title. Check:
  `node .claude/skills/review-marketplace/check-commits.ts --title "$(gh pr view --json title -q .title)"`
  prints `ok`.
