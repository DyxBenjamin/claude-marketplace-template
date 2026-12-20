/**
 * @file Validates skill folders and agent contracts against the skill rules; exports checkSkillDir, checkAgent, loadVerbs
 * @tags validation, skills, agents
 * @related .claude/skills/review-marketplace/check-rules.ts, .claude/skills/review-marketplace/verbs.txt, .claude/skills/review-marketplace/rules.md
 */
// Skill and agent checks for check-rules.ts: known frontmatter keys, a valid name, one objective, a short atomic
// plan, a spine within budget, siblings one level deep, referenced and indexed when long, embedded delegation,
// side-effect skills kept out of model invocation, and agent contracts with a check, a loop, a ceiling and a
// compressed result.
import fs from 'node:fs';
import path from 'node:path';
import { z } from '../vendor/zod.generated.js';

export type Fail = (check: string, file: string, detail: string) => void;

const MAX_LINES = 100;
const MAX_WIDTH = 120;
const MAX_STEPS = 10;
const MAX_DESCRIPTION = 250;
const MAX_LISTING = 600;
const CODE = /\.(sh|ts|tsx|mts|js|json|html|png|svg|wav|mp3|txt)$/;
const CEILING = /max(imum)? iterations|at most \d+ (iterations|attempts|rounds)|stops? (at|after) \d+/i;
const SKILL_KEYS = new Set([
  'name', 'description', 'when_to_use', 'argument-hint', 'arguments', 'disable-model-invocation', 'user-invocable',
  'allowed-tools', 'disallowed-tools', 'model', 'effort', 'context', 'agent', 'background', 'hooks', 'paths',
  'shell', 'metadata', 'license', 'compatibility',
]);
const AGENT_KEYS = new Set([
  'name', 'description', 'model', 'effort', 'maxTurns', 'autoCompactWindow', 'tools', 'disallowedTools', 'skills',
  'memory', 'background', 'omitClaudeMd', 'isolation', 'color', 'experimental',
]);
const AGENT_KEYS_OUTSIDE_PLUGINS = new Set(['permissionMode', 'hooks', 'mcpServers', 'initialPrompt']);
const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RESERVED_WORDS = new Set(['claude', 'anthropic']);
const RESERVED_NAMES = new Set(['synced', 'ship', 'ship-local', 'steward']);
const SIDE_EFFECTS = /git push|gh pr create|npm publish|gh release/;
const MAX_SIBLING_LINES = 100;
const CONTENTS_WITHIN = 15;
const CONTENTS = /^(#+\s*)?(\*\*)?(Contents|Table of contents)\b/im;
const Verbs = z.array(z.string().regex(/^[a-z]+$/)).min(1);

export function loadVerbs(file: string): Set<string> {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  return new Set(Verbs.parse(lines.filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')[0])));
}

function frontField(front: string, key: string): string {
  const quoted = front.match(new RegExp(`^${key}:\\s*'((?:[^']|'')*)'`, 'ms'));
  if (quoted) return quoted[1].replace(/''/g, "'").replace(/\s*\n\s*/g, ' ');
  return front.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'))?.[1].trim() ?? '';
}

function splitFront(text: string): { front: string; body: string } {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  return m ? { front: m[1], body: text.slice(m[0].length) } : { front: '', body: text };
}

function frontKeys(front: string): string[] {
  return [...front.matchAll(/^([A-Za-z_][\w-]*):/gm)].map((m) => m[1]);
}

function checkSize(file: string, text: string, fail: Fail): void {
  const lines = text.replace(/\n$/, '').split('\n');
  if (lines.length > MAX_LINES) fail('skills', file, `${lines.length} lines, at most ${MAX_LINES}; move a path into a sibling`);
  const wide = lines.findIndex((l) => l.length > MAX_WIDTH);
  if (wide >= 0) fail('skills', file, `line ${wide + 1} is wider than ${MAX_WIDTH} characters`);
}

function section(body: string, heading: string): string | null {
  const m = body.match(new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  return m ? m[1] : null;
}

export function checkSkillDir(dir: string, verbs: Set<string>, fail: Fail): void {
  const file = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  const { front, body } = splitFront(text);
  checkSize(file, text, fail);

  for (const key of frontKeys(front)) {
    if (!SKILL_KEYS.has(key)) fail('skills', file, `unknown frontmatter key "${key}"; Claude Code ignores it`);
  }
  const name = frontField(front, 'name');
  const parts = name.split('-');
  if (name !== path.basename(dir)) fail('skills', file, `name "${name}" differs from its folder`);
  if (!SKILL_NAME.test(name)) fail('skills', file, `name "${name}" is not lowercase letters, digits and hyphens`);
  if (parts.some((p) => RESERVED_WORDS.has(p))) fail('skills', file, `name "${name}" holds a reserved word`);
  if (RESERVED_NAMES.has(name) || name.startsWith('anthropic-skills')) fail('skills', file, `name "${name}" is reserved`);
  if (!verbs.has(parts[0])) fail('skills', file, `"${parts[0]}" is not a verb in verbs.txt`);
  if (parts.length < 2 || parts.length > 3 || name.length > 24) fail('skills', file, `name "${name}" is not <verb>-<object>`);
  const description = frontField(front, 'description');
  const listing = description.length + frontField(front, 'when_to_use').length;
  if (description.length > MAX_DESCRIPTION) fail('skills', file, `description is ${description.length} characters, at most ${MAX_DESCRIPTION}`);
  if (listing > MAX_LISTING) fail('skills', file, `description + when_to_use is ${listing} characters, at most ${MAX_LISTING}`);
  if (/use when/i.test(description)) fail('skills', file, 'trigger phrases go in when_to_use');
  for (const key of ['description', 'when_to_use']) {
    if (/[<>]/.test(frontField(front, key))) fail('skills', file, `"<" or ">" in ${key} displays as &lt; &gt;; write [placeholder]`);
  }
  if (frontField(front, 'model') && frontField(front, 'context') !== 'fork') {
    fail('skills', file, 'sets model without "context: fork"; a model switch rereads the history uncached');
  }

  if (!/^Objective: \S/m.test(body)) fail('skills', file, 'no "Objective:" line');
  const steps = section(body, 'Steps');
  const top = steps?.match(/^\d+\. /gm)?.length ?? 0;
  if (!top) fail('skills', file, 'no numbered "## Steps"');
  if (top > MAX_STEPS) fail('skills', file, `${top} steps, at most ${MAX_STEPS}; split the skill`);
  if (steps && SIDE_EFFECTS.test(steps) && frontField(front, 'disable-model-invocation') !== 'true') {
    fail('skills', file, 'Steps push, publish or release; set "disable-model-invocation: true"');
  }
  const output = section(body, 'Output');
  if (!output || !/Check:/.test(output)) fail('skills', file, 'no "## Output" with a "Check:"');
  if (!body.includes('delegate.md')) fail('skills', file, 'does not run its Steps through delegate.md');

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const sub = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const doc of fs.readdirSync(sub, { recursive: true, encoding: 'utf8' })) {
        if (doc.endsWith('.md')) fail('skills', path.join(sub, doc), 'doc nested below the skill folder; keep siblings one level deep');
      }
    } else if (entry.name !== 'SKILL.md' && !CODE.test(entry.name) && !text.includes(entry.name)) {
      fail('skills', sub, 'sibling not referenced in SKILL.md');
    }
    if (entry.isFile() && entry.name !== 'SKILL.md' && entry.name.endsWith('.md')) {
      const lines = fs.readFileSync(sub, 'utf8').split('\n');
      if (lines.length > MAX_SIBLING_LINES && !CONTENTS.test(lines.slice(0, CONTENTS_WITHIN).join('\n'))) {
        fail('skills', sub, `over ${MAX_SIBLING_LINES} lines with no contents list in its first ${CONTENTS_WITHIN}`);
      }
    }
  }
}

// inPlugin: the agent ships in a plugin, where permissionMode, hooks, mcpServers and initialPrompt do not apply.
export function checkAgent(file: string, fail: Fail, inPlugin = false): void {
  const text = fs.readFileSync(file, 'utf8');
  const { front, body } = splitFront(text);
  checkSize(file, text, fail);
  for (const key of frontKeys(front)) {
    if (AGENT_KEYS.has(key) || (!inPlugin && AGENT_KEYS_OUTSIDE_PLUGINS.has(key))) continue;
    fail('agents', file, `frontmatter key "${key}" is not read${inPlugin ? ' in a plugin agent' : ''}`);
  }
  if (!/^tools:/m.test(front)) fail('agents', file, 'no tools line');
  if (/^You are\b|\bI am\b/m.test(body)) fail('agents', file, 'persona; the contract states what Claude does');
  if (!/^Objective: \S/m.test(body)) fail('agents', file, 'no "Objective:" line');
  if (!/reason→act→verify/.test(body)) fail('agents', file, 'no reason→act→verify loop');
  if (!CEILING.test(body) && !/^maxTurns:\s*\d+/m.test(front)) fail('agents', file, 'no iteration ceiling');
  if (!section(body, 'Output')) fail('agents', file, 'no "## Output" result format');
}
