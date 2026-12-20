/**
 * @file Checks plugins, repository code and the catalog against the mechanical rules.md rules; prints FAIL lines
 * @tags validation, marketplace, ci
 * @related .claude/skills/review-marketplace/rules.md, .claude/skills/review-marketplace/allowed-ext.txt, .claude/skills/review-marketplace/review.ts
 */
// Usage: check-rules.ts [repo root] [plugin dir...]. Checks the mechanical rules of rules.md on each plugin
// (all of plugins/ when none is named) and on the catalog; with no plugin named it also checks the technology
// rules on scripts/ and .claude/skills/, and the skill and agent rules on .claude/skills/ and .claude/agents/.
// Prints "FAIL <check>: <file>: <detail>" per violation; exits 1 on any.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { checkAgent, checkSkillDir, loadVerbs } from './check-skills.ts';

const Args = z.object({ root: z.string().default('.'), named: z.array(z.string()) });
const PluginManifest = z.looseObject({
  name: z.string().optional(),
  license: z.unknown().optional(),
  network: z.looseObject({ hosts: z.array(z.string()).optional() }).optional(),
});
const Catalog = z.looseObject({
  plugins: z.array(z.looseObject({ name: z.unknown(), source: z.unknown() })).optional(),
});
const HookGroups = z.array(z.looseObject({ matcher: z.unknown().optional() }));
const HooksFile = z.looseObject({
  hooks: z.looseObject({
    PreToolUse: HookGroups.optional(),
    PostToolUse: HookGroups.optional(),
    PermissionRequest: HookGroups.optional(),
  }).optional(),
});

const here = import.meta.dirname;
const args = Args.parse({ root: process.argv[2], named: process.argv.slice(3) });
const root = path.resolve(args.root);
let fails = 0;
const fail = (check: string, file: string, detail: string): void => {
  console.log(`FAIL ${check}: ${path.relative(root, file)}: ${detail}`);
  fails++;
};

const allowed = fs
  .readFileSync(path.join(here, 'allowed-ext.txt'), 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));
const verbs = loadVerbs(path.join(here, 'verbs.txt'));
const SKIP_DIRS = new Set(['node_modules', '.git', 'results']);
const CODE = /\.(sh|js|mjs|cjs|ts|tsx|mts|go|rs|py)$/;
const CONFIG = /\.(json|ya?ml|toml)$/;
const PATH_CONFIGS = new Set(['hooks.json', '.mcp.json', '.lsp.json', 'monitors.json']);
// Claude Code-owned .claude/ folders a plugin may reference; .claude/settings.json is a file, not a folder.
const OWNED = new Set(['skills', 'agents', 'commands', 'rules', 'hooks', 'workflows', 'worktrees']);
const SPANISH = /[áéíóúñÁÉÍÓÚÑ¿¡]/;
const ABSOLUTE = /(^|[\s"'=(:])(\/Users\/|\/home\/|~\/|\$HOME\/)/;
const SECOND_PERSON = /\b(you|your|yours|yourself|you're|please)\b/i;
const SHOUTING = /\b(MUST|ALWAYS|NEVER|IMPORTANT|CRITICAL)\b/;
// Phrases current models over-apply: they turn a hint into exhaustive or endless work.
const OVERREACH = /\b(think hard|be thorough|keep going|loop until done|don'?t be lazy|if in doubt)\b/i;
const READS_INPUT = /JSON\.parse|process\.argv|process\.stdin|process\.env|readFileSync/;
const IMPORTS_ZOD = /^\s*import\s[^;]*?from\s*['"](?:zod|(?:[^'"]*\/)?vendor\/zod\.generated\.js)['"]/m;
const MAX_SH_LINES = 5;
const RUNTIMES: Record<string, string> = { '.go': 'Go', '.rs': 'Rust', '.py': 'Python' };
// Outbound calls only: node:http(s) as a client (get, request), not a local server.
const NETWORK = /\bfetch\(|\bhttps?\.(get|request)\(|import\s*\{[^}]*\b(get|request)\b[^}]*\}\s*from\s*['"]node:https?['"]|\bnet\.Dial|\breqwest\b|\burllib\.request\b|\brequests\.(get|post|put|patch|delete|head|request|Session)\b/;
const PY_READS_INPUT = /\bjson\.loads?\(|\bsys\.stdin\b|\bsys\.argv\b|\bos\.environ\b/;
const PEP723 = /^# \/\/\/ script\s*$[\s\S]*?^# \/\/\/\s*$/m;
const BINARY_MAGIC = ['7f454c46', 'feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe'];
const RESERVED_PLUGIN_PREFIX = /^(claude|anthropic|anthropics|cc-plugin)-/;
const RESERVED_PLUGIN_NAMES = new Set(['claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods']);
const RESERVED_PLUGIN_WORDS = new Set(['claude', 'anthropic', 'anthropics']);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || full.endsWith(path.join('.claude-plugin', 'types'))) continue;
      walk(full, out);
    } else if (entry.isFile()) out.push(full);
  }
  return out;
}

// Splits a Markdown file into its frontmatter and its body with fenced code blocks removed.
function splitMarkdown(text: string): { front: string; body: string } {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  const front = m ? m[1] : '';
  const body = (m ? text.slice(m[0].length) : text).replace(/^(```|~~~)[\s\S]*?^\1/gm, '');
  return { front, body: body.replace(/`[^`\n]*`/g, '') };
}

function isInstruction(rel: string): boolean {
  return /^(skills|agents|output-styles)\//.test(rel) && rel.endsWith('.md') && !rel.endsWith('README.md');
}

function isBinary(file: string): boolean {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(4);
  const n = fs.readSync(fd, head, 0, 4, 0);
  fs.closeSync(fd);
  return n === 4 && BINARY_MAGIC.includes(head.toString('hex'));
}

// Boundary validation of Go, Rust and Python files, per the Technologies rules.
function checkOtherLanguage(file: string, ext: string): void {
  const text = fs.readFileSync(file, 'utf8');
  if (ext === '.go' && /\bjson\.(Unmarshal|NewDecoder)\(/.test(text) && !/\.DisallowUnknownFields\(\)/.test(text)) {
    fail('validation', file, 'decodes JSON without Decoder.DisallowUnknownFields');
  }
  if (ext === '.rs') {
    const derives = [...text.matchAll(/#\[derive\([^)]*\bDeserialize\b[^)]*\)\]/g)].length;
    const denies = [...text.matchAll(/#\[serde\([^)]*\bdeny_unknown_fields\b[^)]*\)\]/g)].length;
    if (derives > denies) fail('validation', file, 'serde Deserialize without #[serde(deny_unknown_fields)]');
  }
  if (ext === '.py' && PY_READS_INPUT.test(text) && !/^# validation: manual\b/m.test(text)) {
    const pydantic = /^\s*(from\s+pydantic\b|import\s+pydantic\b)/m.test(text);
    if (!pydantic || !PEP723.test(text)) {
      fail('validation', file, 'reads input without pydantic in a PEP 723 script (or a "# validation: manual" note)');
    }
  }
}

// Technology rules for one file of plugins/, scripts/ or .claude/skills/. Returns false when the file is skipped.
function checkTech(file: string): boolean {
  const base = path.basename(file);
  const ext = path.extname(file);
  const rel = path.relative(root, file).split(path.sep).join('/');
  const generated = base.includes('.generated.');
  const workflow = /^plugins\/[^/]+\/workflows\/[^/]+\.js$/.test(rel);
  if (isBinary(file)) {
    fail('tech', file, 'committed binary; ship source that a TypeScript launcher builds');
    return false;
  }
  if (/\.(js|mjs|cjs)$/.test(file) && !file.endsWith(`vendor${path.sep}zod.generated.js`) && !workflow) {
    fail('tech', file, 'JavaScript is generated only (vendor/zod.generated.js) or a plugin workflow; write TypeScript');
  } else if (!allowed.includes(base) && !(ext && allowed.includes(ext))) {
    fail('tech', file, `file type not in allowed-ext.txt`);
    return false;
  }
  if (generated) return false;
  if (RUNTIMES[ext] && !rel.startsWith('plugins/')) fail('tech', file, 'repository code is TypeScript');
  if (RUNTIMES[ext]) checkOtherLanguage(file, ext);
  if (ext === '.sh') {
    const code = fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l.trim() && !l.trim().startsWith('#')).length;
    if (code > MAX_SH_LINES) fail('tech', file, `.sh holds ${code} code lines, at most ${MAX_SH_LINES}; run a .ts file`);
  }
  if (ext === '.ts' && !/\.(test|d)\.ts$/.test(base)) {
    const text = fs.readFileSync(file, 'utf8');
    if (READS_INPUT.test(text) && !IMPORTS_ZOD.test(text)) fail('zod', file, 'reads input without importing zod');
  }
  return true;
}

function checkPlugin(dir: string): void {
  const name = path.basename(dir);
  const manifest = path.join(dir, '.claude-plugin', 'plugin.json');
  if (!fs.existsSync(manifest)) return;
  const pj = PluginManifest.parse(JSON.parse(fs.readFileSync(manifest, 'utf8')));
  if (fs.existsSync(path.join(dir, 'commands'))) fail('format', path.join(dir, 'commands'), 'entry points are skills');
  if (fs.existsSync(path.join(dir, 'LICENSE')) && !pj.license) fail('license', manifest, 'LICENSE with no license field');
  const words = name.split('-');
  if (RESERVED_PLUGIN_PREFIX.test(name) || RESERVED_PLUGIN_NAMES.has(name) || words.some((w) => RESERVED_PLUGIN_WORDS.has(w))) {
    fail('format', manifest, `plugin name "${name}" is reserved`);
  }
  const readmePath = path.join(dir, 'README.md');
  const readme = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : '';
  const runtime = readme.match(/^## Runtime\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1] ?? null;
  const languages = new Set<string>();
  let network = false;

  for (const file of walk(dir)) {
    const rel = path.relative(dir, file);
    const base = path.basename(file);
    const ext = path.extname(file);
    if (!checkTech(file)) continue;
    if (RUNTIMES[ext]) languages.add(RUNTIMES[ext]);
    if (!/\.(md|json|ya?ml|toml|txt|sh|js|mjs|cjs|ts|tsx|mts|go|rs|py)$/.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    const isMd = ext === '.md';
    const { front, body } = isMd ? splitMarkdown(text) : { front: '', body: text };

    if (SPANISH.test(body)) fail('language', file, 'non-English text outside frontmatter');
    if (CODE.test(file) && !/\.(test|d)\.ts$/.test(base) && !base.includes('.generated.') && NETWORK.test(text)) network = true;
    if ((CODE.test(file) || CONFIG.test(file)) && ABSOLUTE.test(text)) fail('path', file, 'absolute path');
    if (PATH_CONFIGS.has(base) && text.includes('../')) fail('path', file, '"../" path; use ${CLAUDE_PLUGIN_ROOT}');
    for (const [, folder] of text.matchAll(/\.claude\/([A-Za-z0-9_-]+)\//g)) {
      if (folder !== name && !OWNED.has(folder)) fail('data', file, `writes .claude/${folder}/, not .claude/${name}/`);
    }

    if (isMd && isInstruction(rel)) {
      const lines = body.split('\n');
      const you = lines.find((l) => SECOND_PERSON.test(l));
      if (you) fail('tone', file, `second person or "please": ${you.trim().slice(0, 80)}`);
      const loud = lines.find((l) => SHOUTING.test(l));
      if (loud) fail('tone', file, `all-caps urgency: ${loud.trim().slice(0, 80)}`);
      const over = lines.find((l) => OVERREACH.test(l));
      if (over) fail('tone', file, `over-applied phrase; state the wanted behavior: ${over.trim().slice(0, 80)}`);
    }
    if (isMd && /^agents\//.test(rel)) checkAgent(file, fail, true);
    const grant = front.match(/^allowed-tools:\s*(.*)$/m);
    if (grant && /(^|[\s,'"[])(Bash|\*)(?=$|[\s,'"\]])/.test(grant[1])) fail('tools', file, 'unscoped allowed-tools grant');
    if (base === 'hooks.json') checkHooks(file, text);
  }
  for (const language of languages) {
    if (runtime === null || !new RegExp(`\\b${language}\\b`).test(runtime)) {
      fail('runtime', readmePath, `${language} code with no "## Runtime" section naming ${language}`);
    }
  }
  if (network) {
    const hosts = pj.network?.hosts ?? [];
    if (!hosts.length) fail('network', manifest, 'code makes network calls; declare network.hosts');
    for (const host of hosts) if (!readme.includes(host)) fail('network', readmePath, `does not name the service ${host}`);
  }
  checkSkills(path.join(dir, 'skills'));
}

function checkSkills(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) checkSkillDir(path.join(dir, entry.name), verbs, fail);
  }
}

function checkHooks(file: string, text: string): void {
  const hooks = HooksFile.parse(JSON.parse(text)).hooks ?? {};
  for (const event of ['PreToolUse', 'PostToolUse', 'PermissionRequest'] as const) {
    for (const group of hooks[event] ?? []) {
      if (!group.matcher || group.matcher === '*') fail('tools', file, `${event} hook with no matcher`);
    }
  }
}

const catalog = path.join(root, '.claude-plugin', 'marketplace.json');
for (const entry of Catalog.parse(JSON.parse(fs.readFileSync(catalog, 'utf8'))).plugins ?? []) {
  if (typeof entry.source !== 'string') fail('format', catalog, `${entry.name} is not under plugins/`);
}
const dirs = args.named.length
  ? args.named.map((d) => path.resolve(d))
  : fs.readdirSync(path.join(root, 'plugins')).map((d) => path.join(root, 'plugins', d));
for (const dir of dirs) if (fs.statSync(dir).isDirectory()) checkPlugin(dir);
if (!args.named.length) {
  for (const tree of ['scripts', path.join('.claude', 'skills')]) {
    const dir = path.join(root, tree);
    if (fs.existsSync(dir)) for (const file of walk(dir)) checkTech(file);
  }
  checkSkills(path.join(root, '.claude', 'skills'));
  const agents = path.join(root, '.claude', 'agents');
  if (fs.existsSync(agents)) for (const file of walk(agents)) if (file.endsWith('.md')) checkAgent(file, fail);
}
process.exit(fails ? 1 : 0);
