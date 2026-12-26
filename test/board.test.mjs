import assert from 'node:assert/strict'
import test from 'node:test'
import { begin, canFinish, fold, plan, projection, readPage, recipients } from '../src/board.ts'

const root = 'session-1'
const fresh = () => begin(root, '修复接口\n保留兼容性', 'local-model')
const job = (name, group) => ({ name, brief: ' 检查接口 ', group })
const post = (id, from, verdict) => ({
  id, from, at: id * 1000, to: ['coordinator'], text: `结果 ${id}`,
  ...(verdict ? { kind: 'review', verdict } : { kind: from === 'api' ? 'delivery' : 'message' }),
})

function team(jobs = [job('api')]) {
  const board = fresh()
  const people = plan(board, jobs, 8, 8)
  board.members.push(...people.map(m => ({ ...m, status: 'waiting', session: `session-${m.name}` })))
  return board
}

test('begin trims the goal and seeds only the coordinator and the waiting monitor', () => {
  const board = fresh()
  assert.equal(board.title, '修复接口')
  assert.equal(board.task, '修复接口\n保留兼容性')
  assert.equal(board.members[0].session, root)
  assert.equal(board.members[0].model, 'local-model')
  assert.deepEqual(board.members.map(m => [m.role, m.status]), [
    ['coordinator', 'working'], ['monitor', 'waiting'],
  ])
  assert.throws(() => begin(root, '   '))
  assert.throws(() => begin(root, '文'.repeat(12001)))
  assert.equal(begin(root, '  ' + '文'.repeat(12000)).title.length, 50)
})

test('the projection rejects unrelated, malformed, forked and stale changes', () => {
  const initial = projection.init({ id: root })
  const board = fresh()
  const data = { root, id: board.id, begin: board }
  const apply = (state, data, type = 'plugin:dsh-swarm/v1') => projection.apply(state, { type, data, ignorable:true })
  assert.equal(projection.wire.view(initial), null)
  assert.strictEqual(apply(initial, data, 'other'), initial)
  assert.strictEqual(apply(initial, { ...data, root: 'another' }), initial)
  assert.strictEqual(apply(initial, { ...data, begin: { ...board, phase: 'invalid' } }), initial)
  assert.strictEqual(fold(initial, { root, id: board.id, title: 'late' }), initial)
  const current = apply(initial, data)
  assert.deepEqual(projection.wire.view(current), board)
  assert.strictEqual(apply(current, { root, id: 'old-id', phase: 'stopped' }), current)
  assert.strictEqual(apply(current, { root, id: board.id, posts: [{ id: -1 }] }), current)
})

test('fold appends in order, never mutates the prior state, and preserves killed and terminal states', () => {
  const board = fresh()
  const next = (state, patch) => fold(state, { root, id: board.id, ...patch })
  const members = plan(board, [job('api')], 2, 2)
  const first = next({ root, board }, { members, title: '新标题', posts: [post(1, 'coordinator')] })
  const killed = { ...members[0], status: 'killed' }
  const second = next(first, { members: [killed], posts: [post(2, 'user')] })
  const third = next(second, { members: [{ ...members[0], status: 'waiting' }] })
  assert.equal(board.members.length, 2)
  assert.equal(board.posts.length, 0)
  assert.equal(first.board.members[2].status, 'working')
  assert.equal(first.board.posts.length, 1)
  assert.equal(third.board.members.length, 4)
  assert.equal(third.board.members[2].status, 'killed')
  assert.equal(third.board.title, '新标题')
  assert.deepEqual(third.board.posts.map(p => p.id), [1, 2])
  for (const phase of ['done', 'stopped']) {
    const closed = next(third, { phase })
    assert.strictEqual(next(closed, { title: 'late', posts: [post(3, 'api')] }), closed)
    const replacement = fresh()
    assert.equal(fold(closed, { root, id: replacement.id, begin: replacement }).board.id, replacement.id)
  }
})

test('plan normalizes names and groups, adds a verifier only if needed, and accepts incremental assignments', () => {
  const board = fresh()
  const input = [job(' @API-1 ', '@Web'), job('api-2', 'web')]
  const members = plan(board, input, 3, 3)
  assert.deepEqual(members.map(m => [m.name, m.role, m.group]), [
    ['api-1', 'worker', 'web'], ['api-2', 'worker', 'web'], ['verifier', 'verifier', undefined],
  ])
  assert.equal(members[0].brief, '检查接口')
  assert.equal(input.length, 2)
  assert.equal(board.members.length, 2)
  const staffed = team([job('api'), { ...job('qa'), role: 'verifier' }])
  assert.deepEqual(plan(staffed, [job('docs')], 3, 1).map(m => m.name), ['docs'])
  assert.equal(plan(board, [job('api'), job('verifier')], 2, 2)[1].role, 'verifier')
})

test('plan rejects ambiguous identities, reserved names, bad briefs and verifier-only teams', () => {
  const board = fresh()
  for (const jobs of [
    [], [job('verifier')], [job('api'), job('@API')], [job('api', 'qa'), job('qa')],
    [job('api', 'all')], [{ name: 'api', brief: '   ' }], [{ name: 'api', brief: 'x'.repeat(3001) }],
    ...['lead', 'user', 'all', 'system', 'monitor', 'coordinator', '0worker', 'a/b', 'a'.repeat(33)].map(n => [job(n)]),
  ]) assert.throws(() => plan(board, jobs, 8, 8))
  const staffed = team([job('api', 'web')])
  assert.throws(() => plan(staffed, [job('web')], 8, 8))
  assert.throws(() => plan(staffed, [job('docs', 'api')], 8, 8))
  staffed.members[2].status = 'killed'
  assert.throws(() => plan(staffed, [job('api')], 8, 8))
})

test('plan counts the verifier against both limits, and killed members only against historical capacity', () => {
  assert.throws(() => plan(fresh(), [job('a')], 1, 2))
  assert.throws(() => plan(fresh(), [job('a')], 2, 1))
  const board = team()
  assert.throws(() => plan(board, [job('docs')], 2, 1))
  board.members[2].status = 'killed'
  assert.equal(plan(board, [job('docs')], 2, 1).length, 1)
  for (let i = 0; i < 30; i++) board.members.push({ ...board.members[2], name: `old-${i}` })
  assert.throws(() => plan(board, [job('docs')], 2, 1))
})

test('mentions keep distinct public addresses but deliver at most once per eligible session', () => {
  const board = team([job('a', 'web'), job('b', 'web'), job('c')])
  board.members.find(m => m.name === 'c').status = 'killed'
  const { to, targets } = recipients(board, 'a', ['@Web', 'B', 'web', '@all'])
  assert.deepEqual(to, ['web', 'b', 'all'])
  assert.deepEqual(targets.map(m => m.name).sort(), ['b', 'coordinator', 'verifier'])
  assert.deepEqual(recipients(board, 'a', []), { to: [], targets: [] })
  for (const address of ['@a', 'monitor', 'missing', 'c']) {
    assert.throws(() => recipients(board, 'a', ['b', address]))
  }
})

test('finishing needs a ready, error-free team with public evidence from each active participant', () => {
  const board = team()
  assert.throws(() => canFinish(fresh()))
  assert.throws(() => canFinish(board))
  board.posts.push(post(1, 'api'))
  assert.throws(() => canFinish(board))
  board.posts.push(post(2, 'verifier', 'pass'))
  assert.doesNotThrow(() => canFinish(board))
  for (const change of [{ session: undefined }, { error: 'failed' }, { status: 'killed' }]) {
    const copy = structuredClone(board)
    Object.assign(copy.members[2], change)
    assert.throws(() => canFinish(copy))
  }
  board.members[3].status = 'killed'
  assert.throws(() => canFinish(board))
})

test('every verifier must pass again after new work, feedback, or a changed brief', () => {
  const board = team([job('api'), job('verifier'), { ...job('qa'), role: 'verifier' }])
  board.posts.push(post(1, 'api'), post(2, 'verifier', 'pass'), post(3, 'qa', 'changes'))
  assert.throws(() => canFinish(board))
  board.posts.push(post(4, 'qa', 'pass'))
  assert.doesNotThrow(() => canFinish(board))
  for (const change of [post(5, 'user'), post(5, 'api'), { ...post(5, 'coordinator'), kind: 'brief' }]) {
    const updated = { ...board, posts: [...board.posts, change, post(6, 'qa', 'pass')] }
    assert.throws(() => canFinish(updated))
    updated.posts.push(post(7, 'verifier', 'pass'))
    assert.doesNotThrow(() => canFinish(updated))
  }
})

test('older rounds retain their original evidence rules when restored', () => {
  const board = team()
  delete board.requireDelivery
  board.posts.push({ ...post(1,'api'), kind:'message' }, post(2,'verifier','pass'))
  assert.doesNotThrow(()=>canFinish(board))
  board.requireDelivery=true
  assert.throws(()=>canFinish(board),/@api/)
})

test('readPage paginates without gaps or duplicate posts and omits session data and briefs from the roster', () => {
  const board = team()
  const empty = readPage(board)
  assert.deepEqual([empty.cursor, empty.more, empty.posts], [0, false, []])
  assert.equal(empty.members.some(m => 'session' in m || 'brief' in m || 'model' in m), false)
  board.posts = Array.from({ length: 21 }, (_, i) => post(i + 1, 'api'))
  const first = readPage(board)
  const second = readPage(board, first.cursor)
  assert.deepEqual([first.cursor, first.more, second.cursor, second.more], [20, true, 21, false])
  assert.deepEqual([...first.posts, ...second.posts], board.posts)
  assert.deepEqual(readPage(board, 21).posts, [])
  for (const invalid of [-1, 22]) assert.throws(() => readPage(board, invalid))
})

test('readPage counts characters as well as posts and includes the exact 12000-character boundary', () => {
  const board = fresh()
  board.posts = Array.from({ length: 4 }, (_, i) => ({ ...post(i + 1, 'api'), text: '文'.repeat(4000) }))
  const page = readPage(board)
  assert.equal(page.cursor, 3)
  assert.equal(page.more, true)
  assert.deepEqual(readPage(board, page.cursor).posts.map(p => p.id), [4])
})
