import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {reviewQueue, shareReport, markdown, pairReason, checkCount} from './docs/review-queue.mjs'

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const cases = execFileSync(python, ['-B','-c',`
from test_compare_tickets import examples,sample,saved
from review_queue import review
from tempfile import TemporaryDirectory
from pathlib import Path
import json,itertools
def check(case,objects):
    with TemporaryDirectory() as d:
        paths = [Path(d)/str(n) for n in range(len(objects))]
        for obj, path in zip(objects,paths):
            path.write_text(json.dumps(obj),encoding="utf8")
        print(json.dumps([case, [p.read_text(encoding="utf8") for p in paths],review(paths)]))
for name,a,b,outcome in examples():
    check(name,[a,b])
vals=['0x0000','0x0100','0x0200','0x0300']
trio=[sample(vals,"Tempo"),sample(vals,"Tempo",end=11),sample(vals[:-1]+['0x0400'],"Tempo")]
for n,p in enumerate(itertools.permutations(trio)): check("conflict order "+str(n),p)
check("isolated conflict",[saved('sn46-ticket.json'),*trio,None,saved('sn46-browser.json')])
check("16 recordings",[sample(["0x%02x00"%i,"0x0100"],"Tempo") for i in range(16)])
check("unsigned exact",[sample(["0x0000000000000000","0xffffffffffffffff"],"WeightsSetRateLimit"),
                        sample(["0x0000000000000000","0xfeffffffffffffff"],"WeightsSetRateLimit")])
upgrade=saved("sn46-upgrade-601.json")
unsupported=saved("sn46-upgrade-601.json")
unsupported["responses"]["archive"][7][2]["specVersion"]=603
check("adjacent vs gapped",[sample(["0x01","0x01"]),sample(["0x01","0x00","0x01"])])
check("adjacent vs located",[saved("sn46-browser.json"),upgrade])
check("unsupported mixed",[upgrade,unsupported,None,upgrade,saved("sn46-browser.json")])
check("absence conflict",[sample([None,None],"Tempo"),sample(["0x0000","0x0000"],"Tempo")])
check("narrow",[sample(["0x00","0x00"]),sample(["0x01","0x01"],start=10)])
`],{encoding:'utf8',maxBuffer:2**23}).trim().split(/\r?\n/).map(line => JSON.parse(line))
const bytes = s => new TextEncoder().encode(s)
const from = name => readFileSync('docs/sn'+name+'.json')
const real = ['46-ticket','120-ticket','46-browser','3-ticket'].map(from)
for (const [label,inputs,expected] of cases) {
  test('Queue agrees with Python / ' + label, () => {
    const r=reviewQueue(inputs.map(bytes))
    assert.deepEqual(r,expected)
    const s=shareReport(r,'local')
    const note=markdown(s)
    assert.match(note,/Offline replay/)
    assert.doesNotMatch(note+JSON.stringify(s),/0x|responses|probes|parent_hash|private-tag|"raw"|archive_probes|call_data/)
    if (label.startsWith('conflict order')) {
      assert.deepEqual(s.suggestions,[])
      assert.equal(s.pairs.filter(p=>p.withheld).length,2)
      assert.equal(r.actions.check_disagreement,2)
      assert.match(note,/setting at 13/)
      assert.doesNotMatch(note,/Inspect together/)
    }
    if(label==='16 recordings') assert.equal(s.checked_pairs,120)
    if(label==='isolated conflict') assert.deepEqual(r.suggestions,[[1,6]])
    for(const p of s.pairs) assert.ok(pairReason(p).length>10)
  })
}

test('four files, six possible pairs, one relevant comparison and no requests', t=>{
  const fetch = t.mock.method(globalThis,'fetch',()=>{throw Error('Attempt to fetch')})
  const r = reviewQueue(real)
  assert.deepEqual(r,JSON.parse(readFileSync('docs/queue.json')))
  assert.deepEqual(r.suggestions,[[1,3]])
  assert.equal(fetch.mock.callCount(),0)
  const share=shareReport(r,'sample')
  assert.equal(share.source,'sample')
  assert.deepEqual(share.tickets[0].boundary,[9650156,9650157])
  assert.match(markdown(share),/Inputs 1 and 3/)
  assert.throws(()=>shareReport(r,'arbitrary filename'))
})
function* permutations(a) {
  if(a.length===0) yield []
  for(const [i,v] of a.entries()) for(const rest of permutations(a.filter((_,j)=>i!==j))) yield [v,...rest]
}
test('same two recordings found in all 24 file orders',()=>{
  let tries=0
  for(const order of permutations([0,1,2,3])) {
    const r=reviewQueue(order.map(i=>real[i]))
    assert.equal(r.suggestions.length,1)
    assert.deepEqual(r.suggestions[0].map(i=>order[i-1]).sort(),[0,2])
    tries++
  }
  assert.equal(tries,24)
})
test('no filename, recording, annotation or extra field reaches either export',()=>{
  const ticket=JSON.parse(real[0])
  const ordered=o=>!o||typeof o!=='object'?o:Array.isArray(o)?o.map(ordered):
    Object.fromEntries(Object.entries(o).reverse().map(([k,v])=>[k,ordered(v)]))
  ticket.note='private-tag'
  const same=bytes(JSON.stringify(ordered(ticket)))
  const r=reviewQueue([real[0],same,real[2]])
  assert.equal(r.tickets[1].copy_of,1)
  assert.deepEqual(r.suggestions,[[1,3]])
  r.tickets[0].name='private-tag'
  r.pairs[0].annotation='private-tag'
  const note=shareReport(r,'sample')
  assert.doesNotMatch(markdown(note)+JSON.stringify(note),/private-tag|0x|responses|recordings\//)
  assert.match(markdown(note),/Repeated file of input 1/)
})
test('BOM allowed, exact byte cap and one byte over',()=>{
  const max=Buffer.alloc(1024*1024,0x20)
  real[0].copy(max)
  const r=reviewQueue([Buffer.concat([Buffer.from([239,187,191]),real[0]]),max,Buffer.concat([max,Buffer.from(' ')])])
  assert.equal(r.tickets[0].action,'check_individually')
  assert.equal(r.tickets[1].copy_of,1)
  assert.equal(r.tickets[2].action,'request_new_ticket')
})
test('malformed files do not hide valid evidence',()=>{
  const invalid=[null,undefined,new Uint8Array([255]),...[ '', 'null', '{}','{"a":0,"\\u0061":1}',
    '{"bad":NaN}', '[[]]', '1e8', '{"bad":3.4}', '{"__proto__":1}', '['.repeat(30)+']'.repeat(30),
    real[0].toString().replace('located','equal_endpoints') ].map(bytes)]
  const r=reviewQueue([real[0],...invalid,real[2]])
  assert.equal(r.actions.request_new_ticket,invalid.length)
  assert.deepEqual(r.suggestions,[[1,invalid.length+2]])
})
test('reject counts outside bounds, discard repeated evidence within 16',()=>{
  for (const n of [0,1,17,10000]) assert.throws(()=>reviewQueue(Array(n)),RangeError)
  for (const n of [NaN,3.2,undefined]) assert.throws(()=>checkCount(n),RangeError)
  const r=reviewQueue(Array(4).fill(real).flat())
  assert.equal(r.actions.repeated_attachment,12)
  assert.equal(r.checked_pairs,1)
  assert.equal(r.possible_pairs,120)
})
test('one invalid input cannot recover data from a previous review',()=>{
  reviewQueue(real)
  const broken=shareReport(reviewQueue([null,null]),'local')
  assert.equal(broken.checked_pairs,0)
  assert.equal(broken.suggestions.length,0)
  assert.ok(broken.tickets.every(t=>t.action==='request_new_ticket'))
  assert.doesNotMatch(markdown(broken),/9650157|Inspect together/)
})

test('601 has matching adjacent readings without an invented change or an extra check',()=>{
  const edited=JSON.parse(from('46-upgrade-601'))
  edited.local_name='private-tag'
  const r=reviewQueue([real[2],from('46-upgrade-601'),bytes(JSON.stringify(edited))])
  const s=shareReport(r,'local')
  assert.deepEqual(s.tickets[1].equal_blocks,[9773891,9773892])
  assert.equal(s.tickets[1].boundary,null)
  assert.equal(s.tickets[1].action,'equal_adjacent')
  assert.equal(s.tickets[2].copy_of,2)
  assert.deepEqual(s.suggestions,[])
  assert.match(markdown(s),/No intervening block/)
  assert.doesNotMatch(markdown(s)+JSON.stringify(s),/private-tag|0x|narrower|intervening changes|responses|archive_probes/i)
})
test('601 fresh boot uses only packaged public examples',()=>{
  const report=shareReport(reviewQueue([real[2],from('46-upgrade-601')]),'upgrade')
  assert.match(markdown(report),/SN46/)
  assert.equal(report.source,'upgrade')
  assert.equal(report.pairs[0].status,'inconclusive')
  assert.equal(report.checked_pairs,1)
})
