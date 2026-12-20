/**
 * @file Checks commit subjects, scopes and breaking footers in a git range, or one PR title, against rules.md Changelog
 * @tags ci, validation, changelog, commits
 * @related .claude/skills/review-marketplace/rules.md, .claude/skills/review-marketplace/review.ts, .github/workflows/validate.yml
 */
// Usage: check-commits.ts [--range <a..b>] [--title <text>]
// --range checks every commit: subject format, type, length, scope versus touched paths, and the breaking pair.
// --title checks the format of one pull request title only.
// Prints one "FAIL <check>: <detail>" line per problem and "ok" when nothing failed; exits 1 on any failure.
import { execFileSync } from 'node:child_process';
import { z } from 'zod';

const Args = z
  .strictObject({
    range: z.string().regex(/^[^\s-][^\s]*$/).optional(),
    title: z.string().min(1).optional(),
  })
  .refine((a) => a.range !== undefined || a.title !== undefined, { message: 'pass --range, --title or both' });

// One `git log` record: sha, subject, body, author name.
const Record = z.tuple([z.string().regex(/^[0-9a-f]{40}$/), z.string(), z.string(), z.string()]);
const Paths = z.array(z.string().min(1));

const TYPES = ['feat', 'fix', 'perf', 'docs', 'refactor', 'test', 'ci', 'chore', 'revert'];
const SUBJECT = /^([a-z]+)(?:\(([a-z0-9-]+)\))?(!)?: (\S.*)$/;
const RELEASE = /^chore\(release\):\s+[a-z0-9-]+ \d+\.\d+\.\d+(?: \(#\d+\))?$/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE: \S/m;
const BOT = 'github-actions[bot]';
const MAX_SUBJECT = 72;

const raw: Record<string, string | undefined> = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) raw[argv[i]?.replace(/^--/, '') ?? ''] = argv[i + 1];
const parsed = Args.safeParse(raw);
if (!parsed.success) {
  console.error(`usage: check-commits.ts [--range <a..b>] [--title <text>]: ${parsed.error.issues[0]?.message}`);
  process.exit(2);
}
const args = parsed.data;

const problems: string[] = [];
const fail = (check: string, detail: string): void => {
  problems.push(`FAIL ${check}: ${detail}`);
};

type Subject = { type: string; scope: string | undefined; bang: boolean };

// Checks the subject format shared by commits and titles; returns the parts when the shape parses.
function checkSubject(subject: string, label: (detail: string) => void): Subject | undefined {
  if (RELEASE.test(subject)) return { type: 'chore', scope: 'release', bang: false };
  // A squash merge appends the pull request number; it is not part of the changelog line.
  const bare = subject.replace(/ \(#\d+\)$/, '');
  const m = SUBJECT.exec(bare);
  if (!m) {
    label(`subject is not "<type>(<scope>)<!>: <summary>": ${subject}`);
    return undefined;
  }
  const [, type = '', scope, bang, summary = ''] = m;
  if (!TYPES.includes(type)) label(`type "${type}" is not one of ${TYPES.join(', ')}: ${subject}`);
  if (/^[A-Z]/.test(summary)) label(`summary starts with an uppercase letter: ${subject}`);
  if (/\.$/.test(summary)) label(`summary ends with a period: ${subject}`);
  if (bare.length > MAX_SUBJECT) label(`subject is ${bare.length} characters, at most ${MAX_SUBJECT}: ${subject}`);
  return { type, scope, bang: bang === '!' };
}

function git(gitArgs: string[]): string {
  return execFileSync('git', gitArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

// Checks the scope against the touched paths: plugin name, `catalog`, or `template` (or none).
function checkScope(scope: string | undefined, paths: string[], label: (detail: string) => void): void {
  if (!paths.length) return;
  const plugins = new Set<string>();
  const outside: string[] = [];
  for (const p of paths) {
    const m = /^plugins\/([^/]+)\//.exec(p);
    if (m?.[1]) plugins.add(m[1]);
    else outside.push(p);
  }
  if (plugins.size > 1) {
    label(`touches several plugins (${[...plugins].sort().join(', ')}); one commit touches one plugin`);
  } else if (scope === 'catalog') {
    const other = paths.filter((p) => p !== '.claude-plugin/marketplace.json');
    if (other.length) label(`scope "catalog" covers only .claude-plugin/marketplace.json, not ${other[0]}`);
  } else if (scope === undefined || scope === 'template') {
    if (plugins.size) label(`scope "${scope ?? ''}" is for paths outside plugins/, but plugins/${[...plugins][0]}/ changed`);
  } else if (outside.length || !plugins.has(scope)) {
    const where = outside[0] ?? `plugins/${[...plugins][0]}/`;
    label(`scope "${scope}" needs every changed path under plugins/${scope}/, but ${where} changed`);
  }
}

if (args.title !== undefined) {
  const title = args.title;
  checkSubject(title, (d) => fail('title', d));
}

if (args.range !== undefined) {
  let log: string;
  try {
    // Merge commits (including the one a pull request checkout synthesizes) are no changelog entries.
    log = git(['log', '--no-merges', '--format=%H%x00%s%x00%b%x00%an%x1e', args.range, '--']);
  } catch (e) {
    console.log(`FAIL range: git log ${args.range} failed: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
    process.exit(1);
  }
  for (const chunk of log.split('\x1e')) {
    if (!chunk.trim()) continue;
    const [sha, subject, body, author] = Record.parse(chunk.replace(/^\n/, '').split('\0'));
    const label = (detail: string): void => fail('commit', `${sha.slice(0, 7)} ${detail}`);
    const parts = checkSubject(subject, label);
    if (!parts) continue;
    const footer = BREAKING_FOOTER.test(body);
    if (parts.bang && !footer) label(`"!" needs a "BREAKING CHANGE: <what breaks and how to migrate>" footer: ${subject}`);
    if (footer && !parts.bang) label(`a BREAKING CHANGE footer needs "!" after the scope: ${subject}`);
    // Bot commits are exempt from the one-plugin rule.
    if (author === BOT) continue;
    const paths = Paths.parse(git(['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', sha]).split('\0').filter(Boolean));
    checkScope(parts.scope, paths, label);
  }
}

for (const line of problems) console.log(line);
if (!problems.length) console.log('ok');
process.exit(problems.length ? 1 : 0);
