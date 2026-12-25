import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {recordings,blank,analyze,inputs,nextChecks,checkNote,report,snapshot,open,keys,demonstration} from './ui/logic.mjs'
import {trial,replayStudy,studyExport,checkPanel,studyView} from './ui/study.mjs'

const fixture=p=>readFileSync(new URL('./docs/'+p+'.json',import.meta.url),'utf8')
const library=recordings([['sn46-ticket','sn46'],['sn3-ticket','sn3'],['sn46-upgrade-601','upgrade']]
  .map(([ticket,k])=>({ticket:fixture(ticket),runtime:fixture('btcli/'+k+'-runtime')})))
const ref=JSON.parse(fixture('btcli/ambiguity'))
const modes=['tempo_only','three_values','tempo_with_id']
const here=(mode='three_values',index=1)=>trial(library,mode,index)
const result=(c,ctx={},blocks=c.blocks)=>analyze(c.input,{...blank(),...ctx},blocks)
const panel=a=>checkPanel(a,String)

test('Replay cell positions agree with all 108 independently recorded decisions',()=>{
  const grid=replayStudy(library)
  assert.deepEqual(grid.map(x=>x.mode),modes)
  let seen=0
  for(const {rows,totals,mode} of grid){
    const t=ref.totals[mode]
    assert.deepEqual(totals,[6,t.same_subnet_other_block,t.other_subnet,t.comparisons-t.matching])
    assert.equal(rows.length,6)
    for(const [i,r] of rows.entries()){
      const expect=ref.cases.find(c=>c.mode===mode&&c.source_hash===r.source.hash&&c.source_subnet===r.source.netuid)
      assert.deepEqual(JSON.parse(r.report),expect.simulated_report)
      assert.equal(r.matched,expect.matches.length)
      assert.deepEqual(r.cells,library.map((b,j)=>{
        if(!expect.matches.some(m=>m.netuid===b.netuid&&m.hash===b.hash))return 3
        return i===j?0:b.netuid===expect.source_subnet?1:2
      }))
      seen+=r.cells.length
    }
  }
  assert.equal(seen,108)
})

test('Every simulated report can be investigated without receiving a suggested answer',()=>{
  for(const m of modes)for(let i=0;i<6;i++){
    const c=here(m,i)
    const seen=result(c)
    assert.equal(c.sample,true)
    assert.equal(c.id,null)
    assert.deepEqual(c.ctx,blank())
    assert.equal(c.files,null)
    assert.equal(demonstration(c,seen),null)
    assert.equal(seen.status,'missing')
    assert.equal(seen.reported,m==='tempo_with_id'?library[i].netuid:null)
    assert.deepEqual(seen.fields,m==='three_values'?keys:['tempo'])
    assert.ok(!snapshot(c).includes(library[i].hash))
    const restored=open([snapshot(c)],library)
    assert.deepEqual(result(restored),seen)
    assert.equal(restored.sample,true)
    assert.equal(report(c,seen),report(restored,seen))
  }
})

test('Export is deterministic and contains only the fixed library, never a working case',()=>{
  const before=studyExport(library)
  const sample=here()
  sample.ctx={network:'Finney',subnet:'4157',hash:'0x'+'d'.repeat(64)}
  sample.input=inputs('{"tempo":359}')
  assert.equal(studyExport(library),before)
  const doc=JSON.parse(before)
  assert.equal(doc.format,'subnet-checkpoint/replay-study-1')
  assert.equal(doc.recordings_authenticated,false)
  assert.equal(doc.reports_simulated,true)
  assert.equal(doc.network,'Finney')
  assert.equal(doc.results.length,3)
  for(const run of doc.results){
    const expected=ref.cases.filter(x=>x.mode===run.mode).map(({mode,counts,...r})=>r)
    assert.deepEqual(run.cases,expected)
    assert.equal(run.original,6)
    assert.equal(run.other_subnet,ref.totals[run.mode].other_subnet)
    assert.equal(run.same_subnet_other_block,ref.totals[run.mode].same_subnet_other_block)
    assert.equal(run.excluded,36-ref.totals[run.mode].matching)
  }
})

test('Refuse missing, repeated, inconsistent or unrecognized input for the exercise',()=>{
  assert.throws(()=>replayStudy(library.slice(1)))
  assert.throws(()=>studyExport([...library.slice(0,5),library[0]]))
  assert.throws(()=>replayStudy(library.map((b,i)=>i?b:{...b,review:true})))
  assert.throws(()=>here('tempo_only',-1))
  assert.throws(()=>here('tempo_only',6))
  assert.throws(()=>here('guess'))
})

test('Follow-up limits are independent, sorted and restricted to missing fields',()=>{
  const c=here(),a=result(c)
  assert.deepEqual(nextChecks(a).map(({field,counts,largest})=>[field,counts,largest]),
    [['hash',[1,1,1,1],1],['subnet',[3,1],3],['network',[4],4]])
  const narrowed=result(c,{network:'Finney',subnet:'46'})
  assert.deepEqual(nextChecks(narrowed).map(x=>x.field),['hash'])
  assert.equal(narrowed.hits.length,3)
  assert.equal(checkNote(narrowed).includes('Subnet ID'),false)
  assert.equal(checkNote(a).includes('at most 3 of 4'),true)
  assert.equal(panel(a).includes('At most 3 left'),true)
  assert.equal(report(c,a).split('## What to ask next').length,2)
  const r=result(here('tempo_with_id'))
  assert.equal(nextChecks(r).some(x=>x.field==='subnet'||x.field==='tempo'),false)
  assert.ok(nextChecks(r).some(x=>x.field==='weights_rate_limit'))
})

test('The suggested maximum equals the largest actual outcome after one answer',()=>{
  for(const m of modes)for(let i=0;i<6;i++){
    const c=here(m,i),a=result(c)
    for(const check of nextChecks(a)){
      const possible=new Set(a.hits.map(b=>check.field==='subnet'?String(b.netuid):
        check.field==='network'?'Finney':check.field==='hash'?b.hash:b.fields[check.field].effective))
      const sizes=[...possible].map(val=>{
        if(!keys.includes(check.field))return result(c,{[check.field]:val}).hits.length
        const merged=inputs(JSON.stringify({tempo:360,[check.field]:val}))
        return analyze(merged,{...blank(),subnet:a.sid},library).hits.length
      }).sort((x,y)=>y-x)
      assert.deepEqual(check.counts,sizes)
      assert.equal(check.largest,sizes[0])
      assert.equal(sizes.reduce((x,y)=>x+y,0),a.hits.length)
    }
  }
})

test('A negative result, conflict, review or unique block gets no narrowing forecast',()=>{
  const c=here(),id=here('tempo_with_id')
  for(const [status,a] of [
    ['none',result(c,{hash:'0x'+'f'.repeat(64)})],
    ['conflict',result(id,{subnet:'3'})],
    ['network',result(c,{network:'Other'})],
    ['review',result(c,{},library.map((b,i)=>i?b:{...b,review:true}))],
    ['missing',result(c,{hash:library[1].hash})],
    ['consistent',result(c,{hash:library[1].hash,network:'Finney',subnet:'46'})],
    ['partial',result(id,{hash:library[1].hash,network:'Finney'})]
  ]){
    assert.equal(a.status,status)
    assert.deepEqual(nextChecks(a),[])
    assert.equal(checkNote(a),'')
    assert.equal(panel(a),'')
  }
})

test('Hash ties are counted instead of treating a block reference as a subnet ID',()=>{
  const blocks=library.map((b,i)=>i===3?{...b,hash:library[1].hash}:b)
  const c=here(),a=result(c,{},blocks)
  assert.deepEqual(nextChecks(a).find(x=>x.field==='hash').counts,[2,1,1])
  const after=result(c,{hash:library[1].hash},blocks)
  assert.equal(after.hits.length,2)
  assert.deepEqual(nextChecks(after).map(x=>x.field),['subnet','network'])
})

test('Report B changes its candidates even though both report formats match four',()=>{
  const study=replayStudy(library)
  const cards=i=>study[i].rows[1].cells.flatMap((x,j)=>x===3?[]:[String.fromCharCode(65+j)])
  assert.deepEqual(cards(1),['B','D','E','F'])
  assert.deepEqual(cards(2),['A','B','E','F'])
  assert.deepEqual(study[1].totals,[6,6,8,16])
  assert.deepEqual(study[2].totals,[6,14,0,16])
})

test('Selected rows, legend and summaries include text alternatives for every symbol',()=>{
  const study=replayStudy(library)
  const btn=(act,html,ic,cls,attrs)=>'<button data-act="'+act+'" '+attrs+'>'+html+'</button>'
  for(let i=0;i<3;i++)for(let j=0;j<6;j++){
    const html=studyView(study,i,j,btn,()=> '')
    assert.equal((html.match(/data-act="origin"/g)||[]).length,6)
    assert.equal((html.match(/aria-pressed="true"/g)||[]).length,2)
    assert.ok(html.includes('aria-label="Report '+String.fromCharCode(65+j)))
    assert.ok(html.includes('<strong>'+study[i].rows[j].matched+'</strong> of 6 blocks fit'))
    assert.equal((html.match(/class="match-cell original"/g)||[]).length,8)
    assert.match(html,/Other subnet/)
    assert.match(html,/Same subnet, other block/)
  }
})
