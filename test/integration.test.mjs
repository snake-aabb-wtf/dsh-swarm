import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { Session } from '@deepseek-ai/dsh-session-store'
import { renderToStaticMarkup } from 'react-dom/server'
import { apply, Config } from '../lib/index.js'

async function harness(options = {}) {
  let state, command, registry, projection
  const events = {}, effects = [], agents = new Map(), sent = [], cancelled = [], inbox = []
  const records=[]
  const store = {
    header:{id:'lead-1'},inheritedEventCount:0,get seq(){return records.length},
    get isEmpty(){return !records.length},snapshotEvents:()=>records.slice(),
    append(events){
      for (const event of events) {
        if(event.type !== 'session/end-seed') assert.equal(event.ignorable,true)
        records.push(event)
        state=projection.apply(state,event)
      }
    },
  }
  const root = {
    id:'lead-1', status:'idle', options:{}, model:{ current:()=>({ model:'test-model' }) },
    session:Session.fromData(store,{mode:'create'}),
    followup:m=>inbox.push(m),steer:m=>inbox.push(m),cancel:()=>cancelled.push('lead-1'),
  }
  agents.set(root.id,root)
  const ctx = {
    sessions:{flush:async()=>true},
    sessionProjections:{async register(def){projection=def;state=def.init(root.session.header,0);return {stateOf:()=>state}}},
    commands:{register:c=>{command=c}},
    tools:{ include:r=>{registry=r},get:(name,a)=>name==='subagent'?{}:registry.get(name,a) },
    effect:fn=>effects.unshift(fn()),on:(name,fn)=>{events[name]=fn},
    agents:{get:id=>agents.get(id),list:()=>agents.values()},
    subagents:{
      rootOf:()=>root,getProvider:()=>({continuable:true,inheritsParentContext:false}),
      capacityOf:()=>({limit:8,running:0}),resolveMaxDepth:()=>1,
      async startActivation(req) {
        const id='child-'+req.name
        const child={...root,id,session:{header:{origin:'subagent',id}}}
        agents.set(id,child)
        events['subagent/start']({id,parentSessionId:root.id,local:true,runId:id})
        return { childId:id,result:new Promise(()=>{}),dispose:async()=>cancelled.push(id) }
      },
      async sendMessage(sender,target,content) { sent.push({from:sender.id,to:target,body:content[0].text}) },
      interrupt:id=>cancelled.push(id),
    },
  }
  await apply(ctx,Config({quietSeconds:0,...options}))
  assert.equal(command.name,'swarm')
  const signal=new AbortController().signal
  return {
    root, agents, sent, cancelled, inbox, records, events, ctx,
    command: rawInput=>command.handler({rawInput,agent:root,signal}),
    tool:(name,a=root)=>registry.get('swarm_'+name,a),
    run:(name,args,agent=root)=>registry.get('swarm_'+name,agent).execute(args,{agent,signal}),
    snapshot:()=>projection.wire.viewSchema.parse(projection.wire.view(state)),
    end:id=>events['subagent/end']({id,local:true,parentSessionId:root.id,runId:id,stopReason:'completed'}),
    unload:async()=>{for(const off of effects) await off()},
  }
}
const members=[{name:'api',brief:'read only'},{name:'ui',brief:'review UI'}]

test('compiled plugin command, native tool DSL, group delivery, review and closure',async()=>{
  const h=await harness()
  assert.equal(h.tool('assign'),undefined)
  assert.equal((await h.command('  计算')).kind,'success')
  assert.match(h.inbox[0].content[0].text,/swarm_assign/)
  assert.equal((await h.command('duplicate')).kind,'error')
  await assert.rejects(h.run('assign',{}))
  await assert.rejects(h.run('assign',{members:'a'}))
  await assert.rejects(h.run('assign',{members:[{name:'api'}]}))
  await h.run('assign',{members})
  assert.equal(h.snapshot().posts.length,3)
  const api=h.agents.get('child-api'), ui=h.agents.get('child-ui'), verifier=h.agents.get('child-verifier')
  assert.equal(h.tool('assign',api),undefined)
  await assert.rejects(h.tool('manage').execute({action:'finish',text:'no'},{agent:api}))
  await assert.rejects(h.run('post',{text:'fake',verdict:'pass',to:['coordinator']},api))
  await Promise.all([api,ui].map(a=>h.run('post',{to:['verifier'],delivery:true,text:a.id},a)))
  assert.deepEqual(h.sent.map(m=>m.to),[verifier.id,verifier.id])
  await assert.rejects(h.run('manage',{action:'finish',text:'too soon'}))
  await h.run('post',{text:'checked',verdict:'pass',to:['coordinator']},verifier)
  for (const a of [api,ui,verifier]) h.end(a.id)
  const view=JSON.parse(await h.run('board',{after:3}))
  assert.equal(view.posts.length,3)
  await h.run('manage',{action:'finish',text:'ok'})
  assert.equal(h.snapshot().phase,'done')
  assert.ok(h.records.every(e=>e.ignorable===true && e.type==='plugin:dsh-swarm/v1'))
  const restored=Session.fromData({header:h.root.session.header,inheritedEventCount:0,
    snapshotEvents:()=>structuredClone(h.records), append:()=>{}},{mode:'restore'})
  assert.equal(restored.header.id,h.root.id)
  assert.equal(h.tool('assign'),undefined)
  assert.equal(h.tool('post',api),undefined)
  await h.unload()
})
test('custom limits, UI commands, cancellation and cleanup',async()=>{
  const h=await harness({maxChildren:2})
  await h.command('task')
  await assert.rejects(h.run('assign',{members}))
  await h.run('assign',{members:members.slice(0,1)})
  assert.equal((await h.command('post @all read only')).kind,'success')
  assert.equal(h.sent.length,2)
  assert.equal((await h.command('kill @api')).kind,'success')
  assert.equal((await h.command('post @api retry')).kind,'error')
  assert.equal((await h.command('stop')).kind,'success')
  assert.equal(h.snapshot().phase,'stopped')
  await h.unload()
  assert.deepEqual(h.cancelled.sort(),['child-api','child-verifier'])
})
test('Desktop module loader registers working React slots and session-bound actions', async()=>{
  const slots={},actions=[]
  let client
  runInNewContext(readFileSync('lib/client.js','utf8'),{window:{__ModuleLoader__:{load({id,factory}){
    assert.equal(id,'dsh-swarm')
    client=factory(createRequire(import.meta.url))
  }}}})
  client.apply({
    effect:fn=>fn(), on:()=>{},
    slots:{inject:(n,fn)=>fn(),register:(row,Component)=>{slots[row.name]={row,Component}}},
    sidebarRightTabs:{ register:def=>assert.equal(def.kind,'swarm') },
    remote:{commands:{execute:async(...args)=>{actions.push(args);return {ok:true,value:{result:{kind:'success'}}}}}},
  })
  const h=await harness()
  await h.command('test')
  await h.run('assign',{members})
  const {row,Component}=slots['sidebar.right.pane.tab']
  const props=row.inject('lead-1')
  const html=renderToStaticMarkup(React.createElement(Component,{ ...props,useProjection:h.snapshot }))
  assert.match(html,/Board/)
  assert.match(html,/verifier/)
  await props.act('post',{to:'api',text:'done?'})
  assert.deepEqual(actions[0].slice(0,2),['lead-1','/swarm post api done?'])
  await h.unload()
})
test('validated runtime defaults and bounds',()=>{
  assert.deepEqual(Config({}),{maxChildren:5,maxPosts:80,quietSeconds:45})
  assert.throws(()=>Config({maxChildren:0}))
  assert.throws(()=>Config({maxPosts:'80'}))
})
test('monitor is quiet until everyone is idle, wakes once and respects manual interruption',async t=>{
  t.mock.timers.enable({ apis:['setTimeout'] })
  const h=await harness({quietSeconds:3})
  await h.command('test')
  await h.run('assign',{members})
  h.events['agent/status']({agent:h.root,status:'idle'})
  t.mock.timers.tick(5000)
  assert.equal(h.inbox.length,1)
  for(const id of ['child-api','child-ui','child-verifier'])h.end(id)
  t.mock.timers.tick(2999)
  assert.equal(h.inbox.length,1)
  t.mock.timers.tick(5)
  assert.equal(h.inbox.length,2)
  assert.equal(h.snapshot().posts.at(-1).from,'monitor')
  assert.equal(h.inbox.at(-1).source.kind,'swarm-notice')
  h.events['agent/status']({agent:h.root,status:'running'})
  h.events['agent/status']({agent:h.root,status:'idle'})
  t.mock.timers.tick(10000)
  assert.equal(h.inbox.length,2)
  await h.unload()
  const second=await harness({quietSeconds:2})
  await second.command('test')
  await second.run('assign',{members})
  for(const id of ['child-api','child-ui','child-verifier'])second.end(id)
  second.events['session/event'](second.root.session,{type:'turn/end',data:{reason:{kind:'aborted'}}})
  second.events['agent/status']({agent:second.root,status:'idle'})
  t.mock.timers.tick(4000)
  assert.equal(second.inbox.length,1)
  await second.unload()
})
test('silent handoffs wake only the missing author, then reviewer and coordinator',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const h=await harness({quietSeconds:2})
  await h.command('test')
  await h.run('assign',{members:members.slice(0,1)})
  const api=h.agents.get('child-api'), verifier=h.agents.get('child-verifier')
  h.end(api.id)
  h.end(verifier.id)
  h.events['agent/status']({agent:h.root,status:'idle'})
  t.mock.timers.tick(2200)
  assert.deepEqual(h.sent.map(p=>p.to),[api.id])
  assert.equal(h.inbox.length,1)
  await h.run('post',{delivery:true,text:'ready'},api)
  t.mock.timers.tick(2200)
  assert.deepEqual(h.snapshot().posts.filter(p=>p.from==='monitor').map(p=>p.to),[['api'],['verifier']])
  assert.equal(h.sent.at(-1).to,verifier.id)
  await h.run('post',{verdict:'pass',to:['coordinator'],text:'checked'},verifier)
  t.mock.timers.tick(2200)
  assert.equal(h.inbox.length,2)
  assert.deepEqual(h.snapshot().posts.at(-1).to,['coordinator'])
  h.end(api.id)
  h.end(verifier.id)
  await h.run('manage',{action:'finish',text:'ok'})
  t.mock.timers.tick(5000)
  assert.equal(h.inbox.length,2)
  await h.unload()
})
test('failed persistence blocks dispatch and clears working reservations',async()=>{
  const h=await harness()
  await h.command('test')
  h.ctx.sessions.flush=async()=>false
  await assert.rejects(h.run('assign',{members}))
  assert.equal(h.agents.size,1)
  assert.ok(h.snapshot().members.slice(2).every(m=>m.status==='killed' && m.error))
  await h.unload()
})
test('delivery failure keeps the public record and reports who did not receive it',async()=>{
  const h=await harness()
  await h.command('test')
  await h.run('assign',{members})
  h.ctx.subagents.sendMessage=async()=>{throw new Error('offline')}
  const reply=await h.command('post @ui verify again')
  assert.equal(reply.kind,'error')
  assert.match(reply.text,/@ui/)
  assert.equal(h.snapshot().posts.at(-2).text,'verify again')
  assert.equal(h.snapshot().posts.at(-1).kind,'system')
  await h.unload()
})

test('a progress note is not a delivery, and changes require a fresh result from that author',async()=>{
  const h=await harness()
  await h.command('test')
  await h.run('assign',{members})
  const [api,ui,v]=['api','ui','verifier'].map(n=>h.agents.get('child-'+n))
  const approve=()=>h.run('post',{verdict:'pass',to:['coordinator'],text:'green'},v)
  const submit=a=>h.run('post',{delivery:true,text:'new evidence'},a)
  await h.run('post',{text:'directory ready',to:['verifier']},api)
  await submit(ui)
  await assert.rejects(approve(),/@api/)
  await assert.rejects(submit(v))
  await assert.rejects(h.run('post',{verdict:'changes',text:'no author',to:['coordinator']},v))
  await submit(api)
  await h.run('post',{verdict:'changes',text:'fix boundary',to:['api']},v)
  await submit(ui)
  await assert.rejects(approve(),/@api/)
  await submit(api)
  assert.equal(h.sent.at(-1).to,v.id)
  await approve()
  await h.command('kill @ui')
  await assert.rejects(h.run('manage',{action:'finish',text:'stale'}))
  await approve()
  await h.run('manage',{action:'finish',text:'ok'})
  await h.unload()
})

test('new verifier can review on the same board and receives subsequent deliveries',async()=>{
  const h=await harness()
  await h.command('test')
  await h.run('assign',{members:members.slice(0,1)})
  const api=h.agents.get('child-api')
  await h.command('kill @verifier')
  await assert.rejects(h.run('post',{delivery:true,text:'work'},api))
  await h.run('assign',{members:[{name:'audit',role:'verifier',brief:'check'}]})
  await h.run('post',{delivery:true,text:'work'},api)
  assert.equal(h.sent.at(-1).to,'child-audit')
  assert.equal(h.snapshot().posts.at(-1).kind,'delivery')
  await h.unload()
})

test('stopping joins an in-flight admission and disposes a late child before reporting success',async()=>{
  const h=await harness()
  await h.command('test')
  const gate=Promise.withResolvers(), admitted=Promise.withResolvers()
  const create=h.ctx.subagents.startActivation
  h.ctx.subagents.startActivation=async spec=>{
    if(spec.name==='api'){admitted.resolve(spec);await gate.promise}
    return create(spec)
  }
  const dispatch=h.run('assign',{members:members.slice(0,1)})
  const spec=await admitted.promise
  const stopped=h.command('stop')
  const aborted=spec.signal.aborted
  gate.resolve()
  assert.equal((await stopped).kind,'success')
  assert.ok(h.cancelled.includes('child-api'))
  await dispatch
  assert.equal(aborted,true)
  assert.equal(h.snapshot().phase,'stopped')
  assert.ok(h.snapshot().members.slice(2).every(m=>m.status==='killed'))
  await h.unload()
})

test('close cannot claim persistence if the final flush was declined',async()=>{
  const h=await harness()
  await h.command('task')
  h.ctx.sessions.flush=async()=>false
  assert.equal((await h.command('stop')).kind,'error')
  assert.equal(h.snapshot().phase,'stopped')
  await h.unload()
})

test('restoring an interrupted board parks children without replaying work and addresses the same sessions',async()=>{
  const h=await harness()
  await h.command('test')
  await h.run('assign',{members})
  for(const id of ['child-api','child-ui','child-verifier'])h.agents.delete(id)
  h.events['agent/created']({agent:h.root})
  h.events['agent/created']({agent:h.root})
  assert.ok(h.snapshot().members.every(m=>m.status==='waiting'))
  assert.equal(h.snapshot().posts.filter(p=>p.kind==='system').length,1)
  assert.equal(h.sent.length,0)
  assert.equal(h.inbox.length,1)
  assert.equal((await h.command('post @api resume')).kind,'success')
  assert.equal(h.sent[0].to,'child-api')
  await h.unload()
})

test('an unrelated native child started during dispatch never receives Swarm tools',async()=>{
  const h=await harness()
  await h.command('test')
  const other={...h.root,id:'outside'}
  h.agents.set(other.id,other)
  h.ctx.sessions.flush=async()=>{
    h.events['subagent/start']({id:other.id,parentSessionId:h.root.id,local:true,runId:'outside'})
    return true
  }
  await h.run('assign',{members})
  assert.equal(h.tool('post',other),undefined)
  await h.unload()
})

test('a stopped continuation cannot wake a new paid turn, but user and unrelated messages still enter',async()=>{
  const h=await harness()
  await h.command('task')
  await h.run('assign',{members})
  const step=messages=>h.events['agent/pre-step']({agent:h.root,messages,step:1},async()=>({kind:'enter',messages}))
  const notice=(id,reason='aborted')=>({source:{kind:'subagent-settled',senderSessionId:id,stopReason:reason}})
  const msg=notice('child-api')
  const user={source:{kind:'user'}}
  assert.equal((await step([msg])).kind,'enter')
  await h.command('stop')
  assert.equal((await step([notice('outside')])).kind,'enter')
  assert.equal((await step([notice('child-api','completed')])).kind,'enter')
  assert.equal((await step([user,notice('child-ui')])).kind,'enter')
  assert.equal((await step([msg])).kind,'reject')
  assert.equal((await step([msg])).kind,'enter')
  assert.equal((await step([user])).kind,'enter')
  assert.equal((await step([])).kind,'enter')
  await h.unload()
})
