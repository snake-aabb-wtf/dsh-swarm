import * as React from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { boardStyle } from './board-style.ts'
import { Stats } from './stats.tsx'
import type { Member, Post, Snapshot } from './protocol.ts'

interface Props {
  data: Snapshot
  act: (action: string, payload?: Record<string, unknown>) => Promise<void>
  open: (session: string) => void
}

const icons = {
  search: 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 5 5',
  filter: 'M3 6h18M6.5 12h11M10 18h4',
  close: 'M6 6l12 12M6 18 18 6',
  first: 'M5 5v14M19 5l-9 7 9 7Z',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  play: 'M7 5v14l11-7Z',
  pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  send: 'M12 20V4m-7 7 7-7 7 7',
  stop: 'M6 6h12v12H6Z',
  back: 'M7 4v11l-4-4M7 15l4-4M15 10h5m-5 5h5M4 20h16',
  retired: 'M5 9l7 7 7-7',
}
function Icon({ name, size = 16 }: { name: keyof typeof icons, size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeWidth={2}
    fill={['play', 'pause', 'first'].includes(name) ? 'currentColor' : 'none'} strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]}/>
  </svg>
}
function Toggle({ label, on, change }: { label: string, on: boolean, change: (v: boolean) => void }) {
  return <button type="button" className="toggle" role="switch" aria-checked={on} onClick={() => change(!on)}>
    <i aria-hidden/>{label}
  </button>
}

const palette = ['#b34be3', '#36a45d', '#db647f', '#209cb7', '#9275ef', '#a58e26']
function Bee({ member, active }: { member?: Member, active?: boolean }) {
  const role = member?.role
  const hash = [...member?.name ?? ''].reduce((v, c) => (v * 31 + c.charCodeAt(0)) >>> 0, 0)
  const tone = !role ? '#999da8' : role === 'coordinator' ? '#f4aa36' : role === 'verifier' ? '#547afb'
    : role === 'monitor' ? '#2aaa99' : palette[hash % palette.length]
  return <span className={role === 'coordinator' ? 'bee lead' : 'bee'} style={{ '--bee': tone } as React.CSSProperties} aria-hidden>
    {role === 'coordinator' && <svg className="hex" width="28" height="28" viewBox="0 0 28 28">
      <path d="M14 0 27 7v14l-13 7L1 21V7Z" stroke="currentColor" fill="none"/>
    </svg>}
    <svg width={20} height={18} viewBox="0 0 20 18" shapeRendering="crispEdges">
      <path d="M4 6V3h1v3m2 0V2h1v4M2 7h1V6h4V5h8v1h2v2h2v2h-2v3h-2v1h-5v1H9v-2H7v2H6v-2H3v-1H2Z" fill="#25244a"/>
      <path d="M2 8h1V7h2V6h4v7H4v-1H2Zm9-2h2v7h-2Zm4 1h1v1h1v3h-1v1h-1Z" fill={tone}/>
      <path d="M3 8h2V7h2v2H5v2H3Zm8-2V4h2V3h4v1h1v2Zm-3 0V3h2v1h1v2Z" fill="#fffae8"/>
      <path d="M5 9h2v2H5Z" fill="#25244a"/>
      <path d="M3 12h6v1H3Zm8 0h2v1h-2Zm4-1h1v1h-1Z" fill="#0003"/>
    </svg>
    {active && <i className="dot on"/>}
  </span>
}

const tag = (name: string) => '@' + name
const route = (p: Post) => p.to.map(tag).join(' ')
const includes = (s: string, q: string) => s.toLowerCase().includes(q.trim().toLowerCase())
const direct = (p: Post, m: Member) => p.to.includes(m.name) || (!!m.group && p.to.includes(m.group) && p.from !== m.name)
const receives = (p: Post, m: Member) => direct(p, m)
  || (p.to.includes('all') && p.from !== m.name && m.role !== 'monitor' && m.name !== 'user')
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' })

function Search({ value, onChange, label }: { value: string, onChange: (s: string) => void, label: string }) {
  return <div className="search row fill">
    <Icon name="search" size={15}/>
    <input className="fill" value={value} onChange={e => onChange(e.target.value)} placeholder={label} aria-label={label}
      onKeyDown={e => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange('') } }}/>
    {value && <button aria-label="清空搜索" onClick={() => onChange('')}><Icon name="close" size={14}/></button>}
  </div>
}

const roleText = { coordinator: '协调员', worker: '成员', verifier: '复核员', monitor: '监控员' }
const stateText = { working: '工作中', waiting: '待命', killed: '已移除' }

function Members({ data, open, remove }: Pick<Props, 'data' | 'open'> & { remove: (m: Member) => void }) {
  const [query, setQuery] = useState('')
  const [retired, setRetired] = useState(false)
  const rows = data.members.filter(m => includes(`@${m.name} ${roleText[m.role]} ${m.group ?? ''} ${m.brief}`, query))
  const render = (m: Member) => {
    const last = data.posts.findLast(p => p.from === m.name)
    const model = m.model
    const task = m.status === 'working' ? m.brief : last?.text || m.brief
    return <div className="row" key={m.name}>
      <div className="fill">
        <button className="member" disabled={!m.session} onClick={() => m.session && open(m.session)}
          title={m.session ? '打开 ' + tag(m.name) + ' 的会话\n' + task : task}>
          <Bee member={m} active={m.status === 'working'}/>
          <span className="fill">
            <span className="row">
              <b className="cut">{tag(m.name)}</b>
              <span className="model cut" title={model}>{model}</span>
              {last && <span className="stamp">#{last.id}</span>}
            </span>
            <span className="fine cut">{roleText[m.role]} · {stateText[m.status]}{m.group && ' · ' + tag(m.group)}</span>
            <span className="task cut">{task}</span>
            {m.error && <span className="error">{m.error}</span>}
          </span>
        </button>
      </div>
      {data.phase === 'live' && m.role !== 'coordinator' && m.role !== 'monitor' && m.status !== 'killed' &&
        <button className="square" title={'移除 ' + tag(m.name)} aria-label={'移除 ' + tag(m.name)}
          onClick={() => remove(m)}><Icon name="close" size={14}/></button>}
    </div>
  }
  return <>
    <div className="tools row"><Search label="搜索成员" value={query} onChange={setQuery}/></div>
    <div className="scroll fill members">
      {!rows.length && <div className="empty">没有匹配的成员</div>}
      {rows.filter(m => m.role === 'coordinator').map(render)}
      {(['working','waiting','killed'] as const).map((status, i) => {
        const group = rows.filter(m => m.role !== 'coordinator' && m.status === status)
        if (!group.length) return null
        return <section key={status}>
          {status === 'killed'
            ? <button className="section" aria-expanded={retired} onClick={() => setRetired(!retired)}>
                <Icon name={retired ? 'retired' : 'next'} size={13}/>已移除 {group.length}
              </button>
            : <div className="section">{['工作中', '待命'][i]} {group.length}</div>}
          {(status !== 'killed' || retired || !!query) && group.map(render)}
        </section>
      })}
    </div>
  </>
}

type Point = { x: number, y: number }
type Vertex = Point & { member: Member, label: string, w: number }
type Link = { from: Vertex, to: Vertex, count: number, all: boolean, last: number }

function layout(nodes: Member[], width: number) {
  const n = nodes.length
  const tall = n > 6
  const height = tall ? 140 + 82 * Math.ceil((n - 2) / 2) : n <= 2 ? 210 : 300
  const rx = width / 2 - 70
  const ry = height / 2 - 42
  const vertices = nodes.map((member, i) => {
    // Keep the coordinator at twelve o'clock throughout playback.
    const a = i * 2 * Math.PI / n
    let x = n > 1 ? rx * Math.sin(a) : 0
    let y = n > 1 ? -ry * Math.cos(a) : 0
    if (n === 5 && (i === 2 || i === 3)) x = Math.sign(x) * Math.max(67, Math.abs(x))
    if (tall && i > 0) {
      const side = Math.ceil((n - 2) / 2)
      if (i === side + 1) { x = 0; y = ry }
      else {
        const right = i <= side
        const position = right ? i : n - i
        y = ry * (2 * position / ((right ? side : n - side - 2) + 1) - 1)
        x = rx * (right ? 1 : -1) * (1 - 0.2 * (y / ry) ** 2)
      }
    }
    let label = member.name
    const units = (s: string) => [...s].reduce((acc, c) => acc + (c.charCodeAt(0) > 127 ? 12 : 7), 0)
    if (units(label) > 84) {
      while (units(label) > 75) label = label.slice(0, -1)
      label += '…'
    }
    return { member, label, x: x + width / 2, y: y + height / 2, w: Math.max(68, units(label) + 33) }
  })
  return { height, vertices }
}

function edges(vertices: Vertex[], posts: Post[], expand: boolean) {
  const links = new Map<string, Link>()
  const broadcasts = new Set<string>()
  for (const p of posts) {
    const from = vertices.find(v => v.member.name === p.from)
    if (!from) continue
    if (!p.to.length) broadcasts.add(p.from)
    for (const to of vertices) {
      if (from === to) continue
      const all = !direct(p, to.member)
      if (all && !(expand && receives(p, to.member))) continue
      const key = JSON.stringify([p.from, to.member.name, all])
      links.set(key, { from, to, count: (links.get(key)?.count ?? 0) + 1, all, last: p.id })
    }
  }
  return { links: [...links.values()], broadcasts }
}

// Clip the quadratic curve against each pill. Even near-vertical and reverse
// edges end just outside the node outline and retain a visible arrowhead.
function curve({ from, to, all }: Link) {
  const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const bend = (all ? 36 : 20) / Math.hypot(to.x - from.x, to.y - from.y)
  const center = mid(from, to)
  const control = { x: center.x + (to.y - from.y) * bend, y: center.y - (to.x - from.x) * bend }
  const point = (t: number) => ({
    x: (1-t)**2 * from.x + 2*t*(1-t) * control.x + t*t * to.x,
    y: (1-t)**2 * from.y + 2*t*(1-t) * control.y + t*t * to.y,
  })
  function hit(v: Vertex, inside: number, outside: number) {
    for (let i = 0; i < 12; i++) {
      const t = (inside + outside) / 2
      const p = point(t)
      if (Math.hypot(Math.max(0, Math.abs(p.x-v.x) - v.w/2 + 14), p.y-v.y) > 18) outside = t
      else inside = t
    }
    return outside
  }
  const s = hit(from,0,1), t = hit(to,1,0)
  const a = point(s), b = point(t), m = point((s+t)/2), c = mid(a,b)
  return { d: `M${a.x},${a.y} Q${2*m.x-c.x},${2*m.y-c.y} ${b.x},${b.y}`, m }
}

function Diagram({ members, posts, current, expand, hide, open }: Pick<Props, 'open'> & {
  members: Member[], posts: Post[], current?: Post, expand: boolean, hide: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(450)
  const marker = 'swarm' + React.useId().replace(/\W/g, '')
  useLayoutEffect(() => {
    const el = root.current!
    const measure = () => setWidth(Math.max(322, el.clientWidth))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const visible = members.filter(m => (!hide && m.role !== 'monitor') || m.role === 'coordinator' ||
    posts.some(p => p.from === m.name || direct(p,m) || (expand && receives(p,m))))
  if (posts.some(p => p.from === 'user') && !visible.some(m => m.name === 'user')) {
    visible.push({ name: 'user', brief: '', role: 'worker', status: 'waiting' })
  }
  const { height, vertices } = layout(visible, width)
  const { links, broadcasts } = edges(vertices, posts, expand)
  return <div ref={root} className="diagram">
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" aria-label="成员沟通关系">
      <defs>{['link','active'].map(k =>
        <marker id={marker + k} key={k} viewBox="0 0 8 8" markerWidth="7" markerHeight="7"
          refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse">
          <path className={k} d="M0 0 8 4 0 8 2 4Z" fill="currentColor"/>
        </marker>)}</defs>
      {links.map((l,i) => {
        const kind = l.last === current?.id ? 'active' : 'link'
        const { d, m } = curve(l)
        return <g key={i} className={kind}>
          <title>{tag(l.from.member.name) + ' → ' + tag(l.to.member.name) + ' · ' + l.count + ' 次' + (l.all ? '全体通知' : '提及')}</title>
          <path d={d} stroke="currentColor" fill="none" strokeLinecap="round" strokeDasharray={l.all ? '4 5' : undefined}
            strokeWidth={Math.min(6, 1 + l.count)} markerEnd={`url(#${marker}${kind})`}/>
          {l.count > 1 && <text x={m.x} y={m.y+4} textAnchor="middle" fontSize="11" fontWeight="600"
            fill={kind === 'link' ? 'var(--mute)' : 'currentColor'} stroke="var(--paper)" strokeWidth={5}
            paintOrder="stroke">{l.count}</text>}
        </g>
      })}
      {vertices.map(({ member: m, w, x, y, label }) => {
        const active = current && (m.name === current.from || receives(current, m))
        const color = active ? 'var(--accent)' : 'color-mix(in srgb,var(--ink) 27%,var(--paper))'
        const session = m.session
        return <g key={m.name} className="node" transform={`translate(${x - w/2} ${y - 14})`}
          {...(session ? { tabIndex:0, role:'button', onClick:() => open(session),
            onKeyDown:(e: React.KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(session) }
            } } : {})}>
          <title>{tag(m.name) + ' · ' + (m.name === 'user' ? '用户' : stateText[m.status]) + (session ? ' · 打开会话' : '')}</title>
          {broadcasts.has(m.name) && <rect x={-4} y={-4} width={w+8} height={36} rx={18} stroke="var(--mute)" strokeDasharray="2 3" fill="none"/>}
          <rect width={w} height={28} rx={14} fill="var(--paper)" stroke={color}/>
          <circle cx={14} cy={14} r={3.25} fill={m.status === 'working' ? 'var(--live)' : 'none'}
            stroke={m.status === 'working' ? 'var(--live)' : 'var(--mute)'} strokeWidth="1.35"/>
          <text x={w/2 + 5} y={18} fontSize="12" fontWeight="500" textAnchor="middle"
            textDecoration={m.status === 'killed' ? 'line-through' : undefined} fill={active ? color : 'var(--ink)'}>{label}</text>
        </g>
      })}
    </svg>
  </div>
}

function highlight(chunk: string, q: string) {
  if (!q) return chunk
  const i = chunk.toLowerCase().indexOf(q.toLowerCase())
  return i < 0 ? chunk : <>{chunk.slice(0, i)}<mark>{chunk.slice(i, i + q.length)}</mark>{chunk.slice(i + q.length)}</>
}

function PostRow({ post: p, members, query = '', full = false }: {
  post: Post, members: Member[], query?: string, full?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [long, setLong] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = body.current
    if (!node || full) return
    const measure = () => setLong(node.scrollHeight > 41)
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(node)
    return () => resize.disconnect()
  }, [p.text, full])
  // Parse only inline tokens. Never put model-authored HTML or links into the DOM.
  const bodyText = p.text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|#\d+)/g).map((t, i) => {
    if (t.startsWith('`') && t.endsWith('`') && t.length > 1) return <code key={i}>{highlight(t.slice(1,-1), query)}</code>
    if (t.startsWith('**') && t.endsWith('**') && t.length > 3) return <b key={i}>{highlight(t.slice(2,-2), query)}</b>
    if (/^#\d+$/.test(t)) return <code key={i}>{t}</code>
    return <React.Fragment key={i}>{highlight(t, query)}</React.Fragment>
  })
  const foldable = long && !full && !query
  const recipient = route(p)
  return <article className="row post">
    <Bee member={members.find(m => m.name === p.from)}/>
    <div className="fill">
      <div className="row posthead">
        <b className="cut" title={tag(p.from)}>{highlight(tag(p.from), query)}</b>
        {recipient && <span className="route cut" title={recipient}>→ {highlight(recipient, query)}</span>}
        <span className="stamp" title={new Date(p.at).toLocaleString()}>#{p.id}<time> · {clock.format(p.at)}</time></span>
      </div>
      <div ref={body} className={'body' + (foldable && !expanded ? ' folded' : '')} {...(foldable ? {
        role: 'button', tabIndex: 0, title: expanded ? '收起' : '展开全文', 'aria-expanded': expanded,
        onClick: () => { if (!window.getSelection()?.toString()) setExpanded(!expanded) },
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded(!expanded) }
        },
      } : {})}>
        {p.kind === 'delivery' && <b className="verdict">已交付 </b>}
        {p.verdict && <b className={'verdict ' + p.verdict}>{p.verdict === 'pass' ? '核验通过' : '需返工'} </b>}
        {bodyText}
      </div>
    </div>
  </article>
}

function readId(key: string) {
  try { return typeof window === 'undefined' ? 0 : Number(window.localStorage.getItem(key)) || 0 } catch { return 0 }
}

function Feed({ data, visible }: Pick<Props, 'data'> & { visible: boolean }) {
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [follow, setFollow] = useState(true)
  const list = useRef<HTMLDivElement>(null)
  const readKey = 'dsh-swarm.read.' + data.id
  const latest = data.posts.at(-1)?.id ?? 0
  const [lastRead, setRead] = useState(() => readId(readKey) || latest)
  const [divider, setDivider] = useState<number | null>(() => lastRead < latest ? lastRead : null)
  const paused = !visible || !!(query || from || to) || !follow
  const target = data.members.find(m => m.name === to)
  const posts = data.posts.filter(p =>
    (!from || p.from === from) && (!to || (target ? receives(p, target) : p.to.includes(to))) &&
    includes(`#${p.id} @${p.from} ${route(p)} ${p.text}`, query))
  useLayoutEffect(() => {
    if (paused) { setDivider(lastRead); return }
    if (!list.current) return
    list.current.scrollTop = list.current.scrollHeight
    try { window.localStorage.setItem(readKey, String(latest)) } catch { /* Storage is optional. */ }
    setRead(latest)
  }, [latest, paused, readKey, lastRead])
  useEffect(() => {
    if (paused || divider === null) return
    const timer = setTimeout(() => setDivider(null), 5000)
    return () => clearTimeout(timer)
  }, [paused, divider])
  const pause = () => { setDivider(lastRead); setFollow(false) }
  const unread = data.posts.filter(p => p.id > lastRead).length
  const authorNames = [...new Set([...data.members.map(m => m.name), ...data.posts.map(p => p.from)])]
  const targetNames = [...new Set([...data.members.map(m => m.name), ...data.posts.flatMap(p => p.to)])]
  const firstNew = divider === null ? undefined : posts.find(p => p.id > divider)
  return <div className="column fill" style={{ display: visible ? 'flex' : 'none' }}>
    <div className="tools">
      <div className="row">
        <Search label="搜索帖子" value={query} onChange={setQuery}/>
        <button className="square" aria-label="筛选与跟随" title="筛选与跟随" aria-pressed={filters || !!from || !!to}
          aria-expanded={filters} onClick={() => setFilters(!filters)}><Icon name="filter"/></button>
      </div>
      {filters && <div className="row filters">
        <select className="fill" value={from} onChange={e => setFrom(e.target.value)} aria-label="来自">
          <option value="">全部发送人</option>
          {authorNames.map(n => <option value={n} key={n}>{tag(n)}</option>)}
        </select>
        <select className="fill" value={to} onChange={e => setTo(e.target.value)} aria-label="发给">
          <option value="">全部收件人</option>
          {targetNames.map(n => <option value={n} key={n}>{tag(n)}</option>)}
        </select>
        <Toggle label="跟随" on={follow} change={v => v ? setFollow(true) : pause()}/>
      </div>}
      {!filters && (from || to) && <button className="fine clear" onClick={() => { setFrom(''); setTo('') }}>
        {from ? tag(from) : '所有人'} → {to ? tag(to) : '所有人'} <Icon name="close" size={12}/>
      </button>}
    </div>
    <div className="scroll feed fill" ref={list} onScroll={e => {
      const el = e.currentTarget
      if (!paused && el.scrollHeight - el.scrollTop - el.clientHeight > 35) pause()
    }}>
      {!posts.length && <div className="empty">{data.posts.length ? '没有匹配的帖子' : '等待协调员发布分工'}</div>}
      {posts.map(p => <React.Fragment key={p.id}>
        {p === firstNew && <div className="row new">新消息</div>}
        <PostRow post={p} members={data.members} query={query.trim()}/>
      </React.Fragment>)}
    </div>
    {!follow && <button className="follow" onClick={() => { setDivider(lastRead); setFollow(true) }}>
      <Icon name="back" size={14}/>{unread ? `${unread} 条新消息 · ${query || from || to ? '恢复跟随' : '回到最新'}` : '恢复跟随'}
    </button>}
  </div>
}

function Graph({ data, open }: Pick<Props, 'data' | 'open'>) {
  const [step, setStep] = useState<number | null>(null)
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [paced, setPaced] = useState(false)
  const [expand, setExpand] = useState(false)
  const [hide, setHide] = useState(false)
  const count = data.posts.length
  const end = Math.min(count, step ?? count)
  const posts = data.posts.slice(0,end)
  const latest = posts.at(-1)
  const elapsed = Math.max(0, Math.floor(((latest?.at ?? data.started) - (posts[0]?.at ?? data.started)) / 1000))
  const span = Math.max(350, (data.posts[end]?.at ?? 0) - (latest?.at ?? 0))
  const delay = (paced ? Math.min(span, 5000) : 1100) / speed
  useEffect(() => {
    if (!playing) return
    if (end >= count) { play(false); return }
    const timer = setTimeout(() => setStep(end + 1), delay)
    return () => clearTimeout(timer)
  }, [playing, count, end, delay])
  const seek = (i: number | null) => { play(false); setStep(i) }
  return <div className="scroll fill">
    <div className="playback">
      <div className="row">
        <button className="square" title="第一帖" aria-label="第一帖" disabled={!count} onClick={() => seek(1)}><Icon name="first"/></button>
        <button className="square" title="上一帖" aria-label="上一帖" disabled={end <= 1} onClick={() => seek(end-1)}><Icon name="prev"/></button>
        <button className="square play" title={playing ? '暂停' : '播放'} aria-label={playing ? '暂停' : '播放'} disabled={!count}
          onClick={() => { if (!playing && end === count) setStep(1); play(!playing) }}>
          <Icon name={playing ? 'pause' : 'play'} size={14}/>
        </button>
        <button className="square" title="下一帖" aria-label="下一帖" disabled={end === count} onClick={() => seek(end+1)}><Icon name="next"/></button>
        <input type="range" className="fill" aria-label="回放进度" value={end} min={count ? 1 : 0} max={count}
          disabled={count < 2} onChange={e => seek(Number(e.target.value))}/>
        <button className="live" title="回到最新" aria-pressed={step === null} onClick={() => seek(null)}>
          <i className={'dot' + (step === null ? ' on' : '')}/>Live
        </button>
      </div>
      <div className="row options">
        <span className="elapsed"><b>{step === null ? count : end + '/' + count} 帖</b> · {Math.floor(elapsed/60)}m {elapsed%60}s</span>
        <Toggle label="隐藏未参与" on={hide} change={setHide}/>
        <Toggle label="展开 @all" on={expand} change={setExpand}/>
        <select aria-label="播放节奏" value={paced ? 1 : 0} onChange={e => setPaced(e.target.value === '1')}>
          <option value={0}>等间隔</option><option value={1}>按时间（上限 5s）</option>
        </select>
        <select aria-label="播放速度" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
          {[0.5,1,2,4].map(n => <option key={n} value={n}>{n}×</option>)}
        </select>
      </div>
    </div>
    <Diagram members={data.members} posts={posts} current={step === null ? undefined : latest} expand={expand} hide={hide} open={open}/>
    <div className="legend">
      {[false,true].map(all => <span key={Number(all)} className="row">
        <svg width="22" height="10" viewBox="0 0 22 10"><path stroke="currentColor" strokeWidth="1.5" d="M1 5h17" strokeDasharray={all ? '3 2' : undefined}/>
          <path fill="currentColor" d="M16 2l5 3-5 3z"/></svg>
        {all ? '通过 @all' : '越粗，提及越多'}
      </span>)}
      <span className="row"><i className="ring"/>未指定收件人</span>
    </div>
    {step !== null && latest && <div className="graph-post"><PostRow post={latest} members={data.members} full/></div>}
  </div>
}

const tabs = ['Board', 'Members', 'Graph', '用量'] as const

function Panel({ data, act, open }: Props) {
  const [tab, setTab] = useState<typeof tabs[number]>('Board')
  const [confirm, setConfirm] = useState<Member | 'stop' | null>(null)
  const [text, setText] = useState('')
  const [to, setTo] = useState('coordinator')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const live = data.phase === 'live'
  const recipients = data.members.filter(m => m.status !== 'killed' && m.role !== 'monitor')
  const groups = [...new Set(recipients.flatMap(m => m.group ? [m.group] : []))]
  const valid = to === 'all' || groups.includes(to) || recipients.some(m => m.name === to)
  const submit = async () => {
    if (busy || !live || (!confirm && (!valid || !text.trim()))) return
    setBusy(true)
    setError('')
    try {
      if (confirm === 'stop') await act('stop')
      else if (confirm) await act('kill', { name: confirm.name })
      else { await act('post', { to, text: text.trim() }); setText('') }
      setConfirm(null)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  return <div className="swh-panel">
    <style>{boardStyle}</style>
    <div className="row title">
      <span className="fill cut" title={data.task}>{data.title}</span>
      <span className="live"><i className={'dot' + (live ? ' on' : '')}/>{live ? 'Live' : data.phase === 'done' ? '已完成' : '已停止'}</span>
      {live && <button className="square halt" aria-label="停止 Swarm" title="停止 Swarm" disabled={busy}
        onClick={() => setConfirm('stop')}><Icon name="stop" size={15}/></button>}
    </div>
    <div className="tabs" role="tablist" aria-label="Swarm">
      {tabs.map((name, i) => {
        const count = [data.posts.length, data.members.length][i]
        const title = ['看板', '成员', '协作图', 'Token、缓存与耗时'][i]
        return <button key={name} role="tab" title={title} aria-selected={name === tab}
          onClick={() => { setTab(name); setConfirm(null); setError('') }}>
          {name}{count !== undefined && <span className="fine">{count}</span>}
        </button>
      })}
    </div>
    <Feed data={data} visible={tab === 'Board'}/>
    {tab === 'Members' && <Members data={data} open={open} remove={m => setConfirm(m)}/>}
    {tab === 'Graph' && <Graph data={data} open={open}/>}
    {tab === '用量' && <Stats data={data} avatar={member => <Bee member={member}/>}/>}
    {(error || (live && (confirm || tab === 'Board'))) && <div className="bottom">
      {live && (confirm ? <div className="confirm" role="alert">
        <span>{confirm === 'stop' ? '停止整个 Swarm？成员将停止工作，历史帖子会保留。'
          : '确定移除 ' + tag(confirm.name) + '？移除后无法重新唤醒。'}</span>
        <div className="row">
          <button disabled={busy} onClick={() => { setConfirm(null); setError('') }}>取消</button>
          <button className="danger" disabled={busy} onClick={submit}>{confirm === 'stop' ? '确认停止' : '确认移除'}</button>
        </div>
      </div> : tab === 'Board' && <div className="compose row">
        <select value={to} onChange={e => setTo(e.target.value)} disabled={busy} aria-label="通知成员" title="仅通知所选成员，全队可见">
          {!valid && <option value={to} disabled>已移除</option>}
          {recipients.map(m => <option value={m.name} key={m.name}>{tag(m.name)}</option>)}
          {groups.map(g => <option value={g} key={g}>{tag(g)} 组</option>)}
          <option value="all">@all</option>
        </select>
        <textarea className="fill" aria-label="公开发帖" disabled={busy} placeholder="公开发帖…" rows={text.includes('\n') || text.length > 30 ? 3 : 1}
          value={text} onChange={e => setText(e.target.value)} onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault(); e.stopPropagation(); void submit()
            }
          }}/>
        <button className="publish" aria-label="发送" title="发送 · Shift+Enter 换行" disabled={busy || !valid || !text.trim()} onClick={submit}>
          <Icon name="send"/>
        </button>
      </div>)}
      {error && <div role="alert" className="error">{error}</div>}
    </div>}
  </div>
}

export function Board(props: Props) {
  return <Panel key={props.data.id} {...props}/>
}
