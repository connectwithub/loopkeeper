// sdk-origin.test.ts: only the person approves (ADR 0018). A command whose origin is `sdk` is one the SDK host sent
// with no person's stamp: the prompt of a session another Claude session started or woke, a -p run, an Agent SDK
// program. It never approves, rejects or loosens a gate, on the terminal or in the desktop app, and its refusal says
// why. The person's own still does: `composer` (Enter at the terminal, and the desktop app's typed commands, which it
// stamps as the person's) and `bridge` (Remote Control). A prompt from the SDK host still tightens: it spends the Ship
// approval as the person's prompt does.
import { expect, test } from 'claude-code/testing'

import { SDK_NOT_PERSON } from '../hooks/lib/names'
import { reviewWorld } from './review-world'
import { CWD, RUN, bash, lk, start, startTurn, tool, world } from './world'
import type { World } from './world'

const SDK = { kind: 'sdk' } as const
const SLOW = { timeoutMs: 30_000 }
const GSD = 'loopkeeper:stage:preset:' + CWD
const CARRY_ON = 'Carry on with the task from where you stopped.'
const PUSH = 'git push origin main'
const APPROVED_GATE = 'Approved the Validate plan gate; the pipeline may now move past it. File budget: 23 files a turn (13 planned + 10).'
const APPROVED_SHIP = 'Approved the Ship gate and moved to Ship: Claude may commit, push or open a PR.'

type Verdict = { decision: string; reason?: string }
const check = async ($: any, call: unknown): Promise<Verdict> => (await $.tool.check(call)) as Verdict

/** A command run from this origin: the text that came back. */
async function runAs($: any, command: string, args: string, origin: unknown): Promise<string> {
  const r = (await $.command.run({ command, args, ...RUN, origin } as never)) as { text?: string }
  return String(r?.text ?? '')
}

/** A person-only refusal as an `sdk` run reads it: the refusal, then why. */
const sdkRefused = (text: string): string => text + ' ' + SDK_NOT_PERSON

/** The prompts loopkeeper submitted to carry on, once its timers have run (a submit waits on a short timer). */
async function carried(w: World): Promise<unknown[]> {
  await w.clock.advance(5_000)
  return w.submitted.filter(s => typeof s.text === 'string' && s.text.endsWith(CARRY_ON))
}

/** The gsd preset, and a large task of 13 planned files moved to the Validate plan gate, which waits. */
async function atPlanGate($: any, on: any, surfaces?: string[]): Promise<World> {
  const w = world(on, { now: 1_000_000, ...(surfaces ? { surfaces } : {}) })
  w.store.set(GSD, 'gsd')
  await start($)
  await tool($, 'set_stage', { stage: 'plan', size: 'large', files: 13 })
  await lk($, 'validate-plan')
  return w
}

test('terminal: an sdk /lk approve or /lk reject is refused with why and changes nothing; the person approves', SLOW, async ($, on) => {
  const w = await atPlanGate($, on)
  for (const command of ['lk', 'loopkeeper']) {
    expect(await runAs($, command, 'approve', SDK)).toBe(sdkRefused('Only the person can approve a gate.'))
    expect(await runAs($, command, 'reject', SDK)).toBe(sdkRefused('Only the person can reject a gate.'))
  }
  // another plugin's refusal stays as it was: the why is for the SDK host's alone
  expect(await runAs($, 'lk', 'approve', { kind: 'plugin', name: 'other' })).toBe('Only the person can approve a gate.')
  expect(w.state.get('stageApproved') ?? []).not.toContain('validate-plan')
  expect(await lk($, 'status')).toContain('Gates: Validate plan pending')
  expect(await carried(w)).toEqual([])
  expect(await runAs($, 'lk', 'approve', { kind: 'composer' })).toBe(APPROVED_GATE)
  expect(w.state.get('stageApproved')).toContain('validate-plan')
  expect((await carried(w)).length).toBe(1)
})

test("bridge: the person's /lk approve through Remote Control approves", SLOW, async ($, on) => {
  const w = await atPlanGate($, on)
  expect(await runAs($, 'lk', 'approve', { kind: 'bridge' })).toBe(APPROVED_GATE)
  expect(w.state.get('stageApproved')).toContain('validate-plan')
})

test('no origin (an engine that stamps none) still counts as the person', SLOW, async ($, on) => {
  const w = await atPlanGate($, on)
  const r = (await $.command.run({ command: 'lk', args: 'approve' } as never)) as { text?: string }
  expect(r?.text).toBe(APPROVED_GATE)
  expect(w.state.get('stageApproved')).toContain('validate-plan')
})

test("desktop: an sdk /lk approve at QA is refused and grants nothing; the person's typed one (composer) opens Ship", SLOW, async ($, on) => {
  const w = world(on, { now: 1_000_000, surfaces: ['desktop'] })
  w.store.set(GSD, 'gsd')
  // the desktop app hosts Claude Code through the SDK: no person at a terminal, an app surface attached
  await $.session.start({ cwd: CWD, surface: null, isInteractive: false })
  await lk($, 'size small')
  expect(await lk($, 'qa')).toContain('to QA')
  expect(await runAs($, 'lk', 'approve', SDK)).toBe(sdkRefused('Only the person can approve a gate.'))
  expect(w.state.get('stageApproved') ?? []).not.toContain('ship')
  expect(w.state.get('gateMergeCredit')).not.toBe(true)
  expect(await carried(w)).toEqual([])
  expect(await lk($, 'approve')).toBe(APPROVED_SHIP)
  expect((await check($, bash(PUSH))).decision).toBe('allow')
})

test('desktop: every /lk gates word that opens or loosens a gate is refused from sdk; the person still grants', SLOW, async ($, on) => {
  const w = world(on, { now: 1_000_000, surfaces: ['desktop'] })
  w.store.set(GSD, 'gsd')
  await start($)
  const words: Array<[string, string]> = [
    ['gates ship ok', 'Only the user can approve shipping.'],
    ['gates merge ok', 'Only the user can allow a push or merge to the default branch.'],
    ['gates plan ok', 'Only the user can approve the plan.'],
    ['gates allow docs/decisions/ADR-1.md', 'Only the user can allow a protected path.'],
    ['gates max 40', 'Only the user can change the files-per-turn limit.'],
    ['gates off', 'Only the user can turn the gates off.'],
    ['gates plan required off', 'Only the user can turn requirePlan off.'],
    ['gates ship gate off', 'Only the user can turn the ship gate off.'],
  ]
  for (const [args, text] of words) expect(await runAs($, 'lk', args, SDK)).toBe(sdkRefused(text))
  // nothing granted, nothing loosened, nothing answered, nothing carried on
  expect(w.state.get('gateEnabled')).not.toBe(false)
  expect(w.state.get('gatePlanOk')).not.toBe(true)
  expect(w.state.get('gateShipOk')).not.toBe(true)
  expect(w.state.get('gateMergeCredit')).not.toBe(true)
  expect((w.state.get('gateAnswered') as { seq: number } | undefined)?.seq ?? 0).toBe(0)
  expect(w.store.has('loopkeeper:gates:shipOk:sess-1')).toBe(false)
  expect(w.store.has('loopkeeper:gates:overrides:sess-1')).toBe(false)
  expect((await check($, bash('git commit -m x'))).decision).toBe('deny')
  expect((await check($, bash(PUSH))).decision).not.toBe('allow')
  expect(await carried(w)).toEqual([])
  // the person's own still grants (in the gsd preset the Ship gate holds the push too, so ship ok lets it go)
  expect(await lk($, 'gates merge ok')).toBe('The next push or merge to the default branch is allowed (once).')
  expect(w.state.get('gateMergeCredit')).toBe(true)
  expect(await lk($, 'gates ship ok')).toContain('shipping approved for this session')
  expect(w.store.has('loopkeeper:gates:shipOk:sess-1')).toBe(true)
  expect((await check($, bash(PUSH))).decision).toBe('allow')
})

test('/lk-reviews more and a raised max are refused from sdk; the person still allows more passes', SLOW, async ($, on) => {
  const w = reviewWorld(on)
  await start($)
  for (const score of [7, 7.5, 8, 8.2]) await tool($, 'review_cycle', { subject: 'sf', score })
  expect(await runAs($, 'lk-reviews', 'more sf', SDK)).toBe(sdkRefused('Only the user can allow more review passes.'))
  const raised = await runAs($, 'lk-reviews', 'max 6 sf', SDK)
  expect(raised).toContain('Only the user can raise')
  expect(raised.endsWith(SDK_NOT_PERSON)).toBe(true)
  expect(String((await tool($, 'review_status', { subject: 'sf' })).result)).toContain('cycle 4/4')
  expect((w.state.get('reviewAnswered') as { seq: number } | undefined)?.seq ?? 0).toBe(0)
  // lowering a limit tightens, so it works from anyone, the SDK host included, with no why added
  expect(await runAs($, 'lk-reviews', 'max 3 sf', SDK)).toContain('Max cycles for sf is now 3')
  expect(await runAs($, 'lk-reviews', 'more sf', { kind: 'composer' })).toContain('Allowed')
})

test('a prompt from the SDK host still spends the Ship approval, as the person\'s does: sdk only ever tightens', SLOW, async ($, on) => {
  const w = world(on)
  w.store.set(GSD, 'gsd')
  await startTurn($)
  await lk($, 'size small')
  await lk($, 'ship')
  expect(await lk($, 'approve')).toContain('Approved the Ship gate')
  expect((await check($, bash('git commit -m x'))).decision).toBe('allow')
  expect(w.state.get('stageShipUsed')).toBe(true)
  await $.prompt.submit({ text: 'and tidy the README', origin: SDK } as never)
  expect(w.state.get('stageShipUsed')).toBe(false)
  expect(w.state.get('stageApproved')).not.toContain('ship')
  expect((await check($, bash('git push -u origin feature'))).decision).toBe('deny')
})

// ---- The pipeline words that loosen a gate (ADR 0018): the person's alone; the tightening forms work from anyone ----

const PLUGIN_ORIGIN = { kind: 'plugin', name: 'other' } as const
/** The refusal as each origin reads it: with why for the SDK host, as it was for a plugin. */
const refusedFor = (origin: unknown, text: string): string => (origin === SDK ? sdkRefused(text) : text)

test('/lk preset <name>, approval auto and a raised small-max from sdk or a plugin are refused and change nothing', SLOW, async ($, on) => {
  const w = world(on, { now: 1_000_000 })
  w.store.set(GSD, 'gsd')
  await start($)
  expect(await lk($, 'approval ask')).toContain('Plan approval: ask')
  for (const origin of [SDK, PLUGIN_ORIGIN]) {
    expect(await runAs($, 'lk', 'preset default', origin)).toBe(refusedFor(origin, 'Only the person can change the pipeline preset.'))
    expect(await runAs($, 'loopkeeper', 'preset default', origin)).toBe(refusedFor(origin, 'Only the person can change the pipeline preset.'))
    expect(await runAs($, 'lk', 'approval auto', origin)).toBe(refusedFor(origin, 'Only the person can turn plan approval to auto. Ask works from anyone.'))
    expect(await runAs($, 'lk', 'small-max 10', origin)).toBe(refusedFor(origin, 'Only the person can raise the small-task limit. Lowering it works from anyone.'))
  }
  expect(w.state.get('stagePreset')).toBe('gsd')
  expect(w.store.get(GSD)).toBe('gsd')
  expect(w.state.get('stageApproval')).toBe('ask')
  expect(w.state.get('stageSmallMax')).toBe(3)
  // reading, and the forms that tighten, work from the SDK host
  expect(await runAs($, 'lk', 'preset', SDK)).toContain('Preset: gsd')
  expect(await runAs($, 'lk', 'approval ask', SDK)).toContain('Plan approval: ask')
  expect(await runAs($, 'lk', 'small-max 3', SDK)).toBe('A small task may now touch at most 3 files (this session).')
  expect(await runAs($, 'lk', 'small-max 2', SDK)).toBe('A small task may now touch at most 2 files (this session).')
  // the person's still loosen
  expect(await lk($, 'small-max 10')).toBe('A small task may now touch at most 10 files (this session).')
  expect(await lk($, 'approval auto')).toContain('Plan approval: auto')
  expect(await lk($, 'preset default')).toContain('Pipeline preset default')
  expect(w.state.get('stagePreset')).toBe('default')
})

test('/lk waive from sdk or a plugin is refused and the verifier stays required; the person waives it', SLOW, async ($, on) => {
  const w = await atPlanGate($, on)
  for (const origin of [SDK, PLUGIN_ORIGIN]) {
    expect(await runAs($, 'lk', 'waive', origin)).toBe(refusedFor(origin, 'Only the person can waive a verifier.'))
  }
  expect(w.state.get('stageVerified') ?? []).not.toContain('validate-plan')
  expect(await lk($, 'waive')).toBe('Marked the Validate plan verifier as satisfied by the user.')
  expect(w.state.get('stageVerified')).toContain('validate-plan')
})

test('/lk off and /lk loop off from sdk or a plugin are refused before any concern flips; /lk loop on works from anyone', SLOW, async ($, on) => {
  const w = world(on, { now: 1_000_000 })
  w.store.set(GSD, 'gsd')
  w.store.set('loopkeeper:routing:mode', true)
  w.store.set('loopkeeper:routing:loop', true)
  await start($)
  const planRequired = () => (w.store.get('loopkeeper:gates:overrides:sess-1') as { requirePlan?: boolean } | undefined)?.requirePlan
  expect(w.state.get('routeMode')).toBe(true)
  expect(planRequired()).toBe(true)
  const words: Array<[string, string]> = [['lk', 'off'], ['lk', 'OFF'], ['loopkeeper', 'off'], ['lk', 'loop off'], ['lk', 'Loop  Off']]
  for (const origin of [SDK, PLUGIN_ORIGIN]) {
    for (const [command, args] of words) {
      expect(await runAs($, command, args, origin)).toBe(refusedFor(origin, 'Only the person can turn the loop off.'))
    }
  }
  // nothing flipped: GSD mode, its loop, the gsd preset and the plan requirement all stand
  expect(w.state.get('routeMode')).toBe(true)
  expect(w.state.get('routeLoop')).toBe(true)
  expect(w.store.get('loopkeeper:routing:mode')).toBe(true)
  expect(w.state.get('stagePreset')).toBe('gsd')
  expect(planRequired()).toBe(true)
  // switching on tightens, so the SDK host may
  expect(await runAs($, 'lk', 'loop on', SDK)).not.toContain('Only the person')
  // the person's off still switches the loop off: the preset goes back to default and the plan is no longer required
  await lk($, 'off')
  expect(w.state.get('routeMode')).toBe(false)
  expect(w.state.get('stagePreset')).toBe('default')
  expect(planRequired()).toBe(false)
  // and /lk on, which tightens, works from the SDK host: GSD mode, the gsd preset and the plan requirement come back
  expect(await runAs($, 'lk', 'on', SDK)).not.toContain('Only the person')
  expect(w.state.get('routeMode')).toBe(true)
  expect(w.state.get('stagePreset')).toBe('gsd')
  expect(planRequired()).toBe(true)
})

test('/lk reset from sdk or a plugin is refused while plan approval waits for the person; with no hold it resets', SLOW, async ($, on) => {
  const w = world(on, { now: 1_000_000 })
  w.store.set(GSD, 'gsd')
  await start($)
  await $.prompt.submit({ text: 'Plan the cache, and wait for my approval before editing', origin: { kind: 'composer' } } as never)
  expect(w.state.get('stageHoldPlan')).toBe(true)
  for (const origin of [SDK, PLUGIN_ORIGIN]) {
    expect(await runAs($, 'lk', 'reset', origin)).toBe(refusedFor(origin, 'Only the person can reset while plan approval waits for them.'))
  }
  expect(w.state.get('stageHoldPlan')).toBe(true)
  // the person's reset lifts the hold; then, with none on, a reset from the SDK host only clears approvals
  expect(await lk($, 'reset')).toContain('gate approvals cleared')
  expect(w.state.get('stageHoldPlan')).toBe(false)
  expect(await runAs($, 'lk', 'reset', SDK)).toContain('gate approvals cleared')
})
