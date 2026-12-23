import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {decodeV3, inspectFiles, inspectPair, parseCli, sampleMatches} from './docs/runtime-view.mjs'
import {parseTicket} from './docs/replay.mjs'

const text = path => readFileSync(new URL('./docs/' + path + '.json',import.meta.url),'utf8')
const flag = 'commit_reveal_weights_enabled', rate = 'weights_rate_limit'
const pairs = {
  sn46:['sn46-ticket',46,9650156,498,498],
  sn3:['sn3-ticket',3,9765289,600,600],
  upgrade:['sn46-upgrade-601',46,9773891,600,601]
}
const files = key => [text(pairs[key][0]), text('btcli/' + key + '-runtime')]
const load = key => files(key).map(parseTicket)
const report = (v=false,n=100,t=360) => JSON.stringify([
  {hyperparameter:'tempo',value:t},
  {hyperparameter:rate,value:n,normalized_value:0.002},
  {hyperparameter:flag,value:v}
])
function compact(n) {
  n = BigInt(n)
  if (n < 64n) return [Number(n*4n)]
  const le = (v,size) => Array.from({length:size},(_,i)=>Number((v >> BigInt(i*8)) & 255n))
  if (n < 16384n) return le(n*4n+1n,2)
  if (n < 2n**30n) return le(n*4n+2n,4)
  const width = Math.ceil(n.toString(2).length/8)
  return [3+(width-4)*4, ...le(n,width)]
}
const bytes = rows => '0x' + Buffer.from([1,...compact(rows.length),
  ...rows.flatMap(([name,tag,args])=>[...compact(name.length),...Buffer.from(name),tag,...args])]).toString('hex')
const values = [['tempo',1,compact(360)],[rate,3,compact(100)],[flag,0,[0]]]

for (const [key,[,subnet,first,v1,v2]] of Object.entries(pairs)) {
  test(key+' / recorded input has a consistent, typed result',()=>{
    const r = inspectFiles(...files(key),report())
    assert.equal(r.netuid,subnet)
    assert.equal(r.cli_origin,'unknown')
    assert.equal(r.mode,'offline')
    assert.equal(r.recordings_authenticated,false)
    assert.equal(r.complete,true)
    assert.equal(r.review,false)
    assert.equal(r.storage_sources,key === 'upgrade' ? 1 : 2)
    assert.deepEqual(r.blocks.map(x=>x.runtime),[v1,v2])
    assert.deepEqual(r.blocks.map(x=>x.height),[first,first+1])
    assert.deepEqual(r.matching_heights,key === 'upgrade' ? [first,first+1] : [first+1])
    for (const block of r.blocks) {
      assert.equal(block.fields[rate].stored,key === 'sn3' ? 100 : null)
      assert.equal(block.fields[rate].effective,100)
      assert.equal(block.fields[rate].payload,'0x9101')
      assert.equal(block.fields[rate].relation,key === 'sn3' ? 'same' : 'absent')
      assert.equal(block.fields.tempo.effective,360)
      assert.equal(block.fields.tempo.payload,'0xa105')
    }
  })
}

test('three numbers cannot identify which subnet produced a CLI file',()=>{
  const library = Object.keys(pairs).map(key=>inspectFiles(...files(key)))
  const match = cli=>sampleMatches(inspectFiles(...files('sn46'),cli),library)
  assert.deepEqual(match(report()),{total:6,settings:3,hits:[
    {netuid:46,height:9650157,runtime:498},{netuid:3,height:9765290,runtime:600},
    {netuid:46,height:9773891,runtime:600},{netuid:46,height:9773892,runtime:601}
  ]})
  assert.equal(match(report(true)).hits.length,2)
  assert.equal(match(report(true,101)).hits.length,0)
  assert.equal(match('[{"hyperparameter":"tempo","value":360}]').hits.length,6)
  assert.equal(match(null),null)
  assert.equal(sampleMatches({...library[0],review:true},library),null)
  assert.throws(()=>sampleMatches(inspectFiles(...files('sn3'),report()),[{...library[1],review:true}]))
})

test('without a CLI file neither block gets a match',()=>{
  const r = inspectFiles(...files('sn46'))
  assert.equal(r.cli_origin,'not_supplied')
  assert.equal(r.complete,false)
  assert.deepEqual(r.matching_heights,[])
  for (const field of Object.values(r.cli)) assert.deepEqual(field,{reported:false,value:null,matching_heights:[]})
})
test('earlier, partial, and no match',()=>{
  const [t,r] = load('sn46')
  assert.deepEqual(inspectPair(t,r,report(true)).matching_heights,[9650156])
  const partial = inspectPair(t,r,JSON.stringify(JSON.parse(report()).slice(0,2)))
  assert.equal(partial.complete,false)
  assert.deepEqual(partial.matching_heights,[9650156,9650157])
  assert.deepEqual(inspectPair(t,r,report(false,101)).matching_heights,[])
})
test('ignore decimal metadata, keep raw settings and omit all extra fields',()=>{
  const cli = report().slice(0,-1) + ',{"hyperparameter":"note","value":0.17,"url":"LOCAL-PRIVATE"}]'
  const r = inspectFiles(...files('sn3'),cli)
  assert.equal(r.complete,true)
  assert.deepEqual(r.matching_heights,[9765290])
  assert.doesNotMatch(JSON.stringify(r),/LOCAL-PRIVATE|normalized_value/)
})
for (const [label, bad] of Object.entries({
  booleanZero:report(0), stringFalse:report('false'), absent:report(null), booleanRate:report(true,true),
  negative:report(true,-1), u16:report(true,0,65536), numberString:report(false,'100'),
  decimal:report().replace('360','360.0'), exponent:report().replace('360','36e1'),
  overflow:report().replace('360','1e309'), u64:report().replace('100','18446744073709551616'),
  duplicate:report().replace('"value":360','"value":359,"v\\u0061lue":360'),
  repeated:JSON.stringify([...JSON.parse(report()),...JSON.parse(report())]),
  badName:report().replace('tempo','tempo!'), array:'[]', emptyRow:'[{}]', unsupported:'[{"hyperparameter":"foo","value":0}]',
  nested:'['.repeat(25)+'0'+']'.repeat(25), trailing:report()+'{}', size:' '.repeat(1048577),
  tooMany:JSON.stringify(Array.from({length:513},(_,i)=>({hyperparameter:'x'+i,value:1}))),
  normalizedOnly:report().replace('"value":360','"normalized_value":360')
})) test('reject BTCLI / '+label,()=>assert.throws(()=>parseCli(bad)))

test('lossless integers from compact scale, CLI, storage and export',()=>{
  for(const n of [0n,63n,64n,16383n,16384n,2n**30n-1n,2n**30n,2n**32n,2n**53n-1n,2n**53n,2n**64n-1n]) {
    const [t,r] = load('upgrade')
    const raw = Buffer.alloc(8)
    raw.writeBigUInt64LE(n)
    for(const i of [5,8]) t.responses.archive[i][2][0].changes[2][1] = '0x'+raw.toString('hex')
    const hex = bytes([values[0],[rate,3,compact(n)],values[2]])
    for(const records of Object.values(r.responses)) for(const row of records) row[2] = hex
    const out = inspectPair(t,r,report().replace('100',String(n)))
    const parsed = JSON.parse(JSON.stringify(out))
    const portable = n > BigInt(Number.MAX_SAFE_INTEGER) ? String(n) : Number(n)
    assert.deepEqual(out.matching_heights,[9773891,9773892])
    assert.equal(parsed.cli[rate].value,portable)
    assert.equal(parsed.blocks[1].fields[rate].effective,portable)
    assert.equal(parsed.blocks[0].fields[rate].stored,portable)
    assert.equal(parsed.review,false)
  }
})
test('equal heights are insufficient when repeated raw storage disagrees',()=>{
  const [t,r] = load('sn46')
  const rows = t.responses.archive.filter(([op,args])=>op === 'state_queryStorageAt' && args[1] === t.observation.before.hash)
  assert.equal(rows.length,2)
  rows[0][2][0].changes[1][1] = '0x6901'
  assert.throws(()=>inspectPair(t,r), /Repeated storage/)
})
test('explicit field and runtime value differ even if a CLI agrees',()=>{
  const [t,r] = load('upgrade')
  t.responses.archive[5][2][0].changes[1][1] = '0x6901'
  const out = inspectPair(t,r,report())
  assert.equal(out.review,true)
  assert.equal(out.blocks[0].fields.tempo.relation,'different')
})
for(const [name, edit] of [
  ['wider equal pair',(t)=>{t.observation.range[0]--; t.observation.archive_probes[0].height--; t.responses.archive[3][1][0]--}],
  ['v603', t=>{t.responses.archive[7][2].specVersion=603}],
  ['malformed height', t=>{t.responses.archive[2][2].number='ff01'}],
  ['wrong method', (t,r,q)=>{q[0][0]='another_call'}],
  ['wrong API', (t,r,q)=>{q[0][1][0]+='_v4'}],
  ['wrong subnet', (t,r,q)=>{q[0][1][1]='0x3100'}],
  ['wrong hash', (t,r,q)=>{q[0][1][2]=q[1][1][2]}],
  ['different bytes', (t,r,q)=>{q[0][2]+='00'}],
  ['extra provider', (t,r)=>{r.responses.other=[]}],
  ['lost provider', (t,r)=>{delete r.responses.archive}],
  ['inverted', (t,r,q)=>q.reverse()],
  ['extra', (t,r,q)=>q.push(q[0])],
  ['missing', (t,r,q)=>q.pop()],
  ['unexpected field', (t,r)=>{r.other=1}]
]) test('reject recording / '+name,()=>{
  const [t,r]=load('upgrade')
  edit(t,r,r.responses.onfinality)
  assert.throws(()=>inspectPair(t,r))
})
test('V3 reader checks widths, tags, order, duplicates and compact integer minima',()=>{
  const extras = [['a',4,compact(2n**128n-1n)],['b',6,Array(8).fill(0)],['c',7,Array(16).fill(0)],['d',2,compact(65537)],['e',5,compact(2n**64n-1n)]]
  assert.deepEqual(decodeV3(bytes([...extras,...values].reverse())),decodeV3(bytes(values)))
  const raw=bytes(values)
  for(const b of [raw+'00',raw.slice(0,-1),raw.slice(0,-2),'0x00','0x0100','0x0104','',bytes(values.concat(values)),
    bytes([[flag,0,[2]],...values.slice(0,2)]),bytes(values.slice(1)),bytes([['tempo',3,compact(360)],...values.slice(1)]),
    bytes([...values,['x',8,[0]]]),bytes([...values,['bad.name',0,[0]]]),bytes([...values,['x',6,[0]]]),
    bytes([['tempo',1,compact(65536)],...values.slice(1)]),bytes([['tempo',1,[5,0]],...values.slice(1)]),
    '0x'+'aa'.repeat(65537)]) assert.throws(()=>decodeV3(b))
})

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const cwd = fileURLToPath(new URL('.',import.meta.url))
for (const [id,[stem]] of Object.entries(pairs)) {
  test(id + ' / the saved browser report agrees with the Python command', () => {
    const command = ['-B','runtime_view.py','compare','docs/' + stem + '.json','docs/btcli/' + id + '-runtime.json']
    const run = (...args) => JSON.parse(execFileSync(python, [...command, ...args], {encoding:'utf8', cwd}))
    assert.deepEqual(run(),inspectFiles(...files(id)))
    for (const [index,side] of ['earlier','later'].entries()) {
      const fields = inspectFiles(...files(id)).blocks[index].fields
      const cli = report(fields[flag].effective,fields[rate].effective,fields.tempo.effective)
      const browser = inspectFiles(...files(id),cli)
      assert.equal(browser.cli_origin,'unknown')
      assert.deepEqual(run('--simulate',side),{...browser,cli_origin:'simulated'})
    }
  })
}

const listing = '{"tempo":360,"weights_rate_limit":100,"commit_reveal_weights_enabled":false,"burn_increase_mult":23242897532874035200}'
const one = {netuid:46,name:'tempo',value:360,kind:'blocks',doc:'LOCAL-PRIVATE',normalized:null,owner_settable:true}
const scoped = (extras={}) => JSON.stringify({...one,...extras})
const examples = Object.keys(pairs).map(k=>inspectFiles(...files(k)))
for (const k of Object.keys(pairs)) test(k+' / v11 full report agrees with v9',()=>{
  assert.deepEqual(inspectFiles(...files(k),listing),inspectFiles(...files(k),report()))
})
test('detail restricts coverage to the reported subnet and never authenticates',()=>{
  const result=inspectFiles(...files('sn46'),scoped())
  assert.equal(result.reported_netuid,46)
  assert.equal(result.complete,false)
  assert.equal(result.cli_origin,'unknown')
  assert.equal(result.recordings_authenticated,false)
  assert.doesNotMatch(JSON.stringify(result),/LOCAL-PRIVATE|owner_settable/)
  const a=sampleMatches(result,examples)
  assert.equal(a.total,4)
  assert.equal(a.hits.length,4)
  assert.ok(a.hits.every(h=>h.netuid===46))
  const b=sampleMatches(inspectFiles(...files('sn3'),scoped({netuid:3})),examples)
  assert.equal(b.total,2)
  assert.ok(b.hits.every(h=>h.netuid===3))
})
test('identical tempo on the wrong subnet is rejected',()=>{
  assert.throws(()=>inspectFiles(...files('sn3'),scoped()), /different subnets/)
  assert.throws(()=>parseCli(scoped(),0), /different subnets/)
  assert.equal(parseCli(scoped({netuid:0}),0).get('tempo'),360)
})
test('false and zero survive single-parameter details',()=>{
  assert.equal(parseCli(scoped({name:flag,value:false})).get(flag),false)
  assert.equal(parseCli(scoped({name:rate,value:0})).get(rate),0)
  assert.equal(parseCli(scoped({normalized:0.1})).get('tempo'),360)
})
test('v11 raw mapping keeps large u64s lossless',()=>{
  const r=inspectFiles(...files('sn46'),'{"weights_rate_limit":18446744073709551615}')
  assert.equal(r.cli[rate].value,'18446744073709551615')
  assert.deepEqual(r.matching_heights,[])
})
for(const [label,invalid] of Object.entries({
  duplicate:'{"tempo":360,"tem\\u0070o":360}', badId:scoped({netuid:'46'}),
  negativeId:scoped({netuid:-1}), highId:scoped({netuid:65536}), boolId:scoped({netuid:true}),
  mixed:scoped({tempo:360}), wrongValue:scoped({value:'360'}), wrongBool:scoped({name:flag,value:0}),
  extraBlock:scoped({block:1}), unknown:scoped({name:'other'}), empty:'{}', decimal:'{"tempo":360.0}',
  partialWrapper:'{"netuid":46,"tempo":360}', block:'{"tempo":360,"block":2}',
  nested:'{"tempo":360,"other":{"value":1}}', huge:'{"weights_rate_limit":18446744073709551616}',
  noRaw:'{"netuid":46,"name":"tempo","normalized":0.4}', arrayScope:'[{"netuid":46,"hyperparameter":"tempo","value":360}]',
  many:JSON.stringify({tempo:360,...Object.fromEntries(Array.from({length:512},(_,n)=>['x'+n,1]))})
}))test('reject v11 / '+label,()=>assert.throws(()=>parseCli(invalid)))
