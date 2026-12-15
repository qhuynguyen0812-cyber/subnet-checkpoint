import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { parseTicket, replay } from './docs/replay.mjs'
import { brief } from './docs/brief.mjs'

const raw = readFileSync('docs/sn46-ticket.json','utf8')
const saved = replay(parseTicket(raw))
const pair = JSON.parse(readFileSync('docs/sn46-live-check.json','utf8'))
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const cases = execFileSync(python,['-B','-c',`
from test_locate_change import FIELD, chain_rpc
from ticket import capture
import json
for k,v in [(FIELD,['0x01','0x00','0x01']), ('Tempo',[None,'0x0000']),
            ('WeightsSetRateLimit',['0x0000000000000000','0xffffffffffffffff'])]:
    print(json.dumps(capture(46,k,10,9+len(v),chain_rpc(v,k))))
`],{encoding:'utf8'}).trim().split(/\r?\n/).map(s => replay(parseTicket(s)))

test('recorded handoff isolates metadata, uses the full hashes and reproduces the interval', () => {
  const note = brief(replay({...parseTicket(raw), note:'private text', checked_at:'2026', status:'confirmed'}))
  assert.equal(note.state, 'replay')
  assert.match(note.text, /RECORDING ONLY/)
  assert.doesNotMatch(note.text,/private text|2026|both archives matched/i)
  for (const side of ['before','after']) assert.ok(note.text.includes(pair[side].hash))
  assert.match(note.text,/9650156  enabled \(0x01\)/)
  assert.match(note.text,/9650157  disabled \(0x00\)/)
  assert.match(note.text,/Opentensor 49 \/ OnFinality 13/)
  assert.match(note.text,/python locate_change.py 46 CommitRevealWeightsEnabled 9649900 9650400/)
  assert.match(note.filename,/^finney-46-CommitRevealWeightsEnabled-9650157-replay.txt$/)
})
test('both sources and time are present for a match', () => {
  const note = brief(saved,pair)
  assert.equal(note.state,'confirmed')
  assert.ok(note.text.includes(new Date(pair.checked_at).toISOString()))
  for (const name of ['Opentensor','OnFinality']) assert.ok(note.text.includes(name+' matched'))
  assert.equal(brief(saved).state,'replay')
})
test('a pruned peer leaves a clear next step', () => {
  const check = structuredClone(pair)
  check.status = 'incomplete'
  check.peers.archive = {status:'incomplete', reason:'Read or decoding failed'}
  const note = brief(saved,check)
  assert.match(note.text,/Retry with historical state/)
  assert.match(note.text,/Opentensor incomplete/)
  assert.doesNotMatch(note.text,/BOTH ARCHIVES MATCHED/)
})
test('a value conflict wins over missing history, identifies side, preserves zero vs absent', () => {
  const check = structuredClone(pair)
  check.status = 'conflict'
  check.peers.onfinality = {status:'conflict',side:'after',reason:'Different stored value',after:{raw:null}}
  check.peers.archive = {status:'incomplete',reason:'Read or decoding failed'}
  assert.match(brief(saved,check).text,/OnFinality conflict at 9650157 .*expected 0x00, saw absent/)
})
test('pinpoint the unexpected block hash', () => {
  const check = structuredClone(pair)
  const hash = '0x' + 'd'.repeat(64)
  check.status = 'conflict'
  check.peers.archive = {status:'conflict',side:'before',reason:'Different block hash',before:{hash}}
  assert.ok(brief(saved,check).text.includes('9650156 — Different block hash (saw ' + hash + ')'))
})
for (const [key,change] of [
  ['netuid', c => c.netuid++], ['field', c => c.field='Tempo'], ['range', c => c.range[1]++],
  ['hash', c => c.before.hash=c.after.hash], ['height', c => c.after.height++],
  ['bytes', c => c.after.raw=null], ['status', c => c.peers.archive.status='incomplete'],
  ['timestamp', c => c.checked_at='unknown']
]) test('reject mismatched check: ' + key, () => {
  const check = structuredClone(pair)
  change(check)
  assert.throws(() => brief(saved,check))
})
test('equal endpoints do not imply stability', () => {
  const note = brief(cases[0])
  assert.match(note.text,/MATCHING ENDPOINTS/)
  assert.match(note.text,/Only Opentensor/)
  assert.match(note.text,/No adjacent pair/)
  assert.throws(() => brief(cases[0],pair))
})
test('absent and zero are distinct', () => {
  const {text} = brief(cases[1])
  assert.match(text,/10  absent/)
  assert.match(text,/11  0 \(0x0000\)/)
})
test('the highest u64 survives export', () => {
  assert.match(brief(cases[2]).text,/18446744073709551615 \(0xffffffffffffffff\)/)
})
