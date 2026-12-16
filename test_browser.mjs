// Run from the repository root with Node 22+ and Python 3.10+.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { parseTicket, replay, LIMIT, matchesPublishedCall, storageKeys, decodeState } from './docs/replay.mjs'

const text = readFileSync('docs/sn46-ticket.json', 'utf8')
const saved = JSON.parse(text)
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
test('real Finney capture reproduces every probe and both provider queues', () => {
  const {result, steps, counts} = replay(parseTicket(text))
  assert.deepEqual(result, JSON.parse(readFileSync('docs/sn46-search.json','utf8')))
  assert.deepEqual(counts, {archive: 49, onfinality: 13})
  assert.equal(steps.length, 10)
  assert.equal(steps.at(-1).right.height, 9650157)
  for (const [i, {left, right}] of steps.entries()) {
    assert.notEqual(left.raw, right.raw)
    if (i) assert.ok(right.height - left.height < steps[i-1].right.height - steps[i-1].left.height)
  }
})

test('preserve Python outcomes across edge cases and all three settings', () => {
  const cases = execFileSync(python, ['-c', `
from test_locate_change import FIELD, chain_rpc
from ticket import capture, replay
import json
for field,values in [
    (FIELD,['0x01','0x00','0x01']),
    (FIELD,['0x01','0x00','0x01','0x00','0x01','0x01','0x00']),
    ('Tempo',[None,'0x0000']),
    ('WeightsSetRateLimit',['0x0000000000000000','0xffffffffffffffff'])]:
    t=capture(46,field,10,9+len(values),chain_rpc(values,field))
    assert replay(t)==t['observation']
    print(json.dumps(t))
`], {encoding:'utf8'}).trim().split(/\r?\n/).map(line=>replay(parseTicket(line)))
  assert.equal(cases[0].result.status, 'equal_endpoints')
  assert.equal(cases[0].counts.onfinality, 0)
  assert.equal(cases[1].result.status, 'located')
  assert.equal(cases[2].result.before.value, null)
  assert.equal(cases[2].result.after.value, 0)
  assert.equal(cases[3].result.after.value, 18446744073709551615n)
})

for (const [name, change, message] of [
  ['wrong network', t => t.responses.archive[0][2] = '0x' + '0'.repeat(64), /genesis/],
  ['bad header link', t => t.responses.onfinality.at(-1)[2].parentHash = 'x', /parent/],
  ['wrong method', t => t.responses.archive[1][0] = 'other', /request/],
  ['false substituted for height 0', t => t.responses.archive[0][1] = [false], /request/],
  ['incomplete archive', t => t.responses.archive.pop(), /request/],
  ['extra response', t => t.responses.onfinality.push(t.responses.onfinality[0]), /unused/],
  ['edited summary', t => t.observation.after.value = true, /outcome/],
  ['edited midpoint', t => t.observation.archive_probes[3].height++, /outcome/],
  ['unknown runtime', t => t.responses.archive[4][2].specVersion = 503, /runtime/],
  ['duplicate key', t => {const c=t.responses.archive[5][2][0].changes;c[3]=c[0]}, /duplicate/],
  ['invalid bool', t => t.responses.archive[5][2][0].changes[3][1]='0x02', /boolean/],
  ['unexpected bytes', t => t.responses.archive[5][2][0].changes[1][1]='0x00', /SCALE/],
  ['different tempo at second provider', t => t.responses.onfinality.at(-2)[2][0].changes[1][1]='0xffff', /disagreement/],
  ['finality below request', t => t.responses.archive[2][2].number='0x1', /finality/],
  ['injected subnet', t=>t.observation.netuid='<tag>', /Invalid subnet/]
]) test('rejects ' + name, () => {
  const modified=structuredClone(saved)
  change(modified)
  assert.throws(()=>replay(parseTicket(JSON.stringify(modified))), message)
})

test('bounded reader rejects duplicate keys, non-integers, truncation and excess input', () => {
  for (const s of ['{"a":true,"\\u0061":false}', '1.25', '[0,]', '1e6', '[]x', '[1', text.slice(0,-4),
    '1'.repeat(LIMIT+1), '['.repeat(35)+']'.repeat(35)]) assert.throws(()=>parseTicket(s))
})

const change = JSON.parse(readFileSync('docs/sn46-call.json','utf8'))
const observed = replay(parseTicket(text)).result
test('the separate event record matches the parent and child of the example', () => {
  assert.equal(matchesPublishedCall(observed, change), true)
  assert.deepEqual([change.extrinsic_index,change.event_index,change.success_event_index],[12,199,202])
})
test('unrelated or inconclusive tickets must not display the example call', () => {
  for (const patch of [{status:'equal_endpoints'}, {netuid:1}, {field:'Tempo'},
    {before:{...observed.before,hash:observed.after.hash}}, {after:{...observed.after,value:true}}]) {
    assert.equal(matchesPublishedCall({...observed,...patch},change), false)
  }
})
test('event display requires the right network, block, operation and event arguments', () => {
  for (const patch of [{block_hash:'other'}, {genesis:'other'}, {height:1}, {function:'other'},
    {args:{netuid:46,enabled:true}}, {event_values:[46,true]}, {providers:['archive']}]) {
    assert.equal(matchesPublishedCall(observed,{...change,...patch}),false)
  }
})
test('hide missing records and impossible execution positions', () => {
  assert.equal(matchesPublishedCall(observed,undefined),false)
  for (const patch of [{event_index:-1},{success_event_index:198},{extrinsic_index:18},
    {event_index:199.5},{success_event_index:222}]) {
    assert.equal(matchesPublishedCall(observed,{...change,...patch}),false)
  }
})

test('runtime 507 matches the scale metadata audit on both subnet samples', () => {
  const records = JSON.parse(readFileSync('layout-507.json', 'utf8'))
  for (const {runtime, block, fields, netuid} of records) {
    const version = {specName:runtime[0], specVersion:runtime[1]}
    const keys = storageKeys(netuid)
    const rows = Object.values(fields)
    assert.deepEqual(keys, rows.map(r => r.key))
    const changes = rows.map(r => [r.key, r.raw]).reverse()
    const state = decodeState(version, [{block, changes}], keys, block)
    assert.equal(state.runtime, 507)
    assert.deepEqual(state.values.map(v => typeof v === 'bigint' ? Number(v) : v),
      rows.map(r => r.decoded))
    assert.throws(() => decodeState({...version, specVersion:508}, [{block, changes}], keys, block),
      /Unrecognized runtime/)
  }
})

const proxyChange = JSON.parse(readFileSync('docs/sn120-call.json', 'utf8'))
const proxyTicket = parseTicket(readFileSync('docs/sn120-ticket.json', 'utf8'))
const other = replay(proxyTicket)
test('a second archive search locates the delegated disable across two runtimes', () => {
  assert.deepEqual(other.result.range, [9710000,9733746])
  assert.equal(other.result.archive_probes.length, 17)
  assert.equal(other.counts.archive + other.counts.onfinality, 80)
  assert.equal(other.result.after.height, 9715469)
  assert.equal(matchesPublishedCall(other.result,proxyChange),true)
  assert.equal(matchesPublishedCall(observed,proxyChange),false)
  assert.equal(matchesPublishedCall(other.result,change),false)
})
test('proxy evidence must include a successful inner dispatch in order', () => {
  const matches = proxy => matchesPublishedCall(other.result, {...proxyChange,proxy})
  for (const patch of [{result:'Err'}, {type:'Any'}, {event_index:191},
    {event_index:195}, {event_index:192.5}, {method:'Utility.batch'}]) {
    assert.equal(matches({...proxyChange.proxy,...patch}),false)
  }
  assert.equal(matches(undefined),false)
  const copy = structuredClone(proxyChange)
  delete copy.proxy
  assert.equal(matchesPublishedCall(other.result,copy),false)
  assert.equal(matchesPublishedCall(other.result,proxyChange),true)
  assert.equal(matchesPublishedCall(observed,{...change,proxy:proxyChange.proxy}),false)
})
test('reject an altered SN120 link and a different event source', () => {
  const copy=structuredClone(proxyTicket)
  copy.responses.onfinality.at(-1)[2].parentHash=null
  assert.throws(()=>replay(copy))
  for (const patch of [{height:9650157}, {block_hash:change.block_hash}, {parent_hash:change.parent_hash},
    {event_values:[46,false]}, {args:change.args}]) {
    assert.equal(matchesPublishedCall(other.result,{...proxyChange,...patch}),false)
  }
})
