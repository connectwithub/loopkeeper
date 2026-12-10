// Unreleased: a subagent hands its card to an external runtime through a telemetry file
// (`agent-map:telemetry <path>` in a tool output): pickup, the path rules, validation, the card and the fallback.
import { expect, test } from 'claude-code/testing'

import { blankAgent, MAX_TELEMETRY_BYTES, parseTelemetry, telemetryMarker, telemetryPathOk, withExternal } from '../hooks/model'
import { modelLine, statsText } from '../hooks/pane'
import { complete, setup, spawn, start, step, usage } from './fixtures'
import type { World } from './fixtures'

const HOME = '/home/tester'
const FILE = HOME + '/.claude/agent-map/telemetry/job-1.json'
const T0 = 1_000_000

const body = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    provider: 'Acme',
    model: 'acme-fast-2',
    effort: 'low',
    status: 'running',
    startedAt: T0 - 20_000,
    tokens: { input: 3_000, output: 500, cacheRead: 7_000, cacheWrite: 0, reasoning: 200 },
    contextUsed: 10_000,
    contextWindow: 200_000,
    tools: 4,
    ...over,
  })

const transcript = (text: string) => [{ role: 'assistant', text: '', toolUses: [{ tool_use_id: 'x', tool: 'Bash', input: { command: 'run.sh start' }, text }] }]
const marker = (path = FILE) => 'job-1\nagent-map:telemetry ' + path + '\n'
const cmd = async ($: any, args: string) => (await $.command.run({ command: 'lk-agents', args })).text as string

const ALLOW = '{"externalAgents":["delegate"]}'

async function agent($: any, world: World, config: string | null = ALLOW) {
  if (config !== null) world.files.set(HOME + '/.claude/agent-map.json', config)
  await start($)
  await spawn($, { toolUseId: 'tu-1', description: 'ask the other runtime', type: 'delegate', model: 'haiku', background: true })
  expect(world.list.length).toBe(0)
}
async function cards($: any) {
  await cmd($, 'cards')
  return cmd($, 'text')
}

test('telemetryMarker takes the last marker line of the tool outputs, and nothing else', () => {
  expect(telemetryMarker(transcript(marker()))).toBe(FILE)
  expect(telemetryMarker(transcript('a\nagent-map:telemetry /a.json\nb\nagent-map:telemetry /b.json'))).toBe('/b.json')
  // The agent's own words and a marker inside a line are not a hand-over
  expect(telemetryMarker([{ role: 'assistant', text: 'agent-map:telemetry /a.json', toolUses: [] }])).toBe(undefined)
  expect(telemetryMarker(transcript('echo "agent-map:telemetry /a.json"'))).toBe(undefined)
  expect(telemetryMarker([{ role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 'x', text: 'agent-map:telemetry /c.json', isError: false }] }])).toBe('/c.json')
  expect(telemetryMarker('nope')).toBe(undefined)
})

test('telemetryPathOk allows a plain .json file directly in the telemetry folder of the home folder only', () => {
  expect(telemetryPathOk(FILE, HOME)).toBe(FILE)
  expect(telemetryPathOk(FILE, HOME + '/')).toBe(FILE)
  for (const bad of [
    '/etc/passwd',
    HOME + '/.claude/agent-map/telemetry/../../../.ssh/id.json',
    HOME + '/.claude/agent-map/telemetry/sub/job.json',
    HOME + '/.claude/agent-map/telemetry/job.txt',
    HOME + '/.claude/agent-map/telemetry/.hidden.json',
    HOME + '/.claude/agent-map/telemetry-evil/job.json',
    '/home/tester2/.claude/agent-map/telemetry/job.json',
    'telemetry/job.json',
    undefined,
    42,
  ]) {
    expect(telemetryPathOk(bad, HOME)).toBe(undefined)
  }
  expect(telemetryPathOk(FILE, undefined)).toBe(undefined)
})

test('parseTelemetry keeps a valid file, defaults what is left out and refuses the rest', () => {
  const x = parseTelemetry(body({ endedAt: T0, status: 'done' }))
  expect(x).toEqual({
    provider: 'Acme',
    model: 'acme-fast-2',
    effort: 'low',
    status: 'done',
    startedAt: T0 - 20_000,
    endedAt: T0,
    tokens: { input: 3_000, output: 500, cacheRead: 7_000, cacheWrite: 0, reasoning: 200 },
    contextUsed: 10_000,
    contextWindow: 200_000,
    tools: 4,
  })
  const bare = parseTelemetry(JSON.stringify({ provider: 'Acme', model: 'm', status: 'running', startedAt: 5 }))
  expect(bare?.tokens).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 })
  expect(bare?.effort).toBe('')
  // Control characters and a long name do not reach the card; negative or fractional counts are cleaned
  const dirty = parseTelemetry(body({ model: 'm\u001b[31mx' + 'y'.repeat(100), tools: -3, contextUsed: 12.9 }))
  expect(dirty?.model.includes('\u001b')).toBe(false)
  expect(dirty!.model.length).toBeLessThanOrEqual(48)
  expect(dirty?.tools).toBe(0)
  expect(dirty?.contextUsed).toBe(12)
  for (const bad of ['{not json', '[]', 'null', body({ status: 'weird' }), body({ provider: '' }), body({ model: 5 }), body({ startedAt: 'now' }), 'x'.repeat(MAX_TELEMETRY_BYTES + 1), undefined]) {
    expect(parseTelemetry(bad)).toBe(undefined)
  }
})

test('withExternal shows the external run: model, effort, tokens, context, tools, time; an unknown model has no cost', () => {
  const own = { ...blankAgent('a', T0 - 50_000), model: 'claude-haiku-4-5', effort: 'high', toolCalls: 99, status: 'running' as const, isSpawned: true }
  const x = parseTelemetry(body())!
  const shown = withExternal({ ...own, external: x })
  expect(shown.model).toBe('acme-fast-2')
  expect(shown.toolCalls).toBe(4)
  expect(shown.tokens).toEqual({ input: 3_000, output: 500, cacheRead: 7_000, cacheCreate: 0 })
  expect(shown.costUsd).toBe(null)
  expect(modelLine(shown)).toBe('Acme · acme-fast-2 · low')
  // 10k of the file's own 200k window, 20 s since the external start
  expect(statsText(shown, T0, 1_000_000)).toBe('ctx 5% · 11k — 0:20')
  // A model the table knows is priced from the file's tokens
  const priced = withExternal({ ...own, external: { ...x, model: 'claude-haiku-4-5' } })
  expect(Math.abs((priced.costUsd ?? 0) - (3_000 * 1 + 500 * 5 + 7_000 * 0.1) / 1_000_000) < 1e-9).toBe(true)
  // Without telemetry the record is untouched (same object)
  expect(withExternal(own)).toBe(own)
  // An ended agent takes the external end for its duration
  const ended = withExternal({ ...own, status: 'done', endedAt: T0 + 5_000, external: { ...x, status: 'done', endedAt: T0 } })
  expect(ended.durationMs).toBe(20_000)
  // ...but a file still saying running does not outlast the agent
  const crashed = withExternal({ ...own, status: 'done', endedAt: T0 + 5_000, external: x })
  expect(crashed.durationMs).toBe(25_000)
})

test('a marker in a running agent\'s tool output hands its card to the file: the card shows the file\'s figures', async ($, on) => {
  const world = setup(on)
  await agent($, world)
  world.transcripts.set('agent-tu-1', transcript(marker()))
  world.files.set(FILE, body())
  await world.clock.advance(4_000)
  const text = await cards($)
  expect(text).toContain('Acme acme-fast-2')
  expect(text).toContain('4 tools')
  expect(text).toContain('11k tok')
  // The file moves on: the next tick shows it
  world.files.set(FILE, body({ tools: 9, status: 'done', endedAt: T0 + 3_000 }))
  await world.clock.advance(2_000)
  expect(await cmd($, 'text')).toContain('9 tools')
})

test('a path outside the telemetry folder is refused: the card keeps the agent\'s own figures', async ($, on) => {
  const world = setup(on)
  await agent($, world)
  const evil = HOME + '/.ssh/telemetry.json'
  world.transcripts.set('agent-tu-1', transcript(marker(evil)))
  world.files.set(evil, body())
  await world.clock.advance(4_000)
  const text = await cards($)
  expect(text).not.toContain('Acme')
  expect(text).toContain('0 tools')
})

test('a symbolic link, an oversized file and a malformed file are ignored', async ($, on) => {
  const world = setup(on)
  await agent($, world)
  world.transcripts.set('agent-tu-1', transcript(marker()))
  // The path is a link out of the folder
  world.files.set(FILE, body())
  world.stats.set(FILE, { link: true, real: '/etc/other.json' })
  await world.clock.advance(4_000)
  expect(await cards($)).not.toContain('Acme')
  // Too big
  world.stats.delete(FILE)
  world.files.set(FILE, body({ model: 'm' + 'x'.repeat(MAX_TELEMETRY_BYTES) }))
  world.stats.set(FILE, { mtime: 2 })
  await world.clock.advance(2_000)
  expect(await cmd($, 'text')).not.toContain('Acme')
  // Malformed
  world.files.set(FILE, '{"provider": ')
  world.stats.set(FILE, { mtime: 3 })
  await world.clock.advance(2_000)
  expect(await cmd($, 'text')).not.toContain('Acme')
  // A good file at last
  world.files.set(FILE, body())
  world.stats.set(FILE, { mtime: 4 })
  await world.clock.advance(2_000)
  expect(await cmd($, 'text')).toContain('Acme')
})

test('an agent without a marker is untouched, and a failing transcript read is not an error', async ($, on) => {
  const world = setup(on)
  await agent($, world)
  await world.clock.advance(10_000)
  expect(await cards($)).not.toContain('Acme')
  world.transcripts.set('agent-tu-1', transcript('no hand-over here'))
  await world.clock.advance(4_000)
  expect(await cmd($, 'text')).not.toContain('Acme')
})

test('the agent\'s own requests do not overwrite the telemetry on the card', async ($, on) => {
  const world = setup(on)
  await agent($, world)
  world.transcripts.set('agent-tu-1', transcript(marker()))
  world.files.set(FILE, body())
  await world.clock.advance(4_000)
  await step($, world, 'agent-tu-1', usage(50_000, 9_000, 0, 0, 'claude-haiku-4-5'))
  await $.tool.call({ tool: 'Bash', agentId: 'agent-tu-1', command: 'sleep 1' })
  const text = await cards($)
  expect(text).toContain('Acme acme-fast-2')
  expect(text).toContain('11k tok')
  expect(text).not.toContain('59k')
})

test('a file that changes while its stat answer stays the same is still read on the next tick', async ($, on) => {
  const world = setup(on)
  await agent($, world)
  world.transcripts.set('agent-tu-1', transcript(marker()))
  world.files.set(FILE, body({ tools: 1, tokens: {} }))
  await world.clock.advance(4_000)
  expect(await cards($)).toContain('1 tool ')
  // Same mtime and size class: only the content moved
  world.files.set(FILE, body({ tools: 2 }))
  await world.clock.advance(2_000)
  const text = await cmd($, 'text')
  expect(text).toContain('2 tools')
  expect(text).toContain('11k tok')
})

test('real epoch times (2026) are kept: the duration is the run\'s, running and ended', () => {
  const start = 1_796_862_193_889
  const x = parseTelemetry(body({ startedAt: start }))!
  expect(x.startedAt).toBe(start)
  const own = { ...blankAgent('a', start), status: 'running' as const, isSpawned: true }
  const shown = withExternal({ ...own, external: x })
  // 45 s into the run
  expect(statsText(shown, start + 45_000, 1_000_000)).toBe('ctx 5% · 11k — 0:45')
  const end = start + 60_000
  const done = withExternal({ ...own, status: 'done', endedAt: end + 2_000, external: { ...x, status: 'done', endedAt: end } })
  expect(statsText(done, end + 90_000, 1_000_000)).toBe('ctx 5% · 11k — 1:00')
  // The agent's end stands in when the file never got an endedAt
  const noEnd = withExternal({ ...own, status: 'done', endedAt: end, external: x })
  expect(statsText(noEnd, end + 90_000, 1_000_000)).toBe('ctx 5% · 11k — 1:00')
})

test('a finished card shows the file\'s endedAt minus startedAt, read at the agent\'s end even between two ticks', async ($, on) => {
  const world = setup(on)
  await agent($, world)
  world.transcripts.set('agent-tu-1', transcript(marker()))
  world.files.set(FILE, body())
  await world.clock.advance(4_000)
  // The job ends 65.6 s after it began and the agent returns before the next tick can read the file
  world.files.set(FILE, body({ status: 'done', endedAt: T0 - 20_000 + 65_600 }))
  await complete($, 'agent-tu-1', 73_600)
  await cmd($, 'tree')
  const text = await cmd($, 'text')
  expect(text).toContain('01:05')
  expect(text).not.toContain('01:13')
})

test('only an agent type listed in externalAgents is handed over: another type that prints the marker keeps its own figures', async ($, on) => {
  const world = setup(on)
  world.files.set(HOME + '/.claude/agent-map.json', ALLOW)
  await start($)
  await spawn($, { toolUseId: 'tu-1', description: 'just a builder', type: 'general-purpose', model: 'haiku', background: true })
  await spawn($, { toolUseId: 'tu-2', description: 'the forwarder', type: 'delegate', model: 'haiku', background: true })
  for (const id of ['agent-tu-1', 'agent-tu-2']) world.transcripts.set(id, transcript(marker()))
  world.files.set(FILE, body())
  await world.clock.advance(4_000)
  const text = await cmd($, 'text')
  const lines = text.split('\n')
  expect(lines.find(l => l.includes('the forwarder'))).toContain('Acme')
  expect(lines.find(l => l.includes('just a builder'))).not.toContain('Acme')
})

for (const config of [null, '{}', '{"externalAgents":[]}', '{"externalAgents":"delegate"}', '{bad']) {
  test('with no externalAgents list, or an empty or malformed one, the feature is off: ' + String(config), async ($, on) => {
    const world = setup(on)
    await agent($, world, config)
    world.transcripts.set('agent-tu-1', transcript(marker()))
    world.files.set(FILE, body())
    await world.clock.advance(4_000)
    expect(await cards($)).not.toContain('Acme')
  })
}
