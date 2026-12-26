import { z } from 'zod'
import { lastAssistantStreamChunk } from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import type { Member, Snapshot, Usage } from './protocol.ts'

const n = z.number().int().nonnegative()
const amounts = { input:n, output:n, cached:n.optional() }
export const usage = z.object({
  ...amounts, requests:n, missing:n.optional(), omittedCache:n.optional(),
  lastBill:z.object({ key:z.string(), ...amounts }).optional(),
  ms:n, since:n.optional(), lastSeq:n.optional(), lastAt:n.optional(),
})
const stamp = { at:n, seq:n }
export const tick = z.discriminatedUnion('kind', [
  z.object({ ...stamp, kind:z.literal('start') }),
  z.object({ ...stamp, kind:z.literal('end') }),
  z.object({ ...stamp, kind:z.literal('missing') }),
  z.object({ ...stamp, kind:z.literal('tokens'), key:z.string().optional(), ...amounts }),
  z.object({ ...stamp, kind:z.literal('retry'), key:z.string() }),
])
export type Tick = z.infer<typeof tick>

// Emit numbers only. Never copy a child message, model stream or tool
// arguments into the parent log. One settlement per attempt, even on retry.
export function measure(event: SessionEvent): Tick | undefined {
  const seq = event.seq, at = event.time
  if (event.type === 'turn/start') return { kind:'start', seq, at }
  if (event.type === 'turn/end') return { kind:'end', seq, at }
  // Retry events come from a separate optional rc.5 extension.
  if (String(event.type) === 'llm/retry-started') {
    const d = event.data as { turn?:number, step?:number }
    if (Number.isInteger(d.turn) && Number.isInteger(d.step)) return { kind:'retry', seq, at, key:d.turn+'/'+d.step }
    return
  }
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return
  const u = (event.type === 'assistant/message' ? event.data.usage : undefined)
    ?? lastAssistantStreamChunk(event.data.stream, 'usage')?.usage
  if (!u || ![u.inputTokens, u.outputTokens, u.cacheReadTokens ?? 0, u.cacheWriteTokens ?? 0]
    .every(v => Number.isSafeInteger(v) && v >= 0)) return { kind:'missing', seq, at }
  // rc.5 reports three disjoint input counts. Reasoning is already in output.
  return {
    kind:'tokens', seq, at,
    ...(Number.isInteger(event.data.turn) && Number.isInteger(event.data.step)
      ? { key:event.data.turn+'/'+event.data.step } : {}),
    input:u.inputTokens + (u.cacheReadTokens ?? 0) + (u.cacheWriteTokens ?? 0),
    output:u.outputTokens,
    ...(u.cacheReadTokens === undefined ? {} : {cached:u.cacheReadTokens}),
  }
}

function stop(u: Usage, at: number) {
  if (u.since === undefined) return
  u.ms += Math.max(0, at - u.since)
  delete u.since
}

export function count(board: Snapshot, member: Member, event: Tick): Snapshot {
  const name = member.name
  if (!board.usage || event.at < board.started) return board
  const prev = Object.hasOwn(board.usage, name) ? board.usage[name] : undefined
  if (prev?.lastSeq !== undefined && prev.lastSeq >= event.seq) return board
  // Accept only the tail of a turn that was open when the board closed.
  // Later private messages and ordinary chat never belong to this run.
  if ((board.phase !== 'live' || member.status === 'killed') &&
      (prev?.since === undefined || event.kind === 'start')) return board
  const u: Usage = { input:0, output:0, requests:0, ms:0, ...prev, lastSeq:event.seq, lastAt:event.at }
  switch (event.kind) {
    case 'start':
      delete u.lastBill
      u.since = event.at
      break
    case 'end':
      delete u.lastBill
      stop(u, event.at)
      break
    case 'retry':
      if (u.lastBill?.key === event.key) delete u.lastBill
      break
    case 'missing':
      u.missing = (u.missing ?? 0) + 1
      break
    case 'tokens': {
      // Same accounting as rc.5 token-meter: a newer report for this
      // attempt replaces the old one. An explicit retry starts a new bill.
      const old = event.key && event.key === u.lastBill?.key ? u.lastBill : undefined
      u.input += event.input - (old?.input ?? 0)
      u.output += event.output - (old?.output ?? 0)
      u.cached = (u.cached ?? 0) + (event.cached ?? 0) - (old?.cached ?? 0)
      const omitted = (u.omittedCache ?? 0) + Number(event.cached === undefined)
        - Number(!!old && old.cached === undefined)
      if (omitted) u.omittedCache = omitted
      else delete u.omittedCache
      if (!old) u.requests++
      if (event.key) u.lastBill = { key:event.key, input:event.input, output:event.output,
        ...(event.cached === undefined ? {} : { cached:event.cached }) }
      else delete u.lastBill
      break
    }
  }
  const next = { ...board, usage:{ ...board.usage, [name]:u } }
  if (board.phase === 'done' && name === 'coordinator' && event.kind === 'end') {
    next.ended = Math.max(board.started, event.at)
  }
  return next
}

export function finishClocks(board: Snapshot, reset: string[] | undefined, at: number): Snapshot {
  if (!board.usage || (board.phase === 'live' && !reset?.length)) return board
  const totals = { ...board.usage }
  for (const [name, u] of Object.entries(totals)) {
    if (u.since === undefined) continue
    // On restart don't charge the offline interval to a worker.
    const resumed = reset?.includes(name)
    if (!resumed && (board.phase === 'live' || (name === 'coordinator' && board.phase === 'done'))) continue
    const next = { ...u }
    stop(next, resumed ? u.lastAt ?? u.since : at)
    totals[name] = next
  }
  const result = { ...board, usage:totals }
  if (board.phase !== 'live' && totals.coordinator?.since === undefined) {
    result.ended = Math.max(board.started, at)
  }
  return result
}
