/**
 * On-Demand Micro-Skill Loader (#14):
 * Keeps the base desktop agent prompt ultra-lean and dynamically loads targeted
 * app/workflow playbooks ONLY when the user's task matches that domain.
 */

interface MicroSkill {
  id: string;
  pattern: RegExp;
  instructions: string;
}

const MICRO_SKILLS: MicroSkill[] = [
  {
    id: 'discord',
    pattern: /\b(discord|server|servers|channel|mentions|@everyone|@here)\b/i,
    instructions: [
      '[Skill: Discord Desktop]',
      '- Discord is an Electron app; UIA_Scan often sees limited inner DOM, so use App(mode="switch", name="Discord") then one Screenshot(display=[i]) if needed.',
      '- Server icons sit in the far-left vertical rail. Right-click a server icon -> Notification Settings -> select "Only @mentions" and toggle "Suppress @everyone and @here" ON -> press Escape to close.',
      '- Always use BatchActions with capture_after=true to chain right-click/click/Escape in ONE turn per server!',
    ].join('\n'),
  },
  {
    id: 'gmail',
    pattern: /\b(gmail|email|inbox|mail\.google|compose|unread)\b/i,
    instructions: [
      '[Skill: Gmail / Email]',
      '- Instant account routing via PowerShell Start-Process: /mail/u/0/#inbox (primary), /mail/u/1/#inbox (second account), /mail/u/2/#inbox (third).',
      '- Never click "Add another account" when asked to switch to an existing signed-in account.',
      '- SAFETY: Never click "Send" on an outbound email without explicit user confirmation first.',
    ].join('\n'),
  },
  {
    id: 'steam',
    pattern: /\b(steam|wishlist|store|game deal|library)\b/i,
    instructions: [
      '[Skill: Steam]',
      '- Jump directly with PowerShell: Start-Process "steam://openurl/https://store.steampowered.com/search/?term=..." or "steam://openurl/https://store.steampowered.com/specials/".',
      '- Verify Store vs Library tabs carefully before clicking.',
      '- SAFETY: Never complete a purchase or checkout without explicit user confirmation.',
    ].join('\n'),
  },
  {
    id: 'settings',
    pattern: /\b(windows settings|privacy|bluetooth|sound|audio|display|wifi|wi-fi|update|notifications)\b/i,
    instructions: [
      '[Skill: Windows Settings]',
      '- Launch the exact settings pane directly via PowerShell Start-Process: ms-settings:privacy, ms-settings:sound, ms-settings:display, ms-settings:bluetooth, ms-settings:notifications, ms-settings:windowsupdate.',
      '- Windows Settings has a rich native UIA tree: use UIA_Scan + BatchActions(click_id) instead of visual screenshots!',
    ].join('\n'),
  },
  {
    id: 'browser',
    pattern: /\b(chrome|edge|firefox|browser|reddit|youtube|amazon|slickdeals|facebook|website|tab|search)\b/i,
    instructions: [
      '[Skill: Browser / Web]',
      '- Prefer opening the direct URL or search query via PowerShell Start-Process "https://..." (1 step, ~1s).',
      '- Inside a browser, use Ctrl+L + BatchActions(paste, press_enter=true) to navigate without hunting for the address bar.',
    ].join('\n'),
  },
  {
    id: 'canvas',
    pattern: /\b(paint|photocraft|photoshop|canvas|draw|sketch|figma|blender)\b/i,
    instructions: [
      '[Skill: Drawing / Canvas Apps]',
      '- Canvas interiors are not exposed to UIA; use Screenshot(display=[i]) to locate tools and canvas bounds, then use mouse drag/click steps carefully.',
    ].join('\n'),
  },
];

export function loadRelevantMicroSkills(task: string): string {
  const matched = MICRO_SKILLS.filter((s) => s.pattern.test(task)).slice(0, 2);
  if (!matched.length) return '';
  return '\n\n' + matched.map((m) => m.instructions).join('\n\n');
}
