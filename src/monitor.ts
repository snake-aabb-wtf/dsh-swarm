import { canFinish, pendingAuthors, pendingVerifiers } from './board.ts'
import type { Snapshot } from './protocol.ts'

type Action = { target: string, text: string }
const limit = 4
const holds = [
  /(?:等[待候]?|待|需要?|请|缺少|尚未获得|依赖)(?:先|由|有|拿到|获取|工具|外部|你|您)?(?:用户|人工|管理员|审批|授权|批准|许可|权限)/,
  /(?:审批|授权|批准|许可)(?:中|待定|请求)|暂停|中断|取消任务|禁止重试|被拒绝|(?:配额|额度)(?:已)?(?:耗尽|用尽|不足)/,
  /\b(?:awaiting|(?:waiting|blocked) (?:for|on)|needs?|requires?|pending)\s+(?:(?:the|a|an|tool|your)\s+)?(?:user|human|approval|permission|authorization|confirmation)\b/i,
  /\b(?:(?:approval|permission|authorization)\s+(?:required|pending|needed|denied)|paused?|aborted|interrupted|quota (?:exceeded|exhausted))\b/i,
]
const blocker = /(?<!无|解除|没有)(?:阻塞|受阻|卡住|无法继续|缺少依赖|需要协调|无法访问|等待协调员)(?!已解除)|(?<!no |not )\b(?:blocked|blocker|stuck|cannot proceed|need help)\b/i

// Treat public descriptions as signals to wait or escalate only. Never infer
// consent, execute instructions, or forward free-form text from another post.
function obstacles(board: Snapshot) {
  const settled = new Set(board.members.filter(m => m.status === 'killed').map(m => m.name))
  let blocked: number | undefined
  for (let i = board.posts.length - 1; i >= 0; i--) {
    const p = board.posts[i]
    if (p.from === 'monitor' || settled.has(p.from)) continue
    if (p.from === 'system' || p.kind === 'done') return 'hold'
    if (p.kind === 'brief' || p.kind === 'system') continue
    if (holds.some(pattern => pattern.test(p.text))) return 'hold'
    if (blocker.test(p.text)) blocked = p.id
    if (p.from === 'user' || p.kind === 'delivery' || p.verdict === 'pass') settled.add(p.from)
  }
  return blocked
}

function nextStep(board: Snapshot): Action | undefined {
  const active = board.members.filter(m => m.status !== 'killed')
  const lead = (text: string) => ({ target: 'coordinator', text })
  const workers = active.filter(m => m.role === 'worker')
  if (!workers.length || !active.some(m => m.role === 'verifier')) {
    return lead('当前缺少执行成员或独立核验者。请核对分工并向用户说明缺口，不要自动重启已移除的成员。')
  }
  const pending = pendingAuthors(board)
  if (pending.length) {
    const rework = workers.find(m => pending.includes(m.name) && board.posts.some(p =>
      p.verdict === 'changes' && (p.to.includes(m.name) || p.to.includes('all') || (m.group && p.to.includes(m.group)))))
    if (rework) return {
      target: rework.name,
      text: '核验者已提出返工要求。请核对公开意见，在原授权范围内修正后用 swarm_post(delivery=true) 重新交付。若有阻塞请说明。',
    }
    if (pending.length > 1 && pending.length === workers.length) {
      return lead('全员待命，尚未收到任何交付。请核对分工及启动情况，向用户说明阻塞，勿重复派工。')
    }
    return {
      target: pending[0],
      text: '尚缺你的交付。若已完成，请用 swarm_post(delivery=true) 提交结果和证据。若有阻塞，请告知协调员，勿自行扩大权限。',
    }
  }
  const [reviewer] = pendingVerifiers(board)
  if (reviewer) return {
    target: reviewer,
    text: '请独立复核最新交付。发现问题用 verdict="changes" 告知原作者，确认通过再用 verdict="pass" 回复协调员。若有阻塞请说明。',
  }
  try { canFinish(board) } catch { return }
  return lead('最新交付已获得全部核验者的通过结论。请核对目标和证据，确认达成后用 swarm_manage(action="finish") 结案。')
}

// The host owns time and delivery. Replay public records to bound wakeups
// across reloads, including the interval between appending a nudge and sending it.
export function monitorAction(board: Snapshot): Action | undefined {
  if (board.phase !== 'live' || board.members.length <= 2 || board.members.some(m =>
    m.error || m.status === 'working' || (m.status === 'waiting' && m.role !== 'monitor' && !m.session))) return
  if (!board.members.some(m => m.role === 'coordinator' && m.status === 'waiting') ||
      !board.members.some(m => m.role === 'monitor' && m.status === 'waiting')) return
  const notices = board.posts.filter(p => p.from === 'monitor')
  if (notices.length >= limit) return
  const obstacle = obstacles(board)
  if (obstacle === 'hold') return
  if (obstacle) {
    // A worker can report a blocker in response to a nudge. Escalate it
    // once, even if the blocked worker has no delivery to post yet.
    if (notices.some(p => p.id > obstacle && p.to.includes('coordinator'))) return
    return {
      target: 'coordinator',
      text: '公开帖 #' + obstacle + ' 报告了阻塞。请核对并向用户说明需要什么帮助。若涉及权限，请等待用户决定，勿代为授权或重试。',
    }
  }
  const last = notices.at(-1)
  if (last && !board.posts.some(p => p.id > last.id &&
    (p.from === 'user' || p.kind === 'brief' || p.kind === 'delivery' || p.verdict))) return
  const step = nextStep(board)
  if (!step) return
  // A second review request without a new delivery leaves the same author
  // at the same step. Another member's progress must not prompt that author again.
  const previous = notices.findLast(p => p.to.includes(step.target) && p.text === step.text)
  if (previous && !board.posts.some(p => p.id > previous.id && (p.from === 'user' ||
    (p.kind === 'delivery' && (step.target === p.from || step.target === 'coordinator' || p.to.includes(step.target)))))) return
  return step
}
