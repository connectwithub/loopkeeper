// Names and constants shared by every concern. Pure: this file never sees $.

export const PLUGIN = 'loopkeeper'
export const MIN_VERSION = '2.1.294'
export const DISABLE_ENV = 'CLAUDE_MODS_DISABLE'

/** Slash commands this plugin registers. Never `loop` or `review`: both belong to Claude Code. */
export const CMD = {
  lk: 'lk',
  loopkeeper: 'loopkeeper',
  reviews: 'lk-reviews',
  decide: 'lk-decide',
  decisions: 'lk-decisions',
  files: 'lk-files',
} as const

/** Tools, by the name registered and by the name Claude sees. */
export const TOOL = {
  setStage: 'set_stage',
  reviewCycle: 'review_cycle',
  reviewItem: 'review_item',
  reviewStatus: 'review_status',
  recordDecision: 'record_decision',
} as const
export const toolFull = (name: string): `mcp__${string}__${string}` => `mcp__${PLUGIN}__${name}`
export const TOOL_FULL = {
  setStage: toolFull(TOOL.setStage),
  reviewCycle: toolFull(TOOL.reviewCycle),
  reviewItem: toolFull(TOOL.reviewItem),
  reviewStatus: toolFull(TOOL.reviewStatus),
  recordDecision: toolFull(TOOL.recordDecision),
} as const

/** The six concerns, in wiring order. This is also the order of the band lines. */
export const CONCERNS = ['stage', 'gates', 'files', 'routing', 'review', 'decisions'] as const
export type Concern = (typeof CONCERNS)[number]

/** Store key for a session override: loopkeeper:<concern>:<key>. */
export const storeKey = (concern: string, key: string): string => `${PLUGIN}:${concern}:${key}`

/** Config files: the user file under the home folder, the project file under the project folder. */
export const CONFIG_FILE = `.claude/${PLUGIN}.json`
export const userConfigPath = (home: string): string => `${home.replace(/\/+$/, '')}/${CONFIG_FILE}`
export const projectConfigPath = (cwd: string): string => `${cwd.replace(/\/+$/, '')}/${CONFIG_FILE}`

/** True when `version` (such as 2.1.294 or 2.1.294-dev) is at least `min`. Unparseable counts as too old. */
export function versionAtLeast(version: string, min: string = MIN_VERSION): boolean {
  const parse = (v: string): number[] | null => {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(v).trim())
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
  }
  const a = parse(version)
  const b = parse(min)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i]! > b[i]!
  }
  return true
}

// ---- Words of a command line and the text a chain of handlers builds -------------------------

/** The first word of a command's arguments, lower case, and the words after it. */
export function subOf(args: unknown): { sub: string; rest: string[]; text: string } {
  const text = String(args ?? '').trim()
  const words = text.split(/\s+/).filter(Boolean)
  return { sub: (words[0] ?? '').toLowerCase(), rest: words.slice(1), text }
}

/** Lines joined by a newline, leaving out empty ones. */
export function joinText(...parts: Array<string | undefined | null>): string {
  return parts.filter((p): p is string => typeof p === 'string' && p.trim() !== '').join('\n')
}

// ---- Who a command came from (ADR 0018) --------------------------------------------------------

/**
 * Whether a command or prompt is the person's own, by its origin: the composer (Enter at the terminal, or a prompt the
 * desktop app stamps as the person's), the Remote Control bridge, or no origin at all. Not `sdk`: that is a prompt the
 * SDK host wrote with no person's stamp (a session another Claude session started or woke, a -p run, an Agent SDK
 * program), which no field tells apart from the person. Only the person approves a gate or loosens one.
 */
export function isPersonOrigin(origin: unknown): boolean {
  if (!origin) return true
  const kind = (origin as { kind?: unknown }).kind
  return kind === 'composer' || kind === 'bridge'
}

/** Why an `sdk` run was refused, added after the refusal. */
export const SDK_NOT_PERSON = "A command the SDK host sent (another Claude session's prompt, a -p run) is not the person's own."

/** A person-only refusal ("Only the person can …", "Only the user can …") for an `sdk` run, with why; any other answer as it came. */
export function notPersonHint<T extends { text?: string } | null | undefined>(answer: T, origin: unknown): T {
  const kind = (origin as { kind?: unknown } | null | undefined)?.kind
  if (kind !== 'sdk' || !answer || typeof answer.text !== 'string' || !/^Only the (person|user) can /.test(answer.text)) return answer
  return { ...answer, text: answer.text + ' ' + SDK_NOT_PERSON } as T
}
