import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { brief } from './docs/brief.mjs'
import { replay } from './docs/replay.mjs'
import { compareArchives } from './docs/live.mjs'

const saved = JSON.parse(readFileSync('docs/sn46-ticket.json', 'utf8'))
const urls = {
  'https://archive.chain.opentensor.ai': 'archive',
  'https://bittensor-finney.api.onfinality.io/public': 'onfinality'
}
const badHash = '0x' + 'a'.repeat(64)

function service(adjust = () => {}, recording = saved) {
  const log = []
  const request = async (url, opts) => {
    const name = urls[url]
    const {id, method, params} = JSON.parse(opts.body)
    const rows = recording.responses[name].slice(-13)
    const [op, args, value] = rows[[0,1,2,3,4,5,9,12,10,11][id-1]]
    log.push({ url, opts, method, params, op, args })
    const body = { jsonrpc: '2.0', id, result: structuredClone(value) }
    adjust(name, id, body)
    return { ok: true, json: async () => body }
  }
  return { request, log }
}

test('both fixed destinations receive exactly the boundary queries without local metadata', async () => {
  const {request, log} = service()
  const ticket = { ...saved, note: 'private note', service: 'https://example.invalid/' }
  const data = await compareArchives(ticket, {request})
  assert.equal(data.status, 'confirmed')
  assert.equal(log.length, 20)
  for (const {url, opts, method, params, op, args} of log) {
    assert.ok(Object.hasOwn(urls, url))
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.referrerPolicy, 'no-referrer')
    assert.equal(opts.cache, 'no-store')
    assert.equal(method, op)
    assert.deepEqual(params, args)
    assert.doesNotMatch(opts.body, /private note|example.invalid/)
  }
  const cli = JSON.parse(readFileSync('docs/sn46-live-check.json', 'utf8'))
  for (const [name, peer] of Object.entries(data.peers)) {
    for (const k of ['before','after','requests','parent_hash','status'])
      assert.deepEqual(peer[k], cli.peers[name][k])
  }
})

test('a changed ticket fails before any request', async () => {
  const ticket = structuredClone(saved)
  ticket.observation.after.raw = '0x01'
  const {request, log} = service()
  await assert.rejects(compareArchives(ticket,{request}), /outcome/)
  assert.equal(log.length, 0)
})

test('equal endpoints do not trigger any request', async () => {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
  const raw = execFileSync(python, ['-c', `
from test_locate_change import FIELD, chain_rpc
from ticket import capture
import json
print(json.dumps(capture(46, FIELD, 10, 12, chain_rpc(['0x01','0x00','0x01']))))
`], {encoding:'utf8'})
  const {request, log} = service()
  assert.equal((await compareArchives(JSON.parse(raw), {request})).status, 'no_boundary')
  assert.equal(log.length, 0)
})

for (const [name, index, change, outcome] of [
  ['wrong genesis', 1, b => b.result = badHash, 'incomplete'],
  ['lagging node', 3, b => b.result.number = '0x10', 'incomplete'],
  ['older parent hash', 4, b => b.result = badHash, 'conflict'],
  ['unknown runtime', 5, b => b.result.specVersion = 0, 'incomplete'],
  ['duplicate key', 6, b => b.result[0].changes[1] = b.result[0].changes[0], 'incomplete'],
  ['wrong response ID', 7, b => b.id = 55, 'incomplete'],
  ['wrong parent', 8, b => b.result.parentHash = badHash, 'conflict'],
  ['wrong height', 8, b => b.result.number = '0x10', 'incomplete'],
  ['pruned state', 10, b => b.error = {code:4003}, 'incomplete'],
  ['wrong block', 10, b => b.result[0].block = badHash, 'incomplete'],
  ['no entry', 10, b => b.result[0].changes.find(([k]) => k.includes('8fb0d3eb'))[1] = null, 'conflict'],
  ['changed bytes', 10, b => b.result[0].changes.find(([k]) => k.includes('8fb0d3eb'))[1] = '0x01', 'conflict'],
  ['network outage', 5, () => {throw Error('private response')}, 'incomplete']
]) test(name, async () => {
  const {request} = service((peer, id, body) => {
    if (peer === 'archive' && index === id) change(body)
  })
  const data = await compareArchives(saved, {request})
  assert.equal(data.peers.archive.status, outcome)
  assert.equal(data.peers.archive.requests, index)
  assert.equal(data.peers.onfinality.status, 'confirmed')
  assert.equal(data.status, outcome)
  assert.doesNotMatch(JSON.stringify(data), /private response/)
})

test('a disagreement takes precedence over an unavailable archive', async () => {
  const {request} = service((name, id, body) => {
    if (name === 'archive') throw Error('offline')
    if (id === 7) body.result = badHash
  })
  const data = await compareArchives(saved,{request})
  assert.equal(data.status, 'conflict')
  assert.equal(data.peers.onfinality.side, 'after')
  assert.equal(data.peers.archive.status, 'incomplete')
})

test('cancel before starting', async () => {
  const {request, log} = service()
  const data = await compareArchives(saved,{request, signal:AbortSignal.abort()})
  assert.equal(data.status, 'incomplete')
  assert.equal(log.length, 0)
})

test('supported runtime differing at the same hash holds the handoff', async () => {
  for (const both of [false, true]) {
    const {request} = service((name, id, body) => {
      if ((both || name === 'archive') && id === 9) body.result.specVersion = 502
    })
    const report = await compareArchives(saved, {request})
    assert.equal(report.status, 'conflict')
    assert.equal(report.peers.archive.side, 'after')
    assert.equal(report.peers.onfinality.status, both ? 'conflict' : 'confirmed')
    const note = brief(replay(saved), report)
    assert.equal(note.state, 'conflict')
    assert.match(note.text, /expected 498, saw 502/)
  }
})

test('a repeated read at the same hash cannot silently change runtimes', async () => {
  const t = structuredClone(saved)
  const row = t.responses.archive.find(([method, args]) =>
    method === 'state_getRuntimeVersion' && args[0] === t.observation.before.hash)
  row[2].specVersion = 502
  const {request, log} = service()
  await assert.rejects(compareArchives(t, {request}), /runtime/)
  assert.equal(log.length, 0)
})

test('different blocks may legitimately straddle a runtime upgrade', async () => {
  const t = structuredClone(saved)
  for (const rows of Object.values(t.responses)) {
    for (const [method, args, value] of rows) {
      if (method === 'state_getRuntimeVersion' && args[0] === t.observation.after.hash)
        value.specVersion = 502
    }
  }
  const {request} = service((name, id, body) => {
    if (id === 9) body.result.specVersion = 502
  })
  const report = await compareArchives(t, {request})
  assert.equal(report.status, 'confirmed')
  assert.match(brief(replay(t), report).text, /Runtime versions by block: 498 → 502/)
  assert.equal((await compareArchives(t, service())).status, 'conflict')
})

test('subnet 3 recheck agrees with Python on both archives and detects a changed version', async () => {
  const input = JSON.parse(readFileSync('docs/sn3-ticket.json','utf8'))
  const cli = JSON.parse(readFileSync('docs/sn3-live-check.json','utf8'))
  for (const [v,status] of [[600,'confirmed'], [509,'conflict'], [601,'conflict'], [602,'conflict'], [603,'incomplete']]) {
    const {request,log} = service((name,id,body) => {
      if (name === 'onfinality' && id === 5) body.result.specVersion = v
    },input)
    const fresh = await compareArchives(input,{request})
    assert.equal(fresh.status, status)
    assert.equal(fresh.peers.archive.status, 'confirmed')
    assert.equal(fresh.peers.onfinality.status, status)
    if (v === 600) {
      assert.equal(log.length,20)
      for (const {method,params,op,args} of log) {
        assert.equal(method,op)
        assert.deepEqual(params,args)
      }
      for (const [name,peer] of Object.entries(fresh.peers)) {
        for (const key of ['before','after','requests','parent_hash','status'])
          assert.deepEqual(peer[key],cli.peers[name][key])
      }
    }
  }
})
