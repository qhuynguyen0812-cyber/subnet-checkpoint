import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {analyze,demonstration,open,pairSummary,reply,report,snapshot,upgradeExample,trail} from './ui/logic.mjs'
import {replay,parseTicket,adjacentPair} from './docs/replay.mjs'
import {brief} from './docs/brief.mjs'

const read=name=>readFileSync(new URL('./docs/'+name+'.json',import.meta.url),'utf8')
const fixture=read('sn46-case-602')
const ticket=read('sn46-upgrade-602')
const runtime=read('btcli/upgrade602-runtime')
const observed=c=>analyze(c.input,c.ctx,c.blocks)
const example=()=>upgradeExample(fixture,[])
const expectedHash='0x0c31d458f86debfcea5130b3c81b5b6a863f267d5a4c63c16ae4ec724c8d5ad3'

test('Replay the actual v602 transition without inferring a settings change',()=>{
  const data=replay(parseTicket(ticket))
  assert.deepEqual([...data.versions.values()],[601,602])
  assert.equal(adjacentPair(data.result).relation,'equal_adjacent')
  assert.equal(brief(data).state,'matching')
  assert.match(brief(data).text,/601 → 602/)
  const c=example(), a=observed(c)
  assert.deepEqual(a.hits.map(b=>b.height),[9781143,9781144])
  assert.deepEqual(a.missing,['block hash'])
  assert.equal(a.status,'missing')
  assert.match(pairSummary(...a.rows),/All three runtime settings stayed the same/)
  assert.match(reply(c,a),/v601 to v602/)
  assert.match(report(c,a),/Simulated BTCLI/)
  for(const b of a.rows) {
    const f=b.fields.weights_rate_limit
    assert.equal(f.effective,100)
    assert.equal(f.stored,null)
    assert.equal(f.relation,'absent')
  }
})

test('Guided hash filters by identity, even when all three values match',()=>{
  const c=example()
  c.ctx=demonstration(c,observed(c)).ctx
  assert.equal(c.ctx.hash,expectedHash)
  const a=observed(c)
  assert.equal(a.status,'consistent')
  assert.equal(a.hits[0].height,9781144)
  assert.equal(a.rows[0].exclude,'hash')
  assert.deepEqual(trail(a).map(t=>t.count),[2,2,2,1])
  assert.equal(demonstration(c,a),null)
  assert.match(report(c,a),/9,781,144/)
})

test('Import and save regenerate the decision with both exact attachments',()=>{
  const c=example()
  assert.equal(Object.getPrototypeOf(c.files),null)
  assert.deepEqual({...c.files},{ticket,runtime})
  c.ctx.hash=expectedHash
  const reopened=open([snapshot(c)],[])
  assert.deepEqual(observed(c),observed(reopened))
  assert.equal(reopened.id,null)
  assert.ok(reopened.sample)
  assert.equal(demonstration(reopened,observed(reopened)),null)
  reopened.ctx.network='Other'
  assert.equal(observed(reopened).status,'network')
  assert.doesNotMatch(reply(reopened,observed(reopened)),/v601 to v602/)
})

test('A local three-file import gets no sample context or autofill',()=>{
  const c=open([runtime,example().input.raw,ticket],[])
  assert.equal(c.sample,false)
  assert.equal(demonstration(c,observed(c)),null)
  assert.deepEqual(observed(c).missing,['network','subnet ID','block hash'])
  assert.equal(observed(c).hits.length,2)
  c.ctx.hash='0x'+'0'.repeat(64)
  assert.equal(observed(c).hits.length,0)
})

for(const [label,mutate] of [
  ['future version',t=>{t.responses.archive[7][2].specVersion=603}],
  ['text version',t=>{t.responses.archive[7][2].specVersion='602'}],
  ['other chain spec',t=>{t.responses.archive[7][2].specName='another'}],
  ['changed summary',t=>{t.observation.archive_probes[1].value=true}]
]) test('Malformed v602 saved case refuses '+label,()=>{
  const doc=JSON.parse(fixture)
  const t=JSON.parse(doc.attachments.ticket)
  mutate(t)
  doc.attachments.ticket=JSON.stringify(t)
  assert.throws(()=>open([JSON.stringify(doc)],[]))
})

test('Never mix one upgrade with a V3 capture from the other',()=>{
  const doc=JSON.parse(fixture)
  doc.attachments.runtime=read('btcli/upgrade-runtime')
  assert.throws(()=>open([JSON.stringify(doc)],[]))
  assert.throws(()=>upgradeExample(snapshot(open([ticket,runtime,example().input.raw],[])),[]))
})

import {importReport} from './ui/logic.mjs'
test('Upgrade opt-in uses independent evidence without simulating sender context',()=>{
  const raw=example().input.raw
  const c=importReport([raw],[],'upgrade602',fixture)
  assert.equal(c.sample,false)
  assert.equal(c.id,null)
  assert.deepEqual(c.ctx,{network:'',subnet:'',hash:''})
  assert.equal(observed(c).hits.length,2)
  assert.equal(demonstration(c,observed(c)),null)
  const saved=open([snapshot(c)],[])
  assert.deepEqual(observed(saved),observed(c))
  assert.match(reply(saved,observed(saved)),/network, subnet ID, and block hash/)
  assert.doesNotMatch(reply(saved,observed(saved)),/Simulated/)
})
test('Ordinary reports retain their own subnet and a mismatch never borrows SN46',()=>{
  const c=importReport(['{"netuid":3,"name":"tempo","value":360}'],[],'upgrade602',fixture)
  assert.equal(c.input.netuid,3)
  assert.equal(observed(c).status,'none')
  assert.deepEqual(observed(c).hits,[])
})
test('Automatic never replaces attached data and upgrade mode refuses bundles',()=>{
  for(const f of [[fixture],[ticket],[runtime],[example().input.raw,ticket,runtime]])
    assert.throws(()=>importReport(f,[],'upgrade602',fixture))
  assert.throws(()=>importReport([example().input.raw],[],'bad',fixture))
  assert.deepEqual(importReport([fixture],[],'standard',null),open([fixture],[]))
  assert.equal(importReport([example().input.raw,ticket,runtime],[],'standard',null).sample,false)
})
