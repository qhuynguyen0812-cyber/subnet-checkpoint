import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {keys,blank,context,inputs,recordings,analyze,example,demonstration,open,snapshot,report,reply} from './ui/logic.mjs'
import {scene} from './ui/drawing.mjs'

const text = p => readFileSync(new URL('./docs/'+p+'.json',import.meta.url),'utf8')
const files = [['sn46-ticket','sn46'],['sn3-ticket','sn3'],['sn46-upgrade-601','upgrade']].map(([f,k])=>({
  ticket:text(f),runtime:text('btcli/'+k+'-runtime')
}))
const blocks=recordings(files)
const basic='{"commit_reveal_weights_enabled":false,"weights_rate_limit":100,"tempo":360}'
const id3='{"name":"tempo","value":360,"netuid":3}'
const result=c=>analyze(c.input,c.ctx,c.blocks)
const go=c=>{const d=demonstration(c,result(c));if(d)c.ctx=d.ctx;return result(c)}
const sample=i=>example(i,blocks)
const ref=JSON.parse(text('btcli/ambiguity'))

test('All 108 reference decisions match the Python experiment',()=>{
  let total=0
  for(const x of ref.cases){
    const c=open([JSON.stringify(x.simulated_report)],blocks)
    const a=result(c)
    assert.deepEqual(a.hits.map(b=>({netuid:b.netuid,height:b.height,hash:b.hash})),x.matches)
    total+=a.rows.length
  }
  assert.equal(total,108)
})
for(const [i,steps] of [[0,[[4,'missing'],[3,'missing'],[1,'consistent']]],[1,[[0,'conflict'],[2,'missing'],[1,'partial']]],[2,[[3,'missing'],[1,'consistent']]],[3,[[0,'none']]]]){
 test('Walk example '+(i+1)+' and replay every decision',()=>{
  const c=sample(i)
  for(const [n,s]of steps){
    const a=result(c)
    assert.equal(a.hits.length,n);assert.equal(a.status,s)
    const reopened=open([snapshot(c)],blocks)
    assert.deepEqual(result(reopened),a)
    assert.equal(report(c,a),report(reopened,result(reopened)))
    assert.equal(reopened.sample,true)
    assert.match(reply(c,a),/Simulated/)
    const visual=scene(a.rows)
    assert.equal((visual.match(/<use href="#hit"/g)||[]).length,n)
    assert.equal((visual.match(/role="button"/g)||[]).length,6)
    go(c)
  }
  assert.equal(demonstration(c,result(c)),null)
 })
}
test('A supplied hash cannot override an inconsistent subnet or different network',()=>{
  const c=open([id3],blocks)
  c.ctx={subnet:'46',network:'Finney',hash:blocks[3].hash}
  assert.equal(result(c).status,'conflict')
  assert.equal(result(c).hits.length,0)
  c.ctx.subnet='3'
  c.ctx.network='Other'
  assert.equal(result(c).status,'network')
  assert.equal(result(c).hits.length,0)
  c.ctx.network='Finney'
  assert.equal(result(c).status,'partial')
  c.ctx.hash=blocks[1].hash
  assert.equal(result(c).status,'none')
})
test('A single candidate with missing context cannot become a complete match',()=>{
  const c=open([basic],blocks)
  c.ctx={...blank(),hash:blocks[1].hash}
  const a=result(c)
  assert.equal(a.hits.length,1);assert.equal(a.status,'missing')
  assert.deepEqual(a.missing,['network','subnet ID'])
  assert.match(reply(c,a),/network and subnet ID/)
})
test('All input permutations of a custom pair replay the same case',()=>{
  const {ticket:t,runtime:r}=files[0]
  for(const source of [[basic,t,r],[basic,r,t],[r,t,basic],[r,basic,t],[t,basic,r],[t,r,basic]]){
    const c=open(source,blocks),a=result(c)
    assert.equal(c.sample,false);assert.equal(a.rows.length,2);assert.equal(a.hits.length,1)
    assert.equal(a.hits[0].height,9650157)
    assert.deepEqual(result(open([snapshot(c)],blocks)),a)
    assert.equal((scene(a.rows).match(/role="button"/g)||[]).length,2)
    assert.match(report(c,a),/9?650157/)
  }
})
test('Deny a verdict supplied in a snapshot and recompute after a report change',()=>{
  const doc=JSON.parse(snapshot(sample(0)))
  assert.throws(()=>open([JSON.stringify({...doc,status:'consistent'})],blocks))
  doc.report='{"weights_rate_limit":101}'
  assert.equal(result(open([JSON.stringify(doc)],blocks)).hits.length,0)
})
test('A supplied pair is always checked again on restore',()=>{
  const c=open([basic,files[0].ticket,files[0].runtime],blocks)
  const doc=JSON.parse(snapshot(c))
  doc.attachments.runtime=files[1].runtime
  assert.throws(()=>open([JSON.stringify(doc)],blocks))
  doc.attachments={ticket:files[0].ticket}
  assert.throws(()=>open([JSON.stringify(doc)],blocks))
})
test('Preserve subnet 0 and uint64 exactly across imports and notes',()=>{
  const raw='{"name":"weights_rate_limit","value":18446744073709551615,"netuid":0}'
  const c=open([raw],blocks)
  assert.equal(c.input.netuid,0)
  assert.equal(result(c).sid,'0')
  assert.equal(c.input.values[keys[1]],'18446744073709551615')
  assert.equal(open([snapshot(c)],blocks).input.raw,c.input.raw)
  assert.match(report(c,result(c)),/18446744073709551615/)
  assert.throws(()=>inputs(raw.replace('615','616')))
})
test('Do not retain irrelevant fields or normalized displays',()=>{
  const raw='[{"hyperparameter":"tempo","value":360,"normalized_value":0.02,"doc":"omit-me"},{"hyperparameter":"rho","value":98}]'
  const c=open([raw],blocks)
  assert.deepEqual(c.input,inputs('{"tempo":360}'))
  assert.doesNotMatch(snapshot(c),/omit-me|rho|normalized/)
  assert.match(reply(c,result(c)),/Other settings were not compared/)
})
test('Reject invalid context including oversized subnets, extra fields and bad hash references',()=>{
 for(const key of ['-1','65536','x','3.0','0003',false,3,null]){
   assert.throws(()=>context({...blank(),subnet:key}))
 }
 assert.equal(context({...blank(),subnet:'65535'}).subnet,'65535')
 assert.equal(context({...blank(),hash:'0x'+'A'.repeat(64)}).hash,'0x'+'a'.repeat(64))
 for(const x of [{hash:'0x22'},{hash:'0x'+'Z'.repeat(64)},{network:'Testnet'},{note:'extra'}])assert.throws(()=>context({...blank(),...x}))
})
test('Reject ambiguous, oversized and unsupported file sets',()=>{
 const {ticket:t,runtime:r}=files[0]
 for(const x of [[],[''],['{'],[basic,basic],[t,t,r],[r],[basic,t],[basic,r],[basic,r,t,t],[' '.repeat(1048577)],
   ['{"tempo":1,"tempo":2}'],['{"tempo":0.0}'],['{"tempo":false}'],['{"tempo":360,"network":"test"}'],['{"other":9}'],[t,r],[basic,t,files[1].runtime]])assert.throws(()=>open(x,blocks))
})
test('Only the sampled pair with the right raw settings survives the exact hash',()=>{
 for(const block of blocks){
  const data=Object.fromEntries(keys.map(k=>[k,block.fields[k].effective]))
  const c=open([JSON.stringify(data)],blocks)
  c.ctx={network:'Finney',subnet:String(block.netuid),hash:block.hash}
  const a=result(c)
  assert.deepEqual(a.hits.map(b=>b.id),[block.id]);assert.equal(a.status,'consistent')
  assert.equal(a.hits[0].storage,block.storage)
  assert.match(report(c,a),/cannot authenticate/)
  data.tempo++
  c.input=inputs(JSON.stringify(data))
  assert.equal(result(c).status,'none')
 }
})
test('Imported reports never receive sample autofill',()=>{
 const c=open([basic],blocks),d=open([snapshot(c)],blocks)
 assert.equal(d.sample,false)
 for(const v of [c,d])assert.equal(demonstration(v,result(v)),null)
})

import {trail,pendingFields,pairSummary,safeError} from './ui/logic.mjs'
test('A decision trail explains each narrowing in order',()=>{
 const c=sample(0)
 go(c);go(c)
 const a=result(c)
 assert.deepEqual(trail(a).map(s=>[s.from,s.count]),[[6,6],[6,4],[4,3],[3,1]])
 assert.deepEqual(pendingFields(a),[])
 const md=report(c,a)
 assert.match(md,/## Decision trail/)
 assert.match(md,/3 → 1/)
 assert.match(md,/Missing context · none/)
 assert.match(md,/Unreported settings · none/)
 assert.equal(reply(c,a).split(c.ctx.hash).length,2)
 assert.doesNotMatch(reply(c,a),/Could you share/)
})
test('Never ask for a supplied hash or network when one detail is missing',()=>{
 const c=open([basic],blocks)
 c.ctx={network:'Finney',hash:blocks[1].hash,subnet:''}
 let a=result(c)
 assert.equal(a.status,'missing')
 assert.match(reply(c,a),/share the subnet ID from/)
 assert.doesNotMatch(reply(c,a),/share the .*hash/)
 c.ctx.network='';c.ctx.subnet='46'
 a=result(c)
 assert.match(reply(c,a),/share the network from/)
 c.ctx={network:'Finney',hash:'0x'+'a'.repeat(64),subnet:'46'}
 a=result(c)
 assert.match(reply(c,a),/outside/)
 assert.doesNotMatch(reply(c,a),/Could you share/)
 assert.equal(trail(a).at(-1).count,0)
})
test('Partial reports distinguish unreported fields from stored values',()=>{
 const c=sample(1)
 go(c);go(c)
 const a=result(c),note=report(c,a)
 assert.deepEqual(pendingFields(a),['commit/reveal','weight update limit'])
 assert.match(reply(c,a),/partial comparison/)
 assert.match(reply(c,a),/include the raw commit\/reveal and weight update limit/)
 assert.doesNotMatch(reply(c,a),/share the/)
 assert.match(note,/weights_rate_limit=100 \(unreported\)/)
 assert.doesNotMatch(note,/tempo=360 \(unreported\)/)
})
test('Inspecting either block gives the same chronological change',()=>{
 for(let i=0;i<6;i+=2)assert.equal(pairSummary(blocks[i],blocks[i+1]),pairSummary(blocks[i+1],blocks[i]))
 assert.match(pairSummary(blocks[0],blocks[1]),/from On to Off/)
 assert.match(pairSummary(blocks[4],blocks[5]),/v600 to v601/)
 assert.match(pairSummary(blocks[5],blocks[4]),/stayed the same/)
})
test('Context conflicts take priority over matching raw values',()=>{
 const c=sample(1)
 assert.match(trail(result(c))[0].label,/conflicts/)
 assert.equal(trail(result(c)).length,1)
 assert.doesNotMatch(reply(c,result(c)),/fit the supplied/)
 c.ctx={network:'Other',subnet:'3',hash:''}
 assert.match(trail(result(c))[0].label,/network/)
 assert.equal(trail(result(c))[0].count,0)
 c.ctx.network='Finney'
 c.blocks=c.blocks.slice(2,4).map(b=>({...b,review:true}))
 const a=result(c)
 assert.equal(a.status,'review')
 assert.equal(trail(a)[0].count,0)
 assert.match(reply(c,a),/held the pair/)
})
test('Decision trail agrees with independent field, subnet, network and hash filters',()=>{
 let count=0
 for (const raw of [basic,id3,'{"tempo":360}','{"weights_rate_limit":101}','{"commit_reveal_weights_enabled":true}']){
  const c=open([raw],blocks)
  for (const network of ['','Finney','Other'])for (const subnet of ['','0','3','46','65535'])for(const hash of ['',...blocks.map(b=>b.hash),'0x'+'a'.repeat(64)]){
   c.ctx={network,subnet,hash}
   const a=result(c),steps=trail(a)
   const expected=blocks.filter(r=>network!=='Other' && (!hash||r.hash===hash) &&
    (!subnet||Number(subnet)===r.netuid) && (c.input.netuid===null||r.netuid===c.input.netuid) &&
    Object.keys(c.input.values).every(k=>(r.fields[k].effective===false?'Off':r.fields[k].effective===true?'On':String(r.fields[k].effective))===c.input.values[k]))
   assert.deepEqual(a.hits.map(x=>x.id),expected.map(x=>x.id))
   assert.equal(steps.at(-1).count,expected.length)
   assert.ok(steps.every((s,i)=>s.count<=s.from && (!i||s.from===steps[i-1].count)))
   assert.doesNotMatch(report(c,a),/undefined|\[object Object\]/)
   count++
  }
 }
 assert.equal(count,600)
})
test('Safe error text drops markup and arbitrary file fragments',()=>{
 assert.doesNotMatch(safeError(Error('bad<script>data</script>')),/script|data/)
 assert.doesNotMatch(safeError(Error('{"name":"test"}')),/test/)
 assert.match(safeError(Error('Missing field.')),/Missing field/)
})
