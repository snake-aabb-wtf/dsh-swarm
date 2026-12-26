import assert from 'node:assert/strict'
import test from 'node:test'
import { Session } from '@deepseek-ai/dsh-session-store'
import { apply, Config } from '../lib/index.js'

// Two live parent sessions share one plugin, registry, event bus and host.
// Only the host is simulated. Each parent has its own rc.5 Session object.
test('parallel swarms isolate same-name members, usage, authorization and cancellation', async t => {
  const events = {}, effects = [], sent = [], cancelled = [], warnings = []
  const agents = new Map(), states = new Map(), children = new Map()
  const gate = Promise.withResolvers()
  let projection, command, registry, epoch

  function root(id) {
    const log = []
    const store = {
      header: { id }, inheritedEventCount: 0,
      get seq() { return log.length }, get isEmpty() { return !log.length },
      snapshotEvents: () => log.slice(),
      append(records) {
        for (const e of records) {
          assert.equal(e.ignorable, true)
          assert.equal(e.data.root, id)
          log.push(e)
          states.set(id, projection.apply(states.get(id), e))
        }
      },
    }
    const agent = {
      id, log, status: 'idle', options: {}, model: { current: () => ({ model: 'model-' + id }) },
      session: Session.fromData(store, { mode: 'create' }),
      followup: () => {}, cancel: () => cancelled.push(id),
    }
    agents.set(id, agent)
    return agent
  }
  const a = root('alpha'), b = root('beta')
  const snapshot = agent => projection.wire.viewSchema.parse(projection.wire.view(states.get(agent.id)))
  const rootOf = agent => agents.get(agent.session.header.parentSession ?? agent.id)
  function emit(agent, offset, type, data) {
    const event = { type, time: epoch + offset, seq: agent.seq ?? 0, data }
    agent.seq = event.seq + 1
    // The parent projection consumes native events directly. Child events
    // instead reach the plugin listener, which schedules numeric records.
    if (agent === rootOf(agent)) states.set(agent.id, projection.apply(states.get(agent.id), event))
    events['session/event'](agent.session, event)
  }
  function settle(child, stopReason = 'completed') {
    child.status = 'idle'
    events['subagent/end']({ ...child.run, stopReason })
    child.result.resolve({ stopReason })
  }
  const ctx = {
    sessions: { flush: async () => true },
    sessionProjections: { async register(def) {
      projection = def
      for (const agent of [a, b]) states.set(agent.id, def.init(agent.session.header, 0))
      return { stateOf: session => states.get(session.header.id) }
    } },
    commands: { register: c => { command = c } },
    tools: { include: r => { registry = r }, get: (name, agent) => name === 'subagent' ? {} : registry.get(name, agent) },
    agents: { get: id => agents.get(id), list: () => agents.values() },
    on: (name, fn) => { events[name] = fn }, effect: fn => effects.unshift(fn()),
    logger: { warn: text => warnings.push(text) },
    subagents: {
      rootOf, getProvider: () => ({ continuable: true, inheritsParentContext: false }),
      capacityOf: () => ({ limit: 2, running: 0 }), resolveMaxDepth: () => 1,
      async startActivation({ childId: id, name, parent }) {
        const run = { id, parentSessionId: parent.id, runId: 'run-' + id, local: true }
        const child = {
          id, run, status: 'running', model: parent.model, result: Promise.withResolvers(),
          session: { header: { id, origin: 'subagent', parentSession: parent.id } },
        }
        agents.set(id, child)
        children.set(parent.id + '/' + name, child)
        events['subagent/start'](run)
        // This arrives before the start promise publishes its receipt.
        emit(child, 0, 'turn/start', { turn: 1 })
        await gate.promise
        return { childId: id, result: child.result.promise, async dispose() {
          cancelled.push(id)
          settle(child, 'aborted')
        } }
      },
      async sendMessage(sender, id) { sent.push([sender.id, id]) },
      interrupt: id => cancelled.push(id),
    },
  }
  await apply(ctx, Config({ quietSeconds: 0 }))
  t.after(async () => {
    gate.resolve()
    for (const release of effects) await release()
  })
  const signal = new AbortController().signal
  const cmd = (agent, rawInput) => command.handler({ agent, rawInput, signal })
  const tool = (agent, name) => registry.get('swarm_' + name, agent)
  const run = (agent, name, args) => tool(agent, name).execute(args, { agent, signal })
  const pass = { verdict: 'pass', to: ['coordinator'], text: 'verified' }
  for (const agent of [a, b]) assert.equal((await cmd(agent, agent.id + ' task')).kind, 'success')
  assert.notEqual(snapshot(a).id, snapshot(b).id)
  epoch = Math.max(snapshot(a).started, snapshot(b).started)
  const dispatched = Promise.all([a, b].map(agent =>
    run(agent, 'assign', { members: [{ name: 'api', brief: agent.id + ' only' }] })))
  await new Promise(setImmediate)
  gate.resolve()
  assert.equal(children.size, 4)
  await dispatched
  const [aw, av, bw, bv] = ['alpha/api', 'alpha/verifier', 'beta/api', 'beta/verifier'].map(k => children.get(k))
  assert.equal(new Set([aw, av, bw, bv].map(m => m.id)).size, 4)
  for (const [agent, worker, reviewer] of [[a, aw, av], [b, bw, bv]]) {
    assert.deepEqual(snapshot(agent).members.slice(2).map(m => m.session), [worker.id, reviewer.id])
    assert.equal(JSON.parse(await run(worker, 'board', {})).title, agent.id + ' task')
    assert.equal(tool(worker, 'manage'), undefined)
    assert.equal((await cmd(reviewer, 'stop')).kind, 'error')
  }
  await assert.rejects(tool(b, 'manage').execute({ action: 'retire', name: 'api' }, { agent: aw, signal }))

  const sample = (agent, n, attempt = false) => {
    const usage = { inputTokens: n, cacheReadTokens: 2*n, cacheWriteTokens: 3*n, outputTokens: 4*n, reasoningTokens: n }
    const data = attempt ? { stream: [{ type: 'chunk', chunk: { type: 'usage', usage } }] }
      : { usage, stream: [], message: { content: [{ type: 'text', text: 'private-' + agent.id }] } }
    emit(agent, 5, attempt ? 'assistant/attempt' : 'assistant/message', { turn: 1, step: 1, ...data })
  }
  for (const agent of [a, b]) emit(agent, 0, 'turn/start', { turn: 1 })
  sample(aw, 2)
  sample(b, 10)
  sample(av, 3, true)
  sample(bw, 20)
  sample(a, 1)
  sample(bv, 30, true)
  for (const [agent, ms] of [[av, 13], [b, 20], [aw, 12], [bv, 23], [a, 10], [bw, 22]]) {
    emit(agent, ms, 'turn/end', { turn: 1, reason: { kind: 'completed' } })
  }
  await Promise.resolve()
  const totals = agent => Object.fromEntries(Object.entries(snapshot(agent).usage)
    .map(([key, u]) => [key, [u.input, u.output, u.cached, u.requests, u.ms]]))
  assert.deepEqual(totals(a), { coordinator: [6,4,2,1,10], api: [12,8,4,1,12], verifier: [18,12,6,1,13] })
  assert.deepEqual(totals(b), { coordinator: [60,40,20,1,20], api: [120,80,40,1,22], verifier: [180,120,60,1,23] })
  for (const agent of [a, b]) assert.doesNotMatch(JSON.stringify(agent.log), /private-/)

  await run(aw, 'post', { delivery: true, text: 'alpha evidence' })
  await assert.rejects(run(bv, 'post', pass), /@api/)
  const beforeStop = snapshot(b)
  assert.equal((await cmd(a, 'stop')).kind, 'success')
  assert.deepEqual(cancelled.sort(), [aw.id, av.id].sort())
  const stopped = snapshot(a)
  assert.equal(stopped.phase, 'stopped')
  assert.deepEqual(snapshot(b), beforeStop)
  assert.equal(tool(a, 'assign'), undefined)
  assert.equal(tool(aw, 'post'), undefined)
  await assert.rejects(tool(bw, 'post').execute({ text: 'late' }, { agent: aw, signal }))
  sample(aw, 999)
  await Promise.resolve()
  assert.equal((await cmd(b, 'post @api continue beta')).kind, 'success')
  await run(bw, 'post', { delivery: true, text: 'beta evidence' })
  await run(bv, 'post', pass)
  settle(bw)
  settle(bv)
  await run(b, 'manage', { action: 'finish', text: 'beta accepted' })
  assert.deepEqual(sent, [[aw.id, av.id], [b.id, bw.id], [bw.id, bv.id], [bv.id, b.id]])
  assert.deepEqual(snapshot(a), stopped)
  assert.equal(snapshot(b).phase, 'done')
  assert.deepEqual(snapshot(b).usage, beforeStop.usage)
  assert.deepEqual(snapshot(b).posts.map(p => p.id), [1,2,3,4,5,6])
  assert.doesNotMatch(JSON.stringify(snapshot(b)), /alpha/)
  assert.deepEqual(cancelled.sort(), [aw.id, av.id].sort())
  assert.deepEqual(warnings, [])
})
