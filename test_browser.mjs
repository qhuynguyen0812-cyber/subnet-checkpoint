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
    assert.throws(() => decodeState({...version, specVersion:603}, [{block, changes}], keys, block),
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

const currentCall = JSON.parse(readFileSync('docs/sn3-call.json', 'utf8'))
const currentTicket = parseTicket(readFileSync('docs/sn3-ticket.json', 'utf8'))
const currentSearch = replay(currentTicket)
for (const [runtime, height] of [[508,9740508], [509,9751551], [600,9767012], [601,9775392], [602,9782791]]) {
  test('runtime ' + runtime + ' agrees with single-key reads and the metadata decoder', () => {
    const rows = JSON.parse(readFileSync('layout-' + runtime + '.json', 'utf8'))
    assert.deepEqual(rows.map(r => r.netuid), [1, 46, 120])
    for (const r of rows) {
      const {block, netuid, fields} = r
      const version = {specName:r.runtime[0], specVersion:r.runtime[1]}
      const keys = storageKeys(netuid)
      assert.equal(r.height, height)
      assert.equal(r.metadata_version, 14)
      assert.equal(r.key_layout, 'Identity(NetUid(u16))')
      assert.deepEqual(keys, Object.values(fields).map(f => f.key))
      const changes = Object.values(fields).map(f => [f.key, f.raw]).reverse()
      const state = decodeState(version, [{block, changes}], keys, block)
      assert.equal(state.runtime, runtime)
      assert.deepEqual(state.values, Object.values(fields).map(f => f.decoded))
      assert.deepEqual(state.raw, Object.values(fields).map(f => f.raw))
    }
  })
}

test('an unchecked runtime or a foreign spec name stops decoding', () => {
  const [{block, netuid}] = JSON.parse(readFileSync('layout-600.json','utf8'))
  const wrong = [510, 599, 603, '600', '601', '602', null, true].map(specVersion => ({specName:'node-subtensor',specVersion}))
  wrong.push({specName:'other', specVersion:601})
  for (const version of wrong)
    assert.throws(() => decodeState(version, null, storageKeys(netuid), block), /Unrecognized runtime/)
})

test('the third recording spans three runtimes but both changed blocks use 600', () => {
  const {result, versions, counts} = currentSearch
  assert.deepEqual([...new Set(versions.values())].sort(), [508,509,600])
  assert.deepEqual([versions.get(result.before.hash), versions.get(result.after.hash)], [600,600])
  assert.deepEqual([result.before.height, result.after.height], [9765289,9765290])
  assert.equal(result.archive_probes.length, 17)
  assert.equal(versions.size, 17)
  assert.equal(counts.archive + counts.onfinality, 80)
  assert.equal(matchesPublishedCall(result, currentCall), true)
  assert.equal(matchesPublishedCall(result, proxyChange), false)
  assert.equal(matchesPublishedCall(other.result, currentCall), false)
})

test('an explicit null proxy type is distinct from Owner or an omitted argument', () => {
  const {result} = currentSearch
  const {proxy} = currentCall
  assert.equal(proxy.type, null)
  for (const patch of [{type:'Owner'}, {type:undefined}, {type:'Any'}, {result:'Err'},
    {event_index:346}, {event_index:350}, {event_index:346.5}]) {
    assert.equal(matchesPublishedCall(result,{...currentCall, proxy:{...proxy,...patch}}),false)
  }
  assert.equal(matchesPublishedCall(result,{...currentCall,proxy:undefined}),false)
  assert.equal(matchesPublishedCall(other.result,{...proxyChange,proxy:{...proxyChange.proxy,type:null}}),false)
})

test('two different runtimes at the same sampled block are a contradiction', () => {
  const t = structuredClone(currentTicket)
  const row = t.responses.archive.find(([m,args]) => m === 'state_getRuntimeVersion' && args[0] === t.observation.after.hash)
  row[2].specVersion = 509
  assert.throws(() => replay(t), /Two runtime versions/)
})

test('sample heights cannot share a block hash', () => {
  const t = structuredClone(currentTicket)
  const rows = t.responses.archive.filter(([m,args]) => m === 'chain_getBlockHash' && args[0] > 0)
  rows[1][2] = rows[0][2]
  assert.throws(() => replay(t), /different heights/)
})

test('an upgrade alone is inconclusive and an explicit zero is still different from absence', () => {
  const text = execFileSync(python, ['-c', [
    'from ticket import capture',
    'from test_runtimes import upgraded, FIELD',
    'import json',
    "for field,values in [(FIELD,['0x01','0x01']), (FIELD,[None,'0x00']), ('Tempo',[None,'0x0000']),",
    "                     ('WeightsSetRateLimit',[None,'0x0000000000000000'])]:",
    '    print(json.dumps(capture(46,field,10,11,upgraded(values,field))))'
  ].join('\n')], {encoding:'utf8'})
  const [same, ...changes] = text.trim().split(/\r?\n/).map(line => replay(parseTicket(line)))
  assert.equal(same.result.status, 'equal_endpoints')
  assert.equal(same.counts.onfinality, 0)
  for (const data of [same,...changes]) assert.deepEqual([...data.versions.values()], [509,600])
  for (const {result} of changes) {
    assert.equal(result.status, 'located')
    assert.equal(result.before.value, null)
    assert.equal(result.after.value, result.field === 'CommitRevealWeightsEnabled' ? false : 0)
  }
})
