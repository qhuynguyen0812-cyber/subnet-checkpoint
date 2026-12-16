import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { capture, plan } from './docs/capture.mjs'
import { parseTicket, replay } from './docs/replay.mjs'
import { endpoints } from './docs/live.mjs'

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const sample = parseTicket(readFileSync('docs/sn46-ticket.json','utf8'))
const spec = sample.observation

// Replies come from a real recording or Python fixtures. No network access.
function fixture(ticket, alter = () => {}) {
  const rows = structuredClone(ticket.responses)
  const calls = []
  async function request(url, options) {
    const service = Object.keys(endpoints).find(k => endpoints[k] === url)
    const {id, method, params} = JSON.parse(options.body)
    calls.push([service, method])
    const [m, p, value] = rows[service].shift()
    assert.deepEqual([method, params], [m, p])
    assert.equal(id, calls.length)
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.referrerPolicy, 'no-referrer')
    assert.equal(options.method, 'POST')
    const reply = {jsonrpc:'2.0', id, result:value}
    alter(reply, method, service, rows)
    return new Response(JSON.stringify(reply))
  }
  return {request, calls, rows}
}

function pythonReplay(text) {
  return execFileSync(python, ['-c', [
    'import sys, json, ticket',
    't = json.load(sys.stdin, object_pairs_hook=ticket.unique_object)',
    'assert ticket.replay_pinned(t)[0] == t["observation"]',
    'print(ticket.render(t))'
  ].join('\n')], {encoding:'utf8',input:text})
}

test('capture reconstructs the complete 501-block investigation with fixed destinations', async () => {
  const f = fixture(sample, (reply, method) => {
    if (method === 'chain_getHeader') reply.result.digest = {logs:['unneeded']}
    if (method === 'state_getRuntimeVersion') reply.result.apis = ['unneeded']
    if (method === 'state_queryStorageAt') reply.result[0].extra = 'unneeded'
  })
  const seen = []
  const result = await capture({...spec, url:'https://example.invalid'}, {
    request: f.request, progress:s=>seen.push(s.count)
  })
  assert.deepEqual(result.ticket, sample)
  assert.equal(result.text.includes('unneeded'),false)
  assert.deepEqual(seen,Array.from({length:62},(_,i)=>i+1))
  assert.deepEqual(f.rows,{archive:[],onfinality:[]})
  assert.match(pythonReplay(result.text), /9650157/)
})

const cases = execFileSync(python, ['-c', `
import json
from test_locate_change import FIELD, chain_rpc
from ticket import capture
for field, values in [
    (FIELD, ['0x01','0x00','0x01']),
    ('Tempo',[None, '0x0000']),
    ('WeightsSetRateLimit',['0x0100000000000000','0xffffffffffffffff']),
    (FIELD, ['0x00','0x01','0x00','0x00','0x01','0x00','0x01'])
]:
    print(json.dumps(capture(46,field,10,9+len(values),chain_rpc(values,field))))
`], {encoding:'utf8'}).trim().split(/\r?\n/).map(parseTicket)

for (const [i, label] of ['equal endpoints with a hidden change','absent vs zero','u64 maximum','multiple toggles'].entries()) {
  test('round trip through Python, browser, Python / ' + label, async () => {
    const source = cases[i]
    const f = fixture(source)
    const {ticket, text} = await capture(source.observation, f)
    assert.deepEqual(ticket, source)
    const rendered = pythonReplay(text)
    if (!i) {
      assert.match(rendered, /Inconclusive/)
      assert.equal(f.calls.length,9)
      assert.ok(f.calls.every(([provider])=>provider==='archive'))
    } else assert.match(rendered, /One change located/)
    if (i===2) assert.match(rendered,/18446744073709551615/)
  })
}

test('bounds and setting validated before network access', async () => {
  assert.equal(plan({...spec,range:[0,65536]}).maximum,83)
  const f = fixture(sample)
  for (const bad of [{range:[0,65537]}, {range:[0,0]}, {range:[-1,1]}, {range:[true,2]},
    {range:[0,1,2]}, {range:[3,2]}, {netuid:65536}, {netuid:NaN}, {netuid:1.1},
    {field:'NetworksAdded'}, {range:[1,2**53]}]) await assert.rejects(capture({...spec,...bad},f))
  assert.equal(f.calls.length,0)
})

for (const [label, mutate, pattern] of [
  ['wrong response ID', r=>r.id++, /confirm/],
  ['RPC error', r=>r.error={message:'private'}, /confirm/],
  ['wrong network', r=>r.result='wrong', /genesis/],
  ['unknown runtime', (r,m)=>{if(m==='state_getRuntimeVersion')r.result.specVersion=999}, /runtime/],
  ['wrong ancestor', (r,m,p,rows)=>{
    if (p==='onfinality' && !rows[p].length) r.result.parentHash='0x'+'a'.repeat(64)
  }, /parent link/],
  ['disagreement', (r,m,p)=>{
    if(p==='onfinality' && m==='state_queryStorageAt') r.result[0].changes[1][1]='0xffff'
  }, /disagreement/],
  ['oversized body', r=>r.unused='x'.repeat(131072), /usable reply/]
]) test('no download on ' + label, async () => {
  await assert.rejects(capture(spec,fixture(sample,mutate)),pattern)
})

test('late replies after cancellation are discarded', async () => {
  const control = new AbortController()
  const f = fixture(sample, () => control.abort())
  await assert.rejects(capture(spec,{...f,signal:control.signal}),{name:'AbortError'})
  assert.equal(f.calls.length,1)
})

test('a duplicate envelope key stops capture', async () => {
  await assert.rejects(capture(spec,{request:async()=>new Response('{"id":2,"id":1}')}), /usable reply/)
})

test('Python replays the browser recording and agrees with the full search', () => {
  const text = readFileSync('docs/sn46-browser.json','utf8')
  const saved = parseTicket(text)
  const {result, counts} = replay(saved)
  const full = replay(sample).result
  assert.deepEqual(result.before, full.before)
  assert.deepEqual(result.after, full.after)
  assert.deepEqual(result.child_parent_hashes, full.child_parent_hashes)
  assert.equal(counts.archive + counts.onfinality, 35)
  assert.match(pythonReplay(text), /9650157/)
})
