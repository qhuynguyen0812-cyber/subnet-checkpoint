import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {parseTicket} from './docs/replay.mjs'
import {compareTickets} from './docs/compare.mjs'

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const source = `
import json
from test_compare_tickets import examples
from compare_tickets import compare_tickets
for name, a, b, expected in examples():
    report = compare_tickets(a, b)
    print(json.dumps([name,a,b,expected,report]))
`
const corpus = execFileSync(python, ['-B','-c',source], {encoding:'utf8',maxBuffer:2**22}).trim().split(/\r?\n/)
for (const row of corpus) {
  const [name, a, b, expected, ref] = parseTicket(row)
  test('offline comparison agrees with reference: '+name, () => {
    const found = compareTickets(a,b)
    assert.equal(found.status, expected)
    assert.deepEqual(JSON.parse(JSON.stringify(found)), JSON.parse(JSON.stringify(ref)))
    assert.equal(compareTickets(b,a).status, expected)
    assert.equal(found.evidence,'offline')
    assert.ok(!JSON.stringify(found).includes('archive_probes'))
  })
}

test('invalid input cannot inherit the other result', () => {
  const good = parseTicket(readFileSync('docs/sn46-ticket.json','utf8'))
  const bad = structuredClone(good)
  bad.observation.before.raw = '0x00'
  for (const pair of [[good,bad],[bad,good]]) assert.throws(() => compareTickets(...pair))
})

test('ignore incidental metadata without mutating files or calling fetch', t => {
  const sample = parseTicket(readFileSync('docs/sn46-browser.json','utf8'))
  sample.note = 'sensitive tag'
  const snapshot = JSON.stringify(sample)
  const spy = t.mock.method(globalThis,'fetch',()=>{throw Error('Unwanted request')})
  assert.ok(!JSON.stringify(compareTickets(sample,sample)).includes(sample.note))
  assert.equal(JSON.stringify(sample),snapshot)
  assert.equal(spy.mock.callCount(), 0)
})
