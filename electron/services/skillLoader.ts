/**
 * Weighted On-Demand Micro-Skill Loader:
 * Scores domain skills by exact app name (+5) vs contextual keywords (+1) so generic words
 * like "search" or "channel" never crowd out the real target app's playbook.
 */

interface MicroSkill {
  id: string;
  primaryPattern: RegExp;
  contextPattern: RegExp;
  instructions: string;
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

export function loadRelevantMicroSkills(task: string): string {
  const scored = MICRO_SKILLS.map((skill) => {
    let score = 0;
    if (skill.primaryPattern.test(task)) score += 5;
    if (skill.contextPattern.test(task)) score += 2;
    return { skill, score };
  })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  if (!scored.length) return '';
  return '\n\n' + scored.map((m) => m.skill.instructions).join('\n\n');
}
