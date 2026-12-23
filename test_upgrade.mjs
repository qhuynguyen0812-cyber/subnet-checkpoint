import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { brief } from './docs/brief.mjs'
import { replay, parseTicket, adjacentPair, matchesPublishedCall } from './docs/replay.mjs'
import { compareArchives, endpoints } from './docs/live.mjs'

const raw = readFileSync('docs/sn46-upgrade-601.json','utf8')
const ticket = parseTicket(raw)
const result = replay(ticket)
const check = JSON.parse(readFileSync('docs/sn46-upgrade-check.json', 'utf8'))
function service(adjust = () => {}) {
  const rows = structuredClone(ticket.responses.archive)
  const [a, b] = ticket.observation.archive_probes
  rows.splice(7, 0, ['chain_getHeader',[b.hash],{number:'0x'+b.height.toString(16),parentHash:a.hash}])
  const calls = []
  const request = async (url, opts) => {
    const {id, method, params} = JSON.parse(opts.body)
    const [op, args, value] = rows[id - 1]
    calls.push([method,params,op,args])
    const data = {id,jsonrpc:'2.0',result:structuredClone(value)}
    if (url === endpoints.onfinality) adjust(id,data.result)
    return {ok:true,json:async () => data}
  }
  return {request, calls, adjacent:true}
}

test('SN46 v600 to v601 has two equal values and no evidence of a new call', () => {
  assert.deepEqual(result.counts,{archive:9,onfinality:0})
  assert.deepEqual([...result.versions.values()],[600,601])
  const r = adjacentPair(result.result)
  assert.equal(r.relation,'equal_adjacent')
  assert.deepEqual([r.before.height,r.after.height],[9773891,9773892])
  assert.deepEqual([r.before.raw,r.after.raw], ['0x00','0x00'])
  assert.equal(matchesPublishedCall(r,JSON.parse(readFileSync('docs/sn46-call.json','utf8'))),false)
  assert.equal(brief(result).state,'matching')
  assert.doesNotMatch(brief(result).text,/narrower|No adjacent pair|One adjacent change/)
  assert.match(brief(result).text,/600 → 601/)
})

test('matching pair only goes online after explicit request', async () => {
  const f = service()
  assert.equal((await compareArchives(ticket,{request:f.request})).status,'no_boundary')
  assert.equal(f.calls.length,0)
  const data = await compareArchives(ticket,f)
  assert.equal(data.status,'confirmed')
  assert.equal(data.relation,'equal_adjacent')
  assert.equal(f.calls.length,20)
  for (const [m,p,op,args] of f.calls) assert.deepEqual([m,p],[op,args])
  for (const [name,peer] of Object.entries(data.peers))
    for (const k of ['requests','before','after','parent_hash','status'])
      assert.deepEqual(peer[k],check.peers[name][k])
  assert.match(brief(result,data).text,/BOTH ARCHIVES MATCHED/)
  assert.throws(() => brief(result,{...data,relation:undefined}))
})

for (const [label,edit] of [
  ['unsupported runtime', t => {t.responses.archive[7][2].specVersion=603}],
  ['missing runtime', t => {delete t.responses.archive[7][2].specVersion}],
  ['altered outcome', t => {t.observation.archive_probes[1].value=true}],
  ['altered reading', t => {t.responses.archive[8][2][0].changes[3][1]='0x01'}],
  ['extra reply', t => {t.responses.onfinality.push(t.responses.archive[0])}]
]) test('reject before contacting archives / '+label,async () => {
  const t = parseTicket(raw)
  edit(t)
  const f = service()
  await assert.rejects(compareArchives(t,f))
  assert.equal(f.calls.length,0)
})

for(const [label,index,edit,expected] of [
  ['parent',8,r=>{r.parentHash='0x'+'a'.repeat(64)},'conflict'],
  ['version',9,r=>{r.specVersion=600},'conflict'],
  ['future version',9,r=>{r.specVersion=603},'incomplete'],
  ['value',10,r=>{r[0].changes[3][1]='0x01'},'conflict']
]) test('adjacent recheck / '+label,async () => {
  const f = service((i,r)=>{if (i===index) edit(r)})
  const report = await compareArchives(ticket,f)
  assert.equal(report.status, expected)
  const note = brief(result,report)
  assert.equal(note.state,expected)
  if(expected==='conflict') assert.match(note.text,/9773892/)
})

test('a matching pair with a gap can never trigger a read', async () => {
  const t = parseTicket(raw)
  t.observation.range[0]--
  t.observation.archive_probes[0].height--
  t.responses.archive[3][1][0]--
  const f = service()
  assert.equal((await compareArchives(t,f)).status,'no_boundary')
  assert.equal(brief(replay(t)).state,'inconclusive')
  assert.equal(f.calls.length,0)
})
