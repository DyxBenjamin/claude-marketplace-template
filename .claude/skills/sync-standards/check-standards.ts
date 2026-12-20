/**
 * @file Validates the standards.json and facts.json ledger with zod, its repo paths and sync dates; --online diffs the docs index
 * @tags standards, validation, zod, docs-sync
 * @related .claude/skills/sync-standards/standards.json, .claude/skills/sync-standards/facts.json, .claude/skills/sync-standards/SKILL.md
 */
// Usage: node check-standards.ts [--online]. Validates standards.json (index, areas, outOfScope) and facts.json (facts,
// deferred, syncs) against the schemas below, the repo files they name, the cross-file area references and the sync dates. With --online it also diffs the Claude Code docs
// index against the areas' sources and the outOfScope pages.
// Prints one "FAIL standards: <detail>" line per problem, "WARN standards: <detail>" lines that do not fail, "NEW"
// and "GONE" lines for index drift, and "ok" when nothing failed; exits 1 on any failure.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const Args = z.array(z.literal('--online')).max(1);

const Kebab = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const Url = z.url({ protocol: /^https$/ });
const NonEmpty = z.string().min(1);
const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => new Date(d).toISOString().slice(0, 10) === d, 'not a calendar date');
const RepoPath = NonEmpty.refine((p) => !path.isAbsolute(p) && !p.split('/').includes('..'), 'not repo-relative');

const Area = z.strictObject({
  id: Kebab,
  extract: NonEmpty,
  sources: z.array(Url).min(1),
  files: z.array(RepoPath).min(1),
});
const OutOfScope = z.strictObject({ page: z.string().regex(/^[a-z0-9/_-]+\*?$/), reason: NonEmpty });
const Fact = z.strictObject({
  id: Kebab,
  area: NonEmpty,
  statement: NonEmpty,
  source: Url,
  quote: z.string().optional(),
  verified: IsoDate,
});
const Deferred = z.strictObject({ id: Kebab, area: NonEmpty, change: NonEmpty, reason: NonEmpty, since: IsoDate });
const Sync = z.strictObject({
  date: IsoDate,
  model: z.string().regex(/^claude-[a-z0-9-]+$/),
  claudeCode: z.string().regex(/^\d+\.\d+\.\d+$/),
  summary: NonEmpty,
});
const Standards = z.strictObject({ index: Url, areas: z.array(Area), outOfScope: z.array(OutOfScope) });
const Facts = z.strictObject({
  facts: z.array(Fact),
  deferred: z.array(Deferred),
  syncs: z.array(Sync),
});

const HOSTS = new Set([
  'code.claude.com',
  'platform.claude.com',
  'docs.claude.com',
  'www.anthropic.com',
  'anthropic.com',
  'www.schemastore.org',
  'json.schemastore.org',
]);
const DOCS_PREFIX = '/docs/en/';
const STALE_DAYS = 90;
const FETCH_TIMEOUT_MS = 30_000;

const online = Args.parse(process.argv.slice(2)).length === 1;
const root = path.resolve(import.meta.dirname, '../../..');
const today = new Date().toISOString().slice(0, 10);
let fails = 0;
const fail = (detail: string): void => {
  console.log(`FAIL standards: ${detail}`);
  fails++;
};
const warn = (detail: string): void => console.log(`WARN standards: ${detail}`);
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// Maps a code.claude.com docs URL to its page path ("plugins/create"), or null for any other URL.
function pageOf(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.hostname !== 'code.claude.com' || !u.pathname.startsWith(DOCS_PREFIX)) return null;
  const page = u.pathname.slice(DOCS_PREFIX.length).replace(/\/+$/, '').replace(/\.md$/, '');
  return page || null;
}

const inScopeMatch = (page: string, pattern: string): boolean =>
  pattern.endsWith('*') ? page.startsWith(pattern.slice(0, -1)) : page === pattern;

function loadFile<T extends z.ZodType>(file: string, schema: T): z.infer<T> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, file), 'utf8'));
  } catch (e) {
    fail(`${file} unreadable: ${reason(e)}`);
    return null;
  }
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) fail(`${file} ${issue.path.join('.') || '$'}: ${issue.message}`);
  return null;
}

type Standards = z.infer<typeof Standards>;
type Facts = z.infer<typeof Facts>;

function duplicates(ids: string[]): string[] {
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
}

function checkLedger(s: Standards, l: Facts): void {
  const areaIds = new Set(s.areas.map((a) => a.id));
  for (const id of duplicates(s.areas.map((a) => a.id))) fail(`duplicate area id ${id}`);
  for (const id of duplicates(l.facts.map((f) => f.id))) fail(`duplicate fact id ${id}`);
  for (const f of l.facts) if (!areaIds.has(f.area)) fail(`fact ${f.id} names unknown area ${f.area}`);
  for (const d of l.deferred) if (!areaIds.has(d.area)) fail(`deferred ${d.id} names unknown area ${d.area}`);

  for (const a of s.areas) {
    for (const file of a.files) {
      if (!fs.existsSync(path.join(root, file))) fail(`area ${a.id}: file ${file} does not exist`);
    }
  }

  const urls = [s.index, ...s.areas.flatMap((a) => a.sources), ...l.facts.map((f) => f.source)];
  for (const url of new Set(urls)) {
    if (!HOSTS.has(new URL(url).hostname)) fail(`host of ${url} is not an official Claude documentation host`);
  }

  const dated: [string, string][] = [
    ...l.facts.map((f): [string, string] => [`fact ${f.id} verified`, f.verified]),
    ...l.deferred.map((d): [string, string] => [`deferred ${d.id} since`, d.since]),
    ...l.syncs.map((x): [string, string] => ['sync date', x.date]),
  ];
  for (const [label, date] of dated) if (date > today) fail(`${label} ${date} is in the future`);

  for (let i = 1; i < l.syncs.length; i++) {
    if (l.syncs[i - 1]!.date > l.syncs[i]!.date) {
      fail(`syncs not sorted ascending by date: ${l.syncs[i - 1]!.date} before ${l.syncs[i]!.date}`);
    }
  }

  const last = l.syncs.at(-1);
  if (last) {
    for (const f of l.facts) {
      if (f.verified < last.date) fail(`fact ${f.id} verified ${f.verified} before last sync ${last.date}; re-verify or delete it`);
    }
  }
}

function reportSync(l: Facts): void {
  const last = l.syncs.at(-1);
  if (!last) {
    console.log('last sync: none');
    warn('no sync recorded; run sync-standards');
    return;
  }
  console.log(`last sync: ${last.date} ${last.model} Claude Code ${last.claudeCode}`);
  const age = (Date.parse(today) - Date.parse(last.date)) / 86_400_000;
  if (age > STALE_DAYS) warn(`last sync ${last.date} is older than ${STALE_DAYS} days; run sync-standards`);
}

function warnOnInstalledVersion(l: Facts): void {
  const last = l.syncs.at(-1);
  if (!last) return;
  const r = spawnSync('claude', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  if (r.status !== 0) return;
  const installed = /\d+\.\d+\.\d+/.exec(r.stdout)?.[0];
  if (installed && installed !== last.claudeCode) {
    warn(`Claude Code ${installed} installed, last sync on ${last.claudeCode}; run sync-standards`);
  }
}

// Diffs the docs index against the pages the areas and outOfScope entries claim.
async function checkIndex(s: Standards): Promise<void> {
  let body: string;
  try {
    const res = await fetch(s.index, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = z.string().parse(await res.text());
  } catch (e) {
    fail(`index unreachable: ${reason(e)}`);
    return;
  }
  const listed = new Set<string>();
  for (const url of body.match(/https:\/\/code\.claude\.com\/docs\/en\/[^\s)\]>"'`<]*/g) ?? []) {
    const page = pageOf(url);
    if (page) listed.add(page);
  }
  const sourcePages = new Map<string, string>();
  for (const a of s.areas) {
    for (const url of a.sources) {
      const page = pageOf(url);
      if (page) sourcePages.set(url, page);
    }
  }
  const claimed = new Set(sourcePages.values());
  const unclaimed = [...listed]
    .filter((p) => !claimed.has(p) && !s.outOfScope.some((o) => inScopeMatch(p, o.page)))
    .sort();
  for (const page of unclaimed) {
    console.log(`NEW https://code.claude.com${DOCS_PREFIX}${page}`);
    fails++;
  }
  for (const [url, page] of sourcePages) {
    if (listed.has(page)) continue;
    console.log(`GONE ${url}`);
    fails++;
  }
}

const standards = loadFile('standards.json', Standards);
const ledger = loadFile('facts.json', Facts);
if (standards && ledger) {
  reportSync(ledger);
  warnOnInstalledVersion(ledger);
  checkLedger(standards, ledger);
  if (online) await checkIndex(standards);
}
if (!fails) console.log('ok');
process.exit(fails ? 1 : 0);
