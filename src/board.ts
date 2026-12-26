import { z } from 'zod'
import { pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'
import type { Member, Post, Snapshot } from './protocol.ts'
import { count, finishClocks, measure, tick, usage } from './usage.ts'

const member = z.object({
  name: z.string(), role: z.enum(['coordinator','worker','verifier','monitor']),
  status: z.enum(['working','waiting','killed']), group: z.string().optional(), brief: z.string(),
  session: z.string().optional(), model: z.string().optional(), error: z.string().optional(),
})
const post = z.object({
  id: z.number().int().positive(), at: z.number(), from: z.string(), to: z.array(z.string()),
  text: z.string(), kind: z.enum(['brief','message','delivery','done','system','review']),
  verdict: z.enum(['pass','changes']).optional(),
})
const snapshot = z.object({
  usage: z.record(z.string(), usage).optional(), ended: z.number().optional(),
  requireDelivery: z.boolean().optional(),
  id: z.string(), title: z.string(), task: z.string(), started: z.number(),
  phase: z.enum(['live','done','stopped']), members: member.array(), posts: post.array(),
})
const stateSchema = z.object({ root: z.string(), board: snapshot.nullable() })
const delta = z.object({
  sample: z.object({ session: z.string(), tick }).optional(),
  resetTimers: z.array(z.string()).optional(),
  root: z.string(), id: z.string(), begin: snapshot.optional(), title: z.string().optional(),
  members: member.array().optional(), posts: post.array().optional(),
  phase: z.enum(['done','stopped']).optional(),
})
export type Change = z.infer<typeof delta>
export type State = { root: string, board: Snapshot | null }
declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap { 'plugin:dsh-swarm/v1': Change }
}
declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap { swarm: SessionProjectionSummaryExcluded<Snapshot> | null }
}

export function fold(state: State, data: Change, time?: number): State {
  if (data.root !== state.root) return state
  if (data.begin) return data.begin.id === data.id && state.board?.phase !== 'live' ? { root: state.root, board: data.begin } : state
  const old = state.board
  if (!old || old.id !== data.id) return state
  if (data.sample) {
    const m = old.members.find(m => m.session === data.sample!.session && m.role !== 'coordinator')
    if (!m) return state
    const board = count(old, m, data.sample.tick)
    return board === old ? state : { ...state, board }
  }
  if (old.phase !== 'live') return state
  const members = old.members.slice()
  for (const next of data.members ?? []) {
    const i = members.findIndex(m => m.name === next.name)
    if (i < 0) members.push(next)
    else if (members[i].status !== 'killed') members[i] = next
  }
  const posts = data.posts ? [...old.posts, ...data.posts] : old.posts
  const next = {
    ...old, members, posts, phase: data.phase ?? old.phase, title: data.title ?? old.title,
  }
  return { root: state.root, board: finishClocks(next, data.resetTimers, time ?? posts.at(-1)?.at ?? old.started) }
}

export const projection = {
  key: 'swarm', stateVersion: 2, stateSchema,
  init: header => ({ root: header.id, board: null }),
  apply(state, event) {
    // The coordinator already owns this log. Read its native records in
    // place, including the last answer after the finish tool returns.
    const board = state.board
    if (board?.usage) {
      const t = measure(event)
      if (t) {
        const lead = board.members.find(m => m.role === 'coordinator' && m.session === state.root)
        if (!lead) return state
        const next = count(board, lead, t)
        return next === board ? state : { ...state, board: next }
      }
    }
    const record = pluginRecordOf(event)
    if (record?.type !== 'plugin:dsh-swarm/v1') return state
    const parsed = delta.safeParse(record.data)
    return parsed.success ? fold(state, parsed.data, event.time) : state
  },
  wire: { summary: false, viewSchema: snapshot.nullable(), view: state => state.board },
} satisfies ProjectionDefinition<'swarm', State>

export function clean(text: string, max = 4000) {
  const value = text.trim()
  if (!value || value.length > max) throw new Error(`请输入 1–${max} 个字符`)
  return value
}

export function begin(root: string, text: string, model?: string): Snapshot {
  const task = clean(text, 12000)
  return {
    id: crypto.randomUUID(), started: Date.now(), title: task.split('\n')[0].slice(0, 50),
    task, phase: 'live', usage: {}, requireDelivery: true, posts: [], members: [
      { name: 'coordinator', role: 'coordinator', brief: task, status: 'working', session: root, ...(model ? { model } : {}) },
      { name: 'monitor', role: 'monitor', brief: '团队停滞时查看交付、返工和复核进展，点名下一位需要行动的成员', status: 'waiting' },
    ],
  }
}

export function address(raw: string) {
  const value = raw.trim().replace(/^@/, '').toLowerCase()
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(value)) throw new Error(`无效名称 ${raw}，请以小写字母开头，限 32 个字母、数字、连字符`)
  return value
}

export type Assignment = { name: string, brief: string, group?: string, role?: 'worker' | 'verifier' }
const defaultVerifier: Assignment = {
  name: 'verifier', role: 'verifier',
  brief: '独立核对所有工作结果与原始目标，检查证据和遗漏。不要代为改动。发现问题点名原作者返工，全部通过后向协调员发送 pass 和核验依据。',
}

export function plan(board: Snapshot, input: Assignment[], limit: number, free: number): Member[] {
  if (!input.length) throw new Error('至少需要一项分工')
  const jobs = input.map(a => ({ ...a, name: address(a.name) }))
  const active = board.members.filter(m => m.status !== 'killed')
  if (!active.some(m => m.role === 'verifier') && !jobs.some(j => j.role === 'verifier' || j.name === 'verifier')) {
    let name = defaultVerifier.name
    for (let n = 2; board.members.some(m => m.name === name || m.group === name); n++) name = 'verifier-' + n
    jobs.push({ ...defaultVerifier, name })
  }
  if (!active.some(m => m.role === 'worker') && !jobs.some(j => j.name !== 'verifier' && j.role !== 'verifier')) {
    throw new Error('至少需要一名执行成员')
  }
  if (jobs.length > free || active.length - 2 + jobs.length > limit || board.members.length + jobs.length > 34) {
    throw new Error(`请缩小团队，空余 ${free}，并发上限 ${limit}，须计入核验者。每轮累计最多 32 位子成员。`)
  }
  const names = new Set(['user', 'all', 'lead', 'system', ...board.members.map(m => m.name)])
  const groups = new Set(board.members.map(m => m.group))
  for (const { name } of jobs) {
    if (names.has(name) || groups.has(name)) throw new Error(`@${name} 为重名或保留名称，请换名`)
    names.add(name)
  }
  return jobs.map(job => {
    const group = job.group ? address(job.group) : undefined
    if (group && names.has(group)) throw new Error(`组名 @${group} 与成员名或保留名称冲突`)
    return {
      name: job.name, brief: clean(job.brief, 3000), ...(group ? { group } : {}),
      status: 'working', role: job.name === 'verifier' ? 'verifier' : job.role ?? 'worker',
    }
  })
}

export function recipients(board: Snapshot, from: string, list: string[]) {
  const to = [...new Set(list.map(address))]
  const targets = new Set<Member>()
  for (const name of to) {
    const found = board.members.filter(m => m.role !== 'monitor' && m.status !== 'killed'
      && m.name !== from && (name === 'all' || m.name === name || m.group === name))
    if (!found.length) throw new Error(`无法投递 @${name}，请检查名称、成员状态和发件人`)
    for (const target of found) targets.add(target)
  }
  return { to, targets: [...targets] }
}

// Older logs have no delivery marker. Preserve their original evidence rules.
export function pendingAuthors(board: Snapshot) {
  return board.members.filter(m => {
    if (m.role !== 'worker' || m.status === 'killed') return false
    const submitted = board.posts.findLast(p => p.from === m.name && (!board.requireDelivery || p.kind === 'delivery'))
    if (!submitted) return true
    return board.requireDelivery && board.posts.some(p => p.verdict === 'changes' && p.id > submitted.id &&
      (p.to.includes(m.name) || p.to.includes('all') || (m.group && p.to.includes(m.group))))
  }).map(m => m.name)
}

export function canReview(board: Snapshot) {
  const active = board.members.filter(m => m.status !== 'killed')
  if (!active.some(m => m.role === 'worker')) throw new Error('需要有执行成员参与才能结案')
  const pending = pendingAuthors(board)
  if (pending.length) throw new Error('尚待交付：@'+pending.join(' @')+'。请由原作者 swarm_post(delivery=true, text=结果和证据)')
  for (const m of active) {
    if (m.role === 'coordinator' || m.role === 'monitor') continue
    if (m.error) throw new Error(`@${m.name} 存在错误，请先恢复或移除`)
    if (!m.session) throw new Error(`@${m.name} 尚未就绪`)
  }
}

export function pendingVerifiers(board: Snapshot) {
  const active = board.members.filter(m => m.status !== 'killed')
  const lastWork = board.posts.findLast(p => active.some(m => m.role === 'worker' && m.name === p.from)
    || p.from === 'user' || p.kind === 'brief' || (p.kind === 'system' && p.from === 'coordinator'))
  return active.filter(verifier => {
    if (verifier.role !== 'verifier') return false
    const review = board.posts.findLast(p => p.from === verifier.name && p.verdict)
    return review?.verdict !== 'pass' || !review.to.includes('coordinator') || review.id <= (lastWork?.id ?? 0)
  }).map(m => m.name)
}

export function canFinish(board: Snapshot) {
  canReview(board)
  const [name] = pendingVerifiers(board)
  if (name) throw new Error(`请 @${name} 核对最新结果并用 verdict=pass 向 coordinator 报告`)
  if (!board.members.some(m => m.role === 'verifier' && m.status !== 'killed')) throw new Error('需要补充独立核验者')
}

export function readPage(board: Snapshot, after = 0) {
  if (!Number.isSafeInteger(after) || after < 0 || after > board.posts.length) throw new Error('after 超出看板范围')
  let size = 0
  const posts = []
  for (const p of board.posts.slice(after, after + 20)) {
    if (posts.length && size + p.text.length > 12000) break
    posts.push(p)
    size += p.text.length
  }
  const cursor = posts.at(-1)?.id ?? after
  return {
    title: board.title, phase: board.phase, pendingAuthors: pendingAuthors(board),
    members: board.members.map(({ name, role, status, group, error }) => ({ name, role, status, group, error })),
    posts, cursor, more: cursor < board.posts.length,
  }
}
