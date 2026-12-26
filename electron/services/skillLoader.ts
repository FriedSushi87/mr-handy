import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFileSync } from './atomicStore';

/**
 * Weighted On-Demand Micro-Skill & User-Approved Local Learned Skill Loader:
 * - Scores built-in playbooks + user-approved local Markdown playbooks (`learned-skills/*.md`)
 * - Exact app/trigger hits score +5; contextual word matches score +2
 * - User-approved learned skills never save automatically without confirmation
 */

interface MicroSkill {
  id: string;
  primaryPattern: RegExp;
  contextPattern: RegExp;
  instructions: string;
}

export interface LearnedSkill {
  id: string;
  title: string;
  triggers: string[];
  instructions: string;
  source: 'distilled' | 'manual' | 'researched';
  updatedAt: number;
}

export interface LearnedSkillProposal {
  id: string;
  title: string;
  triggers: string[];
  instructions: string;
  source: 'distilled' | 'researched';
  taskSummary: string;
}

const MICRO_SKILLS: MicroSkill[] = [
  {
    id: 'discord',
    primaryPattern: /\bdiscord\b|(?<!\w)@(everyone|here)\b/i,
    contextPattern: /\b(server|servers|voice channel|mentions|nitro|dm)\b/i,
    instructions: [
      '[Skill: Discord Desktop]',
      '- Discord is an Electron app; UIA_Scan often sees limited inner DOM, so use App(mode="switch", name="Discord") then one Screenshot(display=[i]) if needed.',
      '- Server icons sit in the far-left vertical rail. Right-click a server icon -> Notification Settings -> select "Only @mentions" and toggle "Suppress @everyone and @here" ON -> press Escape to close.',
      '- Pass allow_focus_change=true on right-click/menu steps inside BatchActions so context menus do not trigger the Focus-Shift guardrail!',
    ].join('\n'),
  },
  {
    id: 'gmail',
    primaryPattern: /\b(gmail|mail\.google)\b/i,
    contextPattern: /\b(email|inbox|compose|unread|drafts)\b/i,
    instructions: [
      '[Skill: Gmail / Email]',
      '- Instant account routing via PowerShell Start-Process: /mail/u/0/#inbox (primary), /mail/u/1/#inbox (second account), /mail/u/2/#inbox (third).',
      '- Never click "Add another account" when asked to switch to an existing signed-in account.',
      '- SAFETY: Never click "Send" on an outbound email without explicit user confirmation first.',
    ].join('\n'),
  },
  {
    id: 'steam',
    primaryPattern: /\bsteam\b/i,
    contextPattern: /\b(wishlist|game deal|steam store|steam library|big picture)\b/i,
    instructions: [
      '[Skill: Steam]',
      '- Jump directly with PowerShell: Start-Process "steam://openurl/https://store.steampowered.com/search/?term=..." or "steam://openurl/https://store.steampowered.com/specials/".',
      '- Verify Store vs Library tabs carefully before clicking.',
      '- SAFETY: Never complete a purchase or checkout without explicit user confirmation.',
    ].join('\n'),
  },
  {
    id: 'settings',
    primaryPattern: /\b(windows settings|ms-settings|control panel)\b/i,
    contextPattern: /\b(privacy settings|bluetooth|sound settings|display settings|wi-fi|windows update)\b/i,
    instructions: [
      '[Skill: Windows Settings]',
      '- Launch the exact settings pane directly via PowerShell Start-Process: ms-settings:privacy, ms-settings:sound, ms-settings:display, ms-settings:bluetooth, ms-settings:notifications, ms-settings:windowsupdate.',
      '- Windows Settings has a rich native UIA tree: use UIA_Scan + BatchActions(click_id) instead of visual screenshots!',
    ].join('\n'),
  },
  {
    id: 'browser',
    primaryPattern: /\b(chrome|edge|firefox|brave|browser|reddit|youtube|amazon|slickdeals)\b/i,
    contextPattern: /\b(website|url|bookmark|address bar|new tab)\b/i,
    instructions: [
      '[Skill: Browser / Web]',
      '- Prefer opening the direct URL or search query via PowerShell Start-Process "https://..." (1 step, ~1s).',
      '- Inside a browser, use Ctrl+L + BatchActions(paste, press_enter=true) to navigate without hunting for the address bar.',
    ].join('\n'),
  },
  {
    id: 'canvas',
    primaryPattern: /\b(paint|photocraft|photoshop|figma|blender|illustrator|krita|gimp)\b/i,
    contextPattern: /\b(canvas|draw|sketch|brush|layer)\b/i,
    instructions: [
      '[Skill: Drawing / Canvas Apps]',
      '- Canvas interiors are not exposed to UIA; use Screenshot(display=[i]) to locate tools and canvas bounds, then use mouse drag/click steps carefully.',
    ].join('\n'),
  },
];

let customSkillsDir: string | null = null;
const MAX_LEARNED_SKILLS = 60;

export function setLearnedSkillsDir(dir: string): void {
  customSkillsDir = dir;
}

export function getLearnedSkillsDir(): string {
  if (customSkillsDir) return customSkillsDir;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron') as { app?: { getPath?: (name: string) => string } };
    if (electron?.app?.getPath) {
      return path.join(electron.app.getPath('userData'), 'learned-skills');
    }
  } catch {
    // standalone Node test fallback
  }
  return path.join(os.homedir(), '.mr-handy', 'learned-skills');
}

function slugifySkillId(raw: string): string {
  return (
    String(raw || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || `skill-${Date.now()}`
  );
}

function serializeSkillMarkdown(skill: LearnedSkill): string {
  const safeTriggers = skill.triggers
    .map((t) => t.replace(/[\r\n,]+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 12);
  return [
    '---',
    `id: ${skill.id}`,
    `title: ${skill.title.replace(/[\r\n]+/g, ' ').trim()}`,
    `triggers: ${safeTriggers.join(', ')}`,
    `source: ${skill.source}`,
    `updatedAt: ${skill.updatedAt}`,
    '---',
    '',
    skill.instructions.trim(),
    '',
  ].join('\n');
}

function parseSkillMarkdown(raw: string, fallbackId: string): LearnedSkill | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!fmMatch) {
    return {
      id: fallbackId,
      title: fallbackId,
      triggers: [fallbackId],
      instructions: text.slice(0, 3600),
      source: 'manual',
      updatedAt: Date.now(),
    };
  }
  const headerLines = fmMatch[1].split(/\r?\n/);
  const meta: Record<string, string> = {};
  for (const line of headerLines) {
    const idx = line.indexOf(':');
    if (idx > 0) {
      meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  const instructions = fmMatch[2].trim().slice(0, 3600);
  if (!instructions) return null;
  const triggers = (meta.triggers || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const srcRaw = meta.source;
  const source: LearnedSkill['source'] =
    srcRaw === 'distilled' || srcRaw === 'researched' ? srcRaw : 'manual';
  return {
    id: slugifySkillId(meta.id || fallbackId),
    title: (meta.title || fallbackId).slice(0, 80),
    triggers: triggers.length ? triggers : [slugifySkillId(meta.title || fallbackId)],
    instructions,
    source,
    updatedAt: Number(meta.updatedAt) || Date.now(),
  };
}

export function listLearnedSkills(): LearnedSkill[] {
  const dir = getLearnedSkillsDir();
  if (!fs.existsSync(dir)) return [];
  const out: LearnedSkill[] = [];
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).slice(0, MAX_LEARNED_SKILLS);
    for (const file of files) {
      try {
        const raw = fs.readFileSync(path.join(dir, file), 'utf8');
        const parsed = parseSkillMarkdown(raw, file.replace(/\.md$/i, ''));
        if (parsed) out.push(parsed);
      } catch {
        // skip unreadable file
      }
    }
  } catch {
    return [];
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function saveLearnedSkill(input: {
  id?: string;
  title: string;
  triggers: string[];
  instructions: string;
  source?: LearnedSkill['source'];
}): { ok: boolean; skill?: LearnedSkill; error?: string } {
  const title = String(input.title || '').trim().slice(0, 80);
  const instructions = String(input.instructions || '').trim().slice(0, 3600);
  if (!title || !instructions) {
    return { ok: false, error: 'Skill title and instructions are required.' };
  }
  const existing = listLearnedSkills();
  const id = slugifySkillId(input.id || title);
  const isUpdate = existing.some((s) => s.id === id);
  if (!isUpdate && existing.length >= MAX_LEARNED_SKILLS) {
    return { ok: false, error: `Maximum of ${MAX_LEARNED_SKILLS} learned skills reached — delete an unused skill first.` };
  }
  const triggers = Array.from(
    new Set(
      (Array.isArray(input.triggers) ? input.triggers : [])
        .map((t) => String(t || '').trim().toLowerCase())
        .filter((t) => t.length >= 2)
    )
  ).slice(0, 12);
  if (!triggers.length) {
    triggers.push(title.toLowerCase());
  }
  const skill: LearnedSkill = {
    id,
    title,
    triggers,
    instructions,
    source: input.source || 'manual',
    updatedAt: Date.now(),
  };
  const dir = getLearnedSkillsDir();
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `${id}.md`);
  atomicWriteFileSync(filePath, serializeSkillMarkdown(skill));
  return { ok: true, skill };
}

export function deleteLearnedSkill(id: string): { ok: boolean } {
  const cleanId = slugifySkillId(id);
  const filePath = path.join(getLearnedSkillsDir(), `${cleanId}.md`);
  if (!fs.existsSync(filePath)) return { ok: false };
  try {
    fs.unlinkSync(filePath);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * Distills a successful multi-step desktop control trace into a compact, human-reviewable
 * Markdown playbook proposal. Never auto-saves — the user must click Approve/Save first!
 */
export function distillSkillDraftFromTrace(
  task: string,
  toolTrace: string[],
  docsHint?: string
): LearnedSkillProposal | null {
  const cleanTask = String(task || '').trim();
  const steps = (Array.isArray(toolTrace) ? toolTrace : [])
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .slice(0, 12);
  if (!cleanTask || steps.length < 2) return null;

  const stopWords = new Set([
    'please', 'could', 'would', 'open', 'click', 'change', 'make', 'turn', 'this', 'that',
    'with', 'from', 'into', 'then', 'when', 'your', 'about', 'have', 'just', 'some', 'want',
  ]);
  const words = cleanTask
    .toLowerCase()
    .replace(/[^a-z0-9\s._-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  const triggers = Array.from(new Set(words)).slice(0, 6);
  if (!triggers.length) triggers.push(cleanTask.toLowerCase().slice(0, 28));

  const title = cleanTask.length <= 56 ? cleanTask : `${cleanTask.slice(0, 53).trim()}...`;
  const lines = [
    `[Learned Skill: ${title}]`,
    '- Verified working workflow (prefer UIA_Scan + BatchActions over screenshots where possible):',
    ...steps.map((s, idx) => `  ${idx + 1}. ${s.slice(0, 180)}`),
  ];
  if (docsHint && docsHint.trim()) {
    lines.push(`- Reference notes: ${docsHint.trim().slice(0, 420)}`);
  }

  return {
    id: slugifySkillId(title),
    title,
    triggers,
    instructions: lines.join('\n'),
    source: docsHint ? 'researched' : 'distilled',
    taskSummary: cleanTask.slice(0, 140),
  };
}

export function loadRelevantMicroSkills(
  task: string,
  options: { includeLearned?: boolean } = {}
): string {
  const sections: string[] = [];

  const scoredBuiltIn = MICRO_SKILLS.map((skill) => {
    let score = 0;
    if (skill.primaryPattern.test(task)) score += 5;
    if (skill.contextPattern.test(task)) score += 2;
    return { skill, score };
  })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  for (const m of scoredBuiltIn) {
    sections.push(m.skill.instructions);
  }

  if (options.includeLearned !== false) {
    const lowerTask = String(task || '').toLowerCase();
    const learned = listLearnedSkills()
      .map((skill) => {
        let score = 0;
        for (const trig of skill.triggers) {
          if (!trig) continue;
          if (lowerTask.includes(trig)) {
            score += trig.length >= 5 ? 5 : 3;
          }
        }
        return { skill, score };
      })
      .filter((x) => x.score >= 3)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);

    for (const l of learned) {
      sections.push(l.skill.instructions);
    }
  }

  if (!sections.length) return '';
  return '\n\n' + sections.join('\n\n');
}
