import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {captureCommand} from './ui/handoff.mjs'
import {open, snapshot, report, analyze, trail, importReport} from './ui/logic.mjs'
import {LIMIT} from './docs/replay.mjs'

const sample=kind=>readFileSync(new URL('./docs/handoff-'+kind+'.json',import.meta.url),'utf8')
const ref=sample('height'), pinned=sample('original')
const doc=JSON.parse(pinned), hash=doc.context.hash
const base={mode:'report',netuid:'46',source:'height',height:'9781144',hash}
const view=c=>analyze(c.input,c.ctx,c.blocks)
const change=(key,value)=>JSON.stringify({...doc,[key]:value})
const context=over=>change('context',{...doc.context,...over})
const parse=text=>importReport([text],[],'standard',null)

test('Build exact commands using selected flags only',()=>{
  const args={...base,mode:'practice'}
  assert.equal(captureCommand(args),'python handoff.py capture 46 --example --height 9781144 -o case.json')
  assert.equal(captureCommand({...base,source:'latest',height:'word',hash:'not used'}),'python handoff.py capture 46 --report report.json --latest -o case.json')
  assert.equal(captureCommand({...base,source:'original',hash:'0x'+hash.slice(2).toUpperCase()}),'python handoff.py capture 46 --report report.json --original-hash '+hash+' -o case.json')
  for(const id of ['0','65535'])assert.ok(captureCommand({...base,netuid:id}).includes('capture '+id+' '))
  const edge=String(Number.MAX_SAFE_INTEGER)
  assert.ok(captureCommand({...base,height:edge}).includes('--height '+edge+' '))
})
test('Reject unrecognized options, unsafe integers, separators and invalid hashes',()=>{
  for(const v of ['',null,true,2,'4 6','x','46\n','+2','-2','1.0','01','５','1e2','5\t2','46 & echo test']){
    assert.throws(()=>captureCommand({...base,netuid:v}))
    assert.throws(()=>captureCommand({...base,height:v}))
    assert.throws(()=>captureCommand({...base,source:'original',hash:v}))
  }
  for(const x of [{netuid:'65536'},{height:'0'},{height:'9007199254740992'},{mode:'file'},{source:'none'}])
    assert.throws(()=>captureCommand({...base,...x}))
  for (const bad of [hash.slice(1),hash.slice(0,65),hash+'0',hash+'\n','0x'+'z'.repeat(64),hash+' -o second.json'])
    assert.throws(()=>captureCommand({...base,source:'original',hash:bad}))
})
for(const [kind,text,status,heights] of [
    ['height',ref,'missing',[9781143,9781144]],['original',pinned,'consistent',[9781144]]]){
  test(kind+' survives transfer without the built-in reference library',()=>{
    const c=parse(text),a=view(c),copy=parse(snapshot(c))
    assert.deepEqual(a.hits.map(x=>x.height),heights)
    assert.equal(a.status,status)
    assert.deepEqual(a.rows.map(x=>x.runtime),[601,602])
    assert.ok(a.rows.every(x=>x.storage===1))
    assert.equal(trail(a).at(-1).count,heights.length)
    assert.equal(c.sample,true)
    assert.equal(c.id,null)
    assert.deepEqual(view(copy),a)
    assert.deepEqual(c.files,copy.files)
    assert.match(report(c,a),/one recorded storage source/)
    assert.match(report(c,a),/two runtime sources/)
    assert.equal(report(c,a),report(copy,view(copy)))
    assert.throws(()=>importReport([text],[],'upgrade602',null))
    assert.throws(()=>open([text,text],[]))
  })
}
test('Recompute after changes to identity, network and supported values',()=>{
  const detail=JSON.stringify({netuid:3,name:'tempo',value:360})
  for(const [text,state,hits] of [
    [context({hash:'0x'+'0'.repeat(64)}),'none',0],
    [context({hash:'0x'+hash.slice(2).toUpperCase()}),'consistent',1],
    [context({network:'Other'}),'network',0],
    [context({network:''}),'missing',1],
    [context({subnet:'0'}),'none',0],
    [change('report',detail),'conflict',0],
    [JSON.stringify({...JSON.parse(ref),report:detail}),'none',0],
    [change('report','{"tempo":360}'),'partial',1],
    [change('report','{"tempo":361}'),'none',0],
    [change('report','{"weights_rate_limit":18446744073709551615}'),'none',0]]){
    const c=parse(text),a=view(c)
    assert.equal(a.status,state)
    assert.equal(a.hits.length,hits)
    assert.deepEqual(view(parse(snapshot(c))),a)
  }
})
test('Reject edited tickets and runtime disagreements before showing a match',()=>{
  const badTickets=[
    x=>x.observation.range[1]++,
    x=>x.observation.netuid=3,
    x=>x.responses.archive.pop(),
    x=>x.responses.onfinality.push(x.responses.archive[0]),
    x=>x.responses.archive[0][2]=hash]
  const badRuntimes=[
    x=>x.responses.archive[0][1][1]='0x0000',
    x=>x.responses.onfinality[0][2]+='00',
    x=>x.responses.onfinality.reverse(),
    x=>x.responses.archive[0][0]='unrelated']
  for(const [name,events]of [['ticket',badTickets],['runtime',badRuntimes]]){
    for(const mutate of events){
      const raw=JSON.parse(doc.attachments[name])
      mutate(raw)
      assert.throws(()=>parse(change('attachments',{...doc.attachments,[name]:JSON.stringify(raw)})))
    }
  }
})
test('Reject duplicate and extra keys at every layer including escaped spellings',()=>{
  for(const s of [pinned.replace('{','{"report":"old",'),change('verdict','passed'),change('simulated',1),
    context({subnet:'00'}),context({claim:true}),context({hash:'0x11'}),change('report',null),
    change('report','{"tempo":1,"\\u0074empo":360}'),change('report','null'),change('report','{"tempo":360.0}'),
    change('report','['.repeat(25)+'0'+']'.repeat(25)),...['runtime','ticket'].map(k=>
      change('attachments',{...doc.attachments,[k]:doc.attachments[k].replace('{','{"format":"old",')}))])
    assert.throws(()=>parse(s))
})
test('The input limit counts UTF-8 bytes and accepts a single leading BOM',()=>{
  const max=ref.padEnd(LIMIT-(Buffer.byteLength(ref)-ref.length),' ')
  assert.equal(Buffer.byteLength(max),LIMIT)
  assert.equal(view(parse(max)).status,'missing')
  assert.throws(()=>parse(max+' '))
  assert.equal(view(parse('\uFEFF'+ref)).status,'missing')
  const attached=Object.fromEntries(Object.entries(doc.attachments).map(([k,v])=>[k,'\uFEFF'+v]))
  assert.equal(view(parse(change('attachments',attached))).status,'consistent')
})
test('Saved values drop unknown report fields and retain exact uint64 values',()=>{
  const input='[{"hyperparameter":"weights_rate_limit","value":18446744073709551615,"doc":"not included","normalized_value":1.4}]'
  const out=snapshot(parse(change('report',input)))
  assert.doesNotMatch(out,/not included|normalized_value/)
  assert.equal(parse(out).input.raw,'{"weights_rate_limit":18446744073709551615}')
})
