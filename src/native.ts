import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SubagentActivation } from '@deepseek-ai/dsh-subagent'

type SessionId = Agent['id']
type SpawnInput = { name: string, brief: string, signal: AbortSignal, reservedId?: string }
export type NativeEvent = {
  parent: string, id: string, runId: string, state: 'start' | 'end', error?: string
}

/**
 * Use the host's existing subagent tree. A child keeps its Session ID across
 * resumptions, but each activation has a different runId and disposal handle.
 */
export function createNative(ctx: Context, onEvent: (event: NativeEvent) => void) {
  const host = ctx.subagents
  const lifetime = new AbortController()
  const owners = new Map<SessionId, SessionId>()
  const initial = new Map<SessionId, SubagentActivation>()
  const runs = new Map<SessionId, string>()
  const pending = new Set<Promise<unknown>>()
  const stopping = new Map<SessionId, AbortController>()

  // The board checks parent and session membership. Observing a regular DSH
  // child must never give the plugin ownership of that child's lifecycle.
  ctx.on('subagent/start', ({ id, parentSessionId, runId, local }) => {
    if (local && !lifetime.signal.aborted) {
      runs.set(id,runId)
      return onEvent({ state: 'start', id, parent: parentSessionId, runId })
    }
  })
  ctx.on('subagent/end', ({ id, parentSessionId, runId, local, stopReason }) => {
    if (!local || lifetime.signal.aborted) return
    if (runs.has(id) && runs.get(id) !== runId) return
    runs.delete(id)
    // A later conversation opened directly by its user is not ours to
    // interrupt on plugin unload. A new board delivery reclaims ownership.
    owners.delete(id)
    initial.delete(id)
    // Never copy a private follow-up into the board.
    return onEvent({
      state: 'end', id, parent: parentSessionId, runId,
      ...(stopReason === 'completed' ? {} : { error: stopReason }),
    })
  })

  function capacity(agent: Agent): number {
    const depth = Math.max(agent.session.header.delegationDepth ?? 0, agent.options.subagentDepth ?? 0)
    const max = host.resolveMaxDepth()
    if (lifetime.signal.aborted || (max !== undefined && depth >= max)) return 0
    const { running, limit } = host.capacityOf(agent)
    return Math.max(0, limit - running)
  }

  async function track<T>(work: Promise<T>): Promise<T> {
    pending.add(work)
    try { return await work } finally { pending.delete(work) }
  }

  async function spawn(parent: Agent, input: SpawnInput): Promise<string> {
    const signal = AbortSignal.any([input.signal, lifetime.signal])
    signal.throwIfAborted()
    if (host.rootOf(parent) !== parent) throw new Error('只有主会话可以创建 Swarm 成员')
    const provider = host.getProvider('spawn')
    if (!provider?.continuable || provider.inheritsParentContext) {
      throw new Error('Swarm 需要 DSH 的独立上下文 spawn 提供方')
    }
    const start = (name: string) => host.startActivation({
      provider: 'spawn',
      // Local children remain catalogued. Only addressed posts need to
      // wake the coordinator on the first activation (rc.5).
      delivery: 'caller',
      ...(input.reservedId ? { childId: input.reservedId as SessionId } : {}),
      parent, name, signal,
      label: `Swarm · @${input.name}`,
      prompt: [{ type: 'text', text: input.brief }],
      maxDepth: host.resolveMaxDepth(),
    })
    let activation: SubagentActivation
    try {
      activation = await start(input.name)
    } catch (e) {
      // Names in DSH remain reserved after an earlier swarm has finished.
      // Retry only that pre-admission failure. Board addresses stay stable.
      if (!e || typeof e !== 'object' || !('code' in e) || e.code !== 'DUPLICATE_AGENT_NAME') throw e
      signal.throwIfAborted()
      activation = await start(`${input.name.slice(0, 23)}-${crypto.randomUUID().slice(0, 8)}`)
    }
    const id = activation.childId
    owners.set(id, parent.id)
    initial.set(id, activation)
    const release = () => {
      if (initial.get(id) !== activation) return
      initial.delete(id)
      owners.delete(id)
    }
    // Capture failures are already reported by subagent/end. Also observe
    // result rejection to avoid an unhandled rejection on a broken run.
    void activation.result.then(release, release)
    return id
  }

  async function send(sender: Agent, targetId: string, text: string, signal: AbortSignal): Promise<void> {
    const id = targetId as SessionId
    const root = host.rootOf(sender)
    const control = stopping.get(id) ?? new AbortController()
    if (root.id !== id) stopping.set(id, control)
    const combined = AbortSignal.any([signal, lifetime.signal, control.signal])
    combined.throwIfAborted()
    await host.sendMessage(sender, id, [{ type: 'text', text }], { signal: combined })
    combined.throwIfAborted()
    // A resumed child may come from a board saved before this plugin loaded.
    if (id !== root.id) owners.set(id, root.id)
  }

  async function stop(root: Agent, targetId: string): Promise<void> {
    const id = targetId as SessionId
    if (root.id === id || host.rootOf(root) !== root || (owners.has(id) && owners.get(id) !== root.id)) {
      throw new Error('只能从协调会话停止其下属成员')
    }
    const control = stopping.get(id) ?? new AbortController()
    stopping.set(id, control)
    control.abort()
    const handle = initial.get(id)
    if (handle) {
      await handle.dispose()
    } else {
      // A cold resume has no public disposal handle. DSH checks the exact
      // live ancestor before cancelling. Wait until cancellation is observed.
      host.interrupt(id, { kind: 'ancestor', agent: root })
      await ctx.agents.get(id)?.whenIdle()
    }
    owners.delete(id)
  }

  async function dispose(): Promise<void> {
    lifetime.abort()
    await Promise.allSettled(pending)
    const results = await Promise.allSettled([...owners].map(async ([id, parent]) => {
      const root = ctx.agents.get(parent)
      if (root) await stop(root, id)
      else await initial.get(id)?.dispose()
    }))
    owners.clear()
    runs.clear()
    initial.clear()
    stopping.clear()
    const failures = results.flatMap(r => r.status === 'rejected' ? [r.reason] : [])
    if (failures.length) throw new AggregateError(failures, 'Swarm 成员未能完全停止')
  }

  return {
    root: (agent: Agent) => host.rootOf(agent),
    capacity,
    spawn: (parent: Agent, input: SpawnInput) => track(spawn(parent, input)),
    send: (sender: Agent, id: string, text: string, signal: AbortSignal) => track(send(sender, id, text, signal)),
    stop, dispose,
  }
}
