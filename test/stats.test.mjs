import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// Exercise the actual components without writing artifacts or starting a DSH instance.
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/stats.tsx'; export * from './src/Board.tsx'", resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', external: ['react'], format: 'cjs', jsx: 'automatic',
})
const mod = { exports: {} }
runInNewContext(outputFiles[0].text, { module: mod, require: createRequire(import.meta.url) })
const { Board, Stats, summarize } = mod.exports
const render = (data, component = Stats) => renderToStaticMarkup(React.createElement(component, { data }))

function sample() {
  return {
    id: 'stats', title: '拆分任务', task: '拆分任务', started: 1000, phase: 'live', posts: [],
    members: [
      { name: 'coordinator', role: 'coordinator', status: 'working' },
      { name: 'author', role: 'worker', status: 'killed' },
      { name: 'verifier', role: 'verifier', status: 'waiting' },
      { name: 'monitor', role: 'monitor', status: 'waiting' },
    ],
    usage: {
      coordinator: { input: 12000, output: 57, cached: 9000, requests: 2, ms: 1000, since: 1200 },
      author: { input: 3000, output: 5, cached: 0, requests: 1, ms: 4500 },
    },
  }
}

test('usage weights hits by input, includes retired workers and never adds cached tokens twice', () => {
  const data = sample()
  const { team, rows } = summarize(data, 9000)
  assert.equal(team.rate, 0.6)
  assert.equal(team.input, 15000)
  assert.equal(team.output, 62)
  assert.equal(team.cached, 9000)
  assert.equal(team.total, 15062)
  assert.equal(team.requests, 3)
  assert.equal(rows[0].value.rate, 0.75)
  assert.equal(rows[1].value.rate, 0)
  assert.equal(rows[2].value.total, 0)
  assert.equal(rows[2].value.rate, undefined)
  assert.equal(rows[3].value.total, 0)
  assert.deepEqual(data, sample())
})

test('wall clock differs from active durations, advances through settlement and freezes when ended', () => {
  const data = sample()
  data.phase = 'done'
  const first = summarize(data, 9000)
  const second = summarize(data, 10000)
  assert.equal(first.team.ms, 8000)
  assert.equal(first.rows[0].value.ms, 8800)
  assert.equal(second.team.ms, 9000)
  assert.equal(second.rows[0].value.ms, 9800)
  assert.equal(second.rows[1].value.ms, 4500)
  data.ended = 9000
  const closed = summarize(data, 1000000)
  assert.equal(closed.team.ms, 8000)
  assert.equal(closed.rows[0].value.ms, 8800)
  assert.equal(closed.rows[0].running, false)
  assert.equal(closed.rows[1].value.ms, 4500)
})

test('one missing cache field makes the overall hit count and rate unknown', () => {
  const data = sample()
  delete data.usage.author.cached
  const { team, rows } = summarize(data, 9000)
  assert.equal(team.cached, undefined)
  assert.equal(team.rate, undefined)
  assert.equal(team.total, 15062)
  assert.equal(rows[0].value.rate, 0.75)
  assert.equal(rows[1].value.cached, undefined)
  assert.match(render(data), /缓存数据不完整/)
})

test('omitted cache fields count as zero in rc.5 while reported hits remain visible', () => {
  const data = sample()
  data.usage.author.omittedCache = 1
  const { team, rows } = summarize(data, 9000)
  assert.equal(team.rate, 0.6)
  assert.equal(team.omittedCache, 1)
  assert.equal(rows[1].value.rate, 0)
  assert.match(render(data), /1 次未单列缓存/)
})

test('missing reports, empty usage and legacy snapshots have distinct representations', () => {
  const data = sample()
  data.usage.author = { input: 0, output: 0, requests: 0, missing: 2, ms: 2250 }
  const { team, rows } = summarize(data, 9000)
  assert.equal(rows[1].value.total, undefined)
  assert.equal(rows[1].value.ms, 2250)
  assert.equal(team.missing, 2)
  assert.equal(team.total, 12057)
  assert.match(render(data), /2 次请求未上报用量，仅统计已上报的请求/)
  delete data.usage.coordinator
  assert.equal(summarize(data, 9000).team.total, undefined)
  data.usage = {}
  assert.equal(summarize(data, 9000).team.total, 0)
  assert.equal(summarize(data, 9000).team.rate, undefined)
  delete data.usage
  data.phase = 'stopped'
  const old = summarize(data, 9000)
  assert.equal(old.team.total, undefined)
  assert.equal(old.team.ms, undefined)
  assert.equal(old.rows[0].value.ms, undefined)
  assert.match(render(data), /本轮没有记录 Token 用量/)
})

test('usage tab and details render precise counts, hit rates, clock, status and local monitor', () => {
  const data = { ...sample(), phase: 'done', ended: 9000 }
  assert.match(render(data, Board), />用量<\/button>/)
  const html = render(data)
  for (const label of ['15,062','12,057','9,000','60%','75%','0%','00:00:08','已移除','本地判断，不调用模型']) {
    assert.ok(html.includes(label), label)
  }
  for (const { name } of data.members) assert.ok(html.includes('@' + name))
  assert.doesNotMatch(html, /NaN|Infinity|undefined/)
})
