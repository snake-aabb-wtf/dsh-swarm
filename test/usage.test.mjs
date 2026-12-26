import test from 'node:test'
import assert from 'node:assert/strict'
import { begin, fold, projection } from '../src/board.ts'
import { measure } from '../src/usage.ts'

function run() {
  const root='root-a', board=begin(root,'计量')
  board.started=1000
  board.members.push({name:'api',role:'worker',status:'working',brief:'review',session:'child'})
  let state={root,board}
  const change=(data,at)=>state=fold(state,{root,id:board.id,...data},at)
  const emit=(type,seq,at,data={})=>state=projection.apply(state,{type,seq,time:at,data})
  return {change,emit,snap:()=>projection.wire.viewSchema.parse(state.board)}
}

test('coordinator includes final answer exactly once and excludes later chat',()=>{
  const {emit,change,snap}=run()
  emit('turn/start',11,1100)
  const usage={inputTokens:30,cacheReadTokens:60,cacheWriteTokens:10,outputTokens:15,reasoningTokens:9}
  emit('assistant/message',12,1400,{usage,stream:[{type:'chunk',chunk:{type:'usage',usage}}]})
  change({phase:'done'},1500)
  emit('assistant/message',15,2000,{usage})
  emit('assistant/message',15,2000,{usage})
  emit('turn/end',16,2200)
  const result=snap()
  assert.equal(result.ended,2200)
  assert.deepEqual(result.usage.coordinator,{input:200,cached:120,output:30,requests:2,ms:1100,lastSeq:16,lastAt:2200})
  emit('turn/start',17,2400)
  emit('assistant/message',18,2500,{usage})
  emit('turn/end',19,3000)
  assert.deepEqual(snap(),result)
})

test('partial usage, distinct attempts and missing cache stay distinguishable',()=>{
  const {emit,snap}=run()
  const raw={type:'chunk',chunk:{type:'usage',usage:{inputTokens:9,cacheReadTokens:1,outputTokens:5}}}
  emit('assistant/attempt',1,1001,{stream:[raw,raw]})
  emit('assistant/message',2,1002,{usage:{inputTokens:10,outputTokens:3}})
  emit('assistant/attempt',3,1003,{stream:[]})
  emit('assistant/message',4,1100,{usage:{inputTokens:10,outputTokens:4,cacheReadTokens:4}})
  assert.deepEqual(snap().usage.coordinator,{requests:3,input:34,output:12,cached:5,omittedCache:1,missing:1,ms:0,lastSeq:4,lastAt:1100})
})

test('updated reports replace a single attempt but real retries accumulate',()=>{
  const {emit,snap}=run()
  const step={turn:2,step:5}
  const usage={inputTokens:12,outputTokens:1,cacheReadTokens:18}
  emit('assistant/message',1,1001,{...step,usage:{inputTokens:10,outputTokens:1}})
  emit('assistant/message',2,1002,{...step,usage})
  assert.equal(snap().usage.coordinator.requests,1)
  assert.equal(snap().usage.coordinator.omittedCache,undefined)
  emit('llm/retry-started',3,1003,step)
  emit('assistant/message',4,1004,{...step,usage})
  emit('turn/end',5,1005,{turn:2})
  assert.deepEqual(snap().usage.coordinator,{requests:2,input:60,output:2,cached:36,ms:0,lastSeq:5,lastAt:1005})
})

test('child time excludes idle gaps and restored interruptions, never copies text',()=>{
  const {change,snap}=run()
  const send=(type,seq,time,session='child')=>{
    const tick=measure({type,seq,time,data:{usage:{inputTokens:100,outputTokens:12,cacheReadTokens:0},message:'private'}})
    assert.ok(!JSON.stringify(tick).includes('private'))
    change({sample:{session,tick}},time)
  }
  send('turn/start',1,1100)
  send('assistant/message',2,1300)
  send('turn/end',3,1400)
  send('turn/start',4,9000)
  send('assistant/message',5,9100)
  send('assistant/message',5,9100)
  send('assistant/message',7,9400,'other')
  change({resetTimers:['api']},40000)
  const result=snap().usage.api
  assert.deepEqual(result,{ms:400,input:200,output:24,cached:0,requests:2,lastSeq:5,lastAt:9100})
  change({phase:'stopped'},41000)
  send('assistant/message',8,42000)
  assert.deepEqual(snap().usage.api,result)
  assert.equal(snap().ended,41000)
})
