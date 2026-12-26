import { useEffect, useState, type ReactNode } from 'react'
import type { Member, Snapshot, Usage } from './protocol.ts'

const empty: Usage = { input: 0, output: 0, requests: 0, ms: 0 }
const number = new Intl.NumberFormat('zh-CN')
const percentage = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 })
const format = (n?: number) => n === undefined ? '—' : number.format(n)
function rateLabel(rate?: number) {
  if (rate === undefined) return '—'
  if (rate > 0 && rate < 0.0001) return '<0.01%'
  if (rate > 0.9999 && rate < 1) return '>99.99%'
  return percentage.format(rate)
}

function metric(u: Usage | undefined, ms: number | undefined) {
  // A legacy aggregate without a cached total cannot be reconstructed here.
  const missing = u?.missing ?? 0
  const tokens = u && (!missing || u.requests > 0) ? u : undefined
  const cached = tokens?.cached ?? (tokens?.requests === 0 ? 0 : undefined)
  return {
    input: tokens?.input, output: tokens?.output,
    total: tokens && tokens.input + tokens.output,
    cached, rate: tokens?.input && cached !== undefined ? cached / tokens.input : undefined,
    requests: u?.requests, missing, omittedCache:u?.omittedCache ?? 0, ms,
  }
}
type Metric = ReturnType<typeof metric>

export function summarize(data: Snapshot, now: number) {
  const until = data.ended ?? (data.phase === 'live' || data.usage ? now : undefined)
  const total: Usage = { ...empty, cached: 0, missing: 0 }
  const rows = data.members.map(member => {
    const u = data.usage === undefined ? undefined
      : Object.hasOwn(data.usage, member.name) ? data.usage[member.name] : empty
    if (u) {
      total.input += u.input
      total.output += u.output
      total.requests += u.requests
      total.missing = (total.missing ?? 0) + (u.missing ?? 0)
      total.omittedCache = (total.omittedCache ?? 0) + (u.omittedCache ?? 0)
      if (total.cached !== undefined) {
        if (u.cached === undefined && u.requests > 0) total.cached = undefined
        else total.cached += u.cached ?? 0
      }
    }
    const running = u?.since !== undefined && data.ended === undefined
    const ms = u && u.ms + (u.since === undefined ? 0 : Math.max(0, (until ?? now) - u.since))
    return { member, running, value: metric(u, ms) }
  })
  const elapsed = until === undefined ? undefined : Math.max(0, until - data.started)
  return { team: metric(data.usage && total, elapsed), rows }
}

function Clock({ ms, team = false }: { ms?: number, team?: boolean }) {
  const label = team ? '全队用时' : '累计工作时间'
  if (ms === undefined) return <span className="fine">{label} —</span>
  const seconds = Math.floor(ms / 1000)
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  const clock = parts.map(n => String(n).padStart(2, '0')).join(':')
  return <span className="stat-clock" title={label + ' · ' + format(ms) + ' 毫秒'}>
    {team && <span className="fine">用时 </span>}
    <time dateTime={`PT${ms / 1000}S`}>{ms > 0 && ms < 1000 ? ms + ' ms' : clock}</time>
  </span>
}

function Counts({ value: v, team = false }: { value: Metric, team?: boolean }) {
  const showCache = v.input !== undefined && v.input > 0 && v.cached !== undefined
  return <>
    <dl className="stat-grid">
      <div><dt>输入</dt><dd>{format(v.input)}</dd></div>
      <div><dt>输出</dt><dd>{format(v.output)}</dd></div>
      <div><dt>合计</dt><dd>{format(v.total)}</dd></div>
    </dl>
    <div className="stat-cache">
      <span>缓存命中 <b>{format(v.cached)}</b></span>
      <span>命中率 <b>{rateLabel(v.rate)}</b></span>
    </div>
    {team && showCache && <div className="stat-track" aria-hidden="true">
      <i style={{ width: Math.min(100, 100 * (v.rate ?? 0)) + '%' }}/>
    </div>}
    {v.missing > 0 && <div className="stat-note">
      {format(v.missing)} 次请求未上报用量{v.requests ? '，仅统计已上报的请求' : ''}
    </div>}
    {v.cached === undefined && !!v.requests && <div className="stat-note">缓存数据不完整</div>}
    {v.omittedCache > 0 && <div className="stat-note">{format(v.omittedCache)} 次未单列缓存，按宿主规则计为 0 命中</div>}
  </>
}

const role = { coordinator: '协调员', worker: '成员', verifier: '复核员', monitor: '监控员' }
export function Stats({ data, avatar }: { data: Snapshot, avatar?: (m: Member) => ReactNode }) {
  const [now, setNow] = useState(Date.now)
  const ticking = data.ended === undefined && (!!data.usage || data.phase === 'live')
  useEffect(() => {
    if (!ticking) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking])
  const { team, rows } = summarize(data, now)
  return <div className="scroll fill stats" role="tabpanel" aria-label="用量">
    <section className="stat-team">
      <div className="row">
        <strong className="fill">全队用量</strong>
        {ticking && data.phase !== 'live' && <span className="fine">结算中</span>}
        <Clock ms={team.ms} team/>
      </div>
      {data.usage ? <Counts value={team} team/> : <p className="stat-note">本轮没有记录 Token 用量。</p>}
    </section>
    <p className="fine stat-help">
      {data.usage && 'Token 输入已含缓存，命中率按命中数除以输入量计算。'}
      全队用时从启动算起，成员仅累计工作时间。
    </p>
    {rows.map(({ member, value, running }) => <section key={member.name} className="stat-entry" aria-label={'@' + member.name}>
      <div className="row">
        {avatar?.(member)}
        <div className="fill">
          <strong className="cut" title={'@' + member.name}>@{member.name}</strong>
          <div className="fine">
            {role[member.role]}{member.status === 'killed' ? ' · 已移除' : running ? ' · 工作中' : ''}
            {member.role === 'monitor' && ' · 本地判断，不调用模型'}
          </div>
        </div>
        <Clock ms={value.ms}/>
      </div>
      <Counts value={value}/>
    </section>)}
  </div>
}
