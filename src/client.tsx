import * as React from 'react'
import { Board } from './Board.tsx'
import type { Snapshot } from './protocol.ts'

// Only the small subset of the Desktop client ABI used by this plugin. Keep
// browser and server Context declarations apart in this single-package build.
type Action = (action:string, payload?:Record<string,unknown>) => Promise<void>
type Props = {
  sessionId:string
  useProjection:(key:'swarm') => Snapshot | undefined | null
  show:()=>void
  open:(session:string)=>void
  act:Action
}
interface Client {
  effect(fn:()=>()=>void):unknown
  on(name:'command/executed', handler:(session:string,command:string,result:{kind:string})=>void):unknown
  sidebarRightTabs:{ register(def:object):()=>void }
  sidebarRight:{ openTab(kind:string):unknown, mounted:{getSnapshot():string|undefined} }
  slots:{inject(seat:string,cb:()=>unknown):unknown, register(opts:object,render:React.ComponentType<Props>):unknown}
  uiWorkspace:{ openSession(address:object):void }
  remote:{ commands:{ execute(session:string,line:string,attachments:never[]):Promise<{
    ok:boolean, error?:{message:string}, value?:{result:{kind:string,text?:string}}
  }> } }
}
export const inject = ['slots','sidebarRightTabs','sidebarRight','remote','remote.commands','uiWorkspace']
const id = 'dsh-swarm', kind = 'swarm'
const text = 'var(--dsw-alias-label-primary,inherit)'
const blue = 'var(--dsw-alias-label-link,#4185e8)'
function Icon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7">
    <path d="m12 2 5 3v6l-5 3-5-3V5zM7 11l-5 3v5l5 3 5-3v-5m5-3 5 3v5l-5 3-5-3"/>
  </svg>
}
function Dock({ useProjection, show }: Props) {
  const board = useProjection('swarm')
  if (!board) return null
  const working = board.members.filter(m=>m.status==='working').length
  const live = board.phase === 'live'
  return <button type="button" onClick={show} title="打开 Swarm 看板" style={{
    width:'100%',display:'flex', alignItems:'center',gap:8,border:0,cursor:'pointer',
    padding:'8px 12px', borderRadius:12, background:'color-mix(in srgb, currentColor 4%, transparent)',
    color:text, font:'inherit',fontSize:13,
  }}>
    <Icon/><strong>Swarm</strong>
    <span style={{opacity:.7,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{board.title}</span>
    <span style={{marginLeft:'auto',flexShrink:0,display:'flex',alignItems:'center',gap:6}}>
      {live && <i style={{display:'inline-block',width:7,height:7,borderRadius:8,background:working?'#2eb47f':'#e1a24b'}}/>}
      {live ? working ? working+' 工作中' : '等待中' : board.phase === 'done' ? '已完成' : '已停止'}
      <span style={{color:blue}}>看板 {board.posts.length} ›</span>
    </span>
  </button>
}
function Pane({ useProjection, act, open }: Props) {
  const data = useProjection('swarm')
  if (!data) return <div style={{display:'grid',placeContent:'center',height:'100%',padding:20,color:text,textAlign:'center',gap:14}}>
    <div style={{display:'flex',gap:7,alignItems:'center',justifyContent:'center'}}><Icon/><strong>Swarm</strong></div>
    <div style={{opacity:.65,fontSize:13}}>此会话还没有协作看板</div>
    <code style={{fontSize:13,color:blue}}>在标准模式输入 /swarm &lt;任务&gt;</code>
  </div>
  return <Board key={data.id} data={data} act={act} open={open}/>
}

export function apply(ctx: Client) {
  const show = () => { ctx.sidebarRight.openTab(kind) }
  const bind = (session:string) => ({
    show,
    open:(child:string) => {
      if (child !== session) ctx.uiWorkspace.openSession({ parentSessionId:session, childSessionId:child, mode:'continuable' })
    },
    act: (async (action, payload={})=>{
      let line: string
      if (action === 'stop') line = '/swarm stop'
      else if (action === 'kill') line = '/swarm kill '+payload.name
      else if (action === 'post') line = '/swarm post '+payload.to+' '+payload.text
      else throw new Error('未知操作')
      const reply = await ctx.remote.commands.execute(session,line,[])
      if (!reply.ok || reply.value?.result.kind !== 'success') throw new Error(reply.error?.message ?? reply.value?.result.text ?? '操作失败')
    }) satisfies Action,
  })
  ctx.effect(()=>ctx.sidebarRightTabs.register({ id,kind,title:()=> 'Swarm',keepMounted:true,
    guide:[{id:'board',order:25,title:()=> 'Swarm',description:()=> '协作看板 · 成员 · 关系图',icon:Icon}],
  }))
  ctx.slots.inject('sidebar.right.pane.tab',()=>ctx.slots.register({ name:'sidebar.right.pane.tab', key:id, inject:bind }, Pane))
  ctx.slots.inject('conversation.input.dock',()=>ctx.slots.register({ name:'conversation.input.dock', id, order:15, inject:bind }, Dock))
  ctx.on('command/executed',(session,command,result)=>{
    if (command==='swarm' && result.kind==='success' && ctx.sidebarRight.mounted.getSnapshot()===session) show()
  })
}
