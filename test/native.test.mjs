import assert from 'node:assert/strict'
import test from 'node:test'
import { createNative } from '../src/native.ts'

// Unit double for the rc.5 service contract. No DSH directories are created.
function setup() {
  const root = { id: 'root', options: {}, session: { header: {} } }
  const agents = new Map([[root.id, root]])
  const listeners = new Map()
  const events = []
  const calls = []
  const result = Promise.withResolvers()
  const subagents = {
    rootOf: () => root,
    getProvider: name => name === 'spawn' && { continuable: true, inheritsParentContext: false },
    resolveMaxDepth: () => 1,
    capacityOf: () => ({ running: 2, limit: 5 }),
    async startActivation(spec) {
      calls.push(spec)
      return {
        childId: 'child',
        result: result.promise,
        async dispose() { calls.push('disposed'); result.resolve({ stopReason: 'aborted' }) },
      }
    },
    async sendMessage(...args) { calls.push(args) },
    interrupt(...args) { calls.push(args) },
  }
  const api = createNative({ agents, subagents, on: (key, fn) => listeners.set(key, fn) }, e => events.push(e))
  const input = { name: 'reviewer', brief: 'review only', signal: new AbortController().signal }
  return { root, agents, events, listeners, calls, result, subagents, api, input }
}

test('native spawn uses the current depth and capacity and leaves model, tools and working directory to DSH', async () => {
  const { root, api, input, calls, subagents } = setup()
  assert.equal(api.capacity(root), 3)
  root.session.header.delegationDepth = 1
  assert.equal(api.capacity(root), 0)
  root.session.header.delegationDepth = 0
  subagents.capacityOf = () => ({ running: 4, limit: 3 })
  assert.equal(api.capacity(root), 0)
  subagents.capacityOf = () => ({ running: 0, limit: 2 })
  assert.equal(await api.spawn(root, input), 'child')
  assert.deepEqual(calls[0], {
    name: 'reviewer', label: 'Swarm · @reviewer', prompt: [{ type: 'text', text: 'review only' }],
    provider: 'spawn', parent: root, maxDepth: 1, delivery: 'caller', signal: calls[0].signal,
  })
  await api.dispose()
  assert.equal(calls.at(-1), 'disposed')
  await assert.rejects(api.spawn(root, input), { name: 'AbortError' })
})

test('only a committed sibling-name collision triggers a single retry', async () => {
  const { root, api, input, calls, subagents } = setup()
  const start = subagents.startActivation
  const seen = []
  subagents.startActivation = async spec => {
    seen.push(spec.name)
    if (seen.length === 1) throw Object.assign(new Error('used'), { code: 'DUPLICATE_AGENT_NAME' })
    return start(spec)
  }
  await api.spawn(root, { ...input, name: 'a'.repeat(32) })
  assert.equal(seen.length, 2)
  assert.match(seen[1], /^a{23}-[0-9a-f]{8}$/)
  subagents.startActivation = async () => { calls.push('declined'); throw new Error('policy') }
  await assert.rejects(api.spawn(root, input), /policy/)
  assert.equal(calls.filter(c => c === 'declined').length, 1)
  await api.dispose()
})

test('events distinguish residency epochs, and private answers stay out of the board', async () => {
  const { listeners, events, api, calls } = setup()
  const base = { local: true, id: 'other', parentSessionId: 'root', runId: '1' }
  listeners.get('subagent/start')(base)
  listeners.get('subagent/end')({ ...base, stopReason: 'completed', lastAssistantMessage: ['private'] })
  listeners.get('subagent/end')({ ...base, runId: '2', stopReason: 'error' })
  assert.deepEqual(events, [
    { state: 'start', parent: 'root', id: 'other', runId: '1' },
    { state: 'end', parent: 'root', id: 'other', runId: '1' },
    { state: 'end', parent: 'root', id: 'other', runId: '2', error: 'error' },
  ])
  await api.dispose()
  assert.deepEqual(calls, [])
})

test('peer delivery preserves the sender, cold continuation stop uses the live ancestor and waits for idle', async () => {
  const { api, input, agents, root, result, calls } = setup()
  const peer = { id: 'peer' }
  await api.spawn(root, input)
  result.resolve({ stopReason: 'completed' })
  await api.send(peer, 'child', 'please verify', input.signal)
  assert.deepEqual(calls[1].slice(0, 3), [peer, 'child', [{ type: 'text', text: 'please verify' }]])
  const idle = Promise.withResolvers()
  agents.set('child', { whenIdle: () => idle.promise })
  await assert.rejects(api.stop(peer, 'child'))
  await assert.rejects(api.stop(root, 'root'))
  let stopped = false
  const stop = api.stop(root, 'child').then(() => { stopped = true })
  await Promise.resolve()
  assert.equal(stopped, false)
  assert.deepEqual(calls[2], ['child', { kind: 'ancestor', agent: root }])
  idle.resolve()
  await stop
  assert.equal(stopped, true)
  await assert.rejects(api.send(peer, 'child', 'late', input.signal), { name: 'AbortError' })
  await api.dispose()
  assert.equal(calls.length, 3)
})

test('unload aborts pending admission and joins a simultaneous publication', async () => {
  const { root, api, input, subagents, calls } = setup()
  const publication = Promise.withResolvers()
  const start = subagents.startActivation
  subagents.startActivation = async spec => {
    await publication.promise
    assert.equal(spec.signal.aborted, true)
    return start(spec)
  }
  const admission = api.spawn(root, input)
  const shutdown = api.dispose()
  publication.resolve()
  await Promise.all([admission, shutdown])
  assert.equal(calls.at(-1), 'disposed')
})

test('unload leaves a completed child subsequently opened outside Swarm alone', async () => {
  const { root, api, input, result, listeners, calls } = setup()
  await api.spawn(root, input)
  const event = { local: true, id: 'child', parentSessionId: 'root', runId: '1' }
  listeners.get('subagent/end')({ ...event, stopReason: 'completed' })
  result.resolve({ stopReason: 'completed' })
  listeners.get('subagent/start')({ ...event, runId: '2' })
  await api.dispose()
  assert.equal(calls.length, 1)
})
