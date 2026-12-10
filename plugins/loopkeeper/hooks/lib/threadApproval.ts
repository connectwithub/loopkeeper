// A gate approval typed as a message in a Claude Projects thread (ADR 0017). Pure: no `$`, no atoms.
//
// A Claude Projects thread that runs on this machine through the desktop app gets each message as a prompt from the
// person (origin bridge or composer), but slash commands do not run there: the text arrives inside an envelope the
// server writes,
//   <wake reason="mention" …><project …>[<thread …>]<message trigger="true" from="human" trust="principal" id="…" …>
//   /lk approve</message>[</thread>]</project>[<system-note>…</system-note>]</wake>
// so `/lk approve` never reaches the /lk command. threadCommandOf() says whether such a prompt's one message is, as a
// whole, the session owner's `/lk approve` or `/lk gates ship ok`. The stage and the gates apply it through the
// command's own code. Every other prompt is null; an envelope whose message is a command but fails a check is a
// refusal, which the model is told about.
//
// What counts, all of it:
// - the origin is bridge or composer: what the engine stamps on a person's own message. Not sdk, which also carries a
//   prompt the host wrote for another Claude session; not plugin, peer, relay, notification or a missing origin.
//   Tool output never reaches prompt.submit at all.
// - the whole prompt is one <wake> element whose opening tag is only name="value" attributes and is not
//   reason="external-event", with no <relay and no <event anywhere;
// - the prompt holds exactly one <message and one </message>; that opening tag is only name="value" attributes, each
//   name once, with from="human", trust="principal" (the session owner, not someone else in the project),
//   trigger="true" and an id;
// - the body, compared raw (no entity decoding: the server escapes <, & and quotes in a body, so no nested envelope
//   can form), with ASCII whitespace trimmed and its runs made one space, is exactly one of THREAD_BODIES, case and all.
// A bare `/lk approve` prompt is never read here: where slash commands run, the command handles it, and reading it
// here too could approve twice. A change to the envelope's format, or a wake that carries several messages, fails
// closed: nothing is applied.

export type ThreadVerb = 'approve' | 'ship-ok'

/** A thread message that is a whole command: to apply (`id` names it), or refused with the reason the model reads. */
export type ThreadCommand =
  | { kind: 'apply'; verb: ThreadVerb; said: string; id: string; origin: string }
  | { kind: 'refuse'; verb: ThreadVerb; said: string; why: string; origin: string }

/** The whole message bodies that count, after ASCII whitespace is trimmed and its runs made one space. */
export const THREAD_BODIES: Readonly<Record<string, ThreadVerb>> = {
  '/lk approve': 'approve',
  '/loopkeeper approve': 'approve',
  '/lk gates ship ok': 'ship-ok',
  '/loopkeeper gates ship ok': 'ship-ok',
}

/** The origins a person's own thread message arrives with. */
export const THREAD_ORIGINS: readonly string[] = ['bridge', 'composer']

/** How many applied message ids a concern keeps, so a prompt delivered again never applies twice. */
export const THREAD_SEEN_MAX = 20

// The wake's opening tag and the message element: name="value" attributes only, case-sensitive names, values with
// no quote or angle bracket, so a stray quote or a > inside a value leaves the tag unmatched. The message's body
// holds no <, so it ends at its own </message>.
const WAKE_OPEN = /^<wake((?:[ \t\r\n]+[A-Za-z][A-Za-z0-9_-]*="[^"<>]*")*)[ \t\r\n]*>/
const MESSAGE = /<message((?:[ \t\r\n]+[A-Za-z][A-Za-z0-9_-]*="[^"<>]*")*)[ \t\r\n]*>([^<]*)<\/message>/
const ATTR = /([A-Za-z][A-Za-z0-9_-]*)="([^"]*)"/g
const ID = /^[A-Za-z0-9_-]{1,128}$/
const SPACE = /[ \t\r\n]+/g

/** The origin's kind, or 'none'. */
export function originKind(origin: unknown): string {
  if (origin === null || typeof origin !== 'object') return 'none'
  const kind = (origin as { kind?: unknown }).kind
  return typeof kind === 'string' && kind !== '' ? kind : 'none'
}

function count(text: string, needle: string): number {
  let n = 0
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) n += 1
  return n
}

/** A tag's attributes, or null when a name is given twice. */
function attributes(tag: string): Map<string, string> | null {
  const out = new Map<string, string>()
  for (const m of tag.matchAll(ATTR)) {
    const name = m[1] ?? ''
    if (out.has(name)) return null
    out.set(name, m[2] ?? '')
  }
  return out
}

/** A message body as compared: ASCII whitespace trimmed, its runs made one space. Case is kept. */
export function threadBody(body: string): string {
  return body.replace(SPACE, ' ').replace(/^ /, '').replace(/ $/, '')
}

/** The command a message body is, if it is one as a whole. */
function bodyVerb(body: string): ThreadVerb | undefined {
  return Object.prototype.hasOwnProperty.call(THREAD_BODIES, body) ? THREAD_BODIES[body] : undefined
}

/**
 * The thread command this prompt is, if its message is one as a whole: to apply, or refused with the reason. Null for
 * any other prompt (a bare `/lk approve` included) and for an envelope whose message is not a command.
 */
export function threadCommandOf(text: unknown, origin: unknown): ThreadCommand | null {
  if (typeof text !== 'string') return null
  const t = text.replace(/^[ \t\r\n]+/, '').replace(/[ \t\r\n]+$/, '')
  if (!t.startsWith('<wake')) return null
  const m = MESSAGE.exec(t)
  if (m === null) return null
  const said = threadBody(m[2] ?? '')
  const verb = bodyVerb(said)
  if (verb === undefined) return null
  const kind = originKind(origin)
  const refuse = (why: string): ThreadCommand => ({ kind: 'refuse', verb, said, why, origin: kind })
  if (!THREAD_ORIGINS.includes(kind)) return refuse("it did not arrive as the person's own message")
  const open = WAKE_OPEN.exec(t)
  if (open === null || !t.endsWith('</wake>') || count(t, '<wake') !== 1 || t.includes('<relay') || t.includes('<event')) {
    return refuse('it is not a project-thread message')
  }
  const wake = attributes(open[1] ?? '')
  if (wake === null || wake.get('reason') === 'external-event') return refuse('it is not a project-thread message')
  if (count(t, '<message') !== 1 || count(t, '</message>') !== 1) return refuse('the prompt holds more than one message')
  const attrs = attributes(m[1] ?? '')
  if (attrs === null) return refuse('its message tag names an attribute twice')
  if (attrs.get('from') !== 'human') return refuse('it is not from a person')
  if (attrs.get('trust') !== 'principal') return refuse('it is not from the session owner')
  if (attrs.get('trigger') !== 'true') return refuse('it is not the message that woke the session')
  const id = attrs.get('id') ?? ''
  if (!ID.test(id)) return refuse('its message has no id')
  return { kind: 'apply', verb, said, id, origin: kind }
}

/** The applied ids with `id` added, newest last, at most THREAD_SEEN_MAX. */
export function rememberThread(seen: readonly string[], id: string): string[] {
  return [...seen.filter(s => s !== id), id].slice(-THREAD_SEEN_MAX)
}

const RAN = (said: string): string =>
  `loopkeeper: this project-thread message is the session owner's ${said} (slash commands do not run in project ` +
  'threads), so loopkeeper ran it before this turn: '

/**
 * What the model reads beside an applied command, as the carry-on prompt after `/lk approve` would say it: the
 * outcome's carry text when it has one, else its text and, when it went through, the carry-on sentence.
 */
export function threadAppliedText(said: string, outcome: { ok: boolean; text: string; carry?: string }): string {
  if (outcome.carry !== undefined && outcome.carry !== '') return RAN(said) + outcome.carry
  return RAN(said) + outcome.text + (outcome.ok ? ' Carry on with the task from where you stopped.' : ' Tell the user what it found.')
}

/**
 * What the model reads when applying the command threw after its message was claimed: the message stays used (a
 * replay applies nothing), and the person is told to approve again.
 */
export function threadFailedText(said: string): string {
  return (
    `loopkeeper: this project-thread message is the session owner's ${said}, but applying it failed, so the gates may ` +
    `not have changed. Tell the user to send ${said} again as a new message, or to run it in the session itself.`
  )
}

/** What the model reads beside a message already applied once. */
export function threadRepeatText(said: string): string {
  return `loopkeeper: this project-thread message was already applied as ${said}; it approved nothing more.`
}

/** What the model reads beside a refused one: nothing changed, and why. */
export function threadRefusedText(c: { said: string; why: string; origin: string }): string {
  return (
    `loopkeeper did not apply this project-thread message as ${c.said}: ${c.why} (origin ${c.origin}). No gate changed. ` +
    `Only the session owner's own thread message, ${c.said} and nothing else, approves; or they run it in the session itself.`
  )
}
