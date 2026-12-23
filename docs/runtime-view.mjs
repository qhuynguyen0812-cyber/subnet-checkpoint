// Compare decoded V3 values with a matched pair of historical storage reads.
// Every file is local. Neither a response nor a CLI file chooses a network.
import {adjacentPair, decodeState, replay, storageKeys, parseTicket, parseCliText} from './replay.mjs'

const METHOD = 'SubnetInfoRuntimeApi_get_subnet_hyperparams_v3'
const PEERS = ['archive', 'onfinality']
const FIELDS = new Map([
  ['tempo', [1, 1, 16]],
  ['weights_rate_limit', [2, 3, 64]],
  ['commit_reveal_weights_enabled', [3, 0, 1]]
])
const id = /^[a-zA-Z][a-zA-Z0-9_]{0,95}$/
const ok = (test, message) => { if (!test) throw new Error(message) }
const portable = n => typeof n === 'bigint' ? n.toString() : n
const isRecord = x => x && typeof x === 'object' && !Array.isArray(x)
function exactKeys(x, keys) {
  return isRecord(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k))
}

export function decodeV3(text) {
  ok(typeof text === 'string' && text.length <= 131074 && /^0x(?:[a-f0-9]{2})+$/.test(text),
    'Malformed V3 bytes.')
  const b = Uint8Array.from(text.slice(2).match(/../g), v => parseInt(v, 16))
  let i = 0
  const take = n => {
    ok(i + n <= b.length, 'Truncated V3 response.')
    i += n
    return b.subarray(i - n, i)
  }
  const byte = () => take(1)[0]
  function compact(width) {
    const head = byte(), mode = head & 3
    const size = mode === 3 ? 4 + (head >>> 2) : (1 << mode) - 1
    ok(mode !== 3 || size * 8 <= width, 'Compact integer too large.')
    const bytes = take(size)
    let n = 0n
    for (let j = size - 1; j >= 0; --j) n = (n << 8n) + BigInt(bytes[j])
    if (mode !== 3) n = ((n << 8n) + BigInt(head)) >> 2n
    const min = mode === 3 ? 1n << BigInt(Math.max(30, (size - 1) * 8)) : [0n,64n,16384n][mode]
    ok(n >= min && n < (1n << BigInt(width)), 'Invalid or noncanonical compact integer.')
    return n > BigInt(Number.MAX_SAFE_INTEGER) ? n : Number(n)
  }
  function scalar(tag) {
    if (tag === 0) {
      const value = byte()
      ok(value < 2, 'Malformed V3 boolean.')
      return value === 1
    }
    if (tag < 6) return compact([0,16,32,64,128,64][tag])
    ok(tag === 6 || tag === 7, 'Unknown V3 value tag.')
    take(tag === 6 ? 8 : 16)
  }
  ok(byte() === 1, 'No V3 subnet response.')
  const count = compact(32), seen = new Set(), fields = new Map()
  ok(count >= 1 && count <= 512, 'Invalid parameter count.')
  for (let row = 0; row < count; row++) {
    const len = compact(32)
    ok(len >= 1 && len <= 96, 'Invalid parameter name length.')
    const name = String.fromCharCode(...take(len))
    ok(id.test(name) && !seen.has(name), 'Invalid or duplicate V3 parameter.')
    seen.add(name)
    const tag = byte(), start = i, value = scalar(tag)
    if (FIELDS.has(name)) {
      ok(FIELDS.get(name)[1] === tag, 'Unexpected V3 type for ' + name + '.')
      fields.set(name, [value, '0x' + text.slice(2 + start*2, 2 + i*2)])
    }
  }
  ok(i === b.length && fields.size === FIELDS.size, 'Missing field or extra V3 bytes.')
  return fields
}

const detailKeys = new Set(['netuid','name','value','normalized','kind','doc','owner_settable'])
const contextKeys = new Set(['network','block','block_hash','block_number','genesis','hash','height',
  'subnet','format','netuid','name','value','hyperparameter','normalized_value'])
const rowKeys = new Set(['hyperparameter','value','normalized_value'])

// Legacy arrays and v11 listings are unscoped. A v11 --name report
// carries a subnet number which must agree with the selected ticket.
function reportInput(doc) {
  if (Array.isArray(doc)) {
    ok(doc.length && doc.length <= 512, 'Expected 1 to 512 BTCLI rows.')
    ok(doc.every(row => isRecord(row) && Object.keys(row).every(k => !contextKeys.has(k) || rowKeys.has(k))),
      'Unexpected context in a BTCLI row.')
    return {rows:doc, netuid:null}
  }
  ok(isRecord(doc), 'Use a BTCLI JSON listing or detail.')
  const keys = Object.keys(doc)
  ok(keys.length && keys.length <= 512, 'Expected 1 to 512 BTCLI settings.')
  if (Object.hasOwn(doc,'netuid')) {
    ok(keys.every(k => detailKeys.has(k)) && ['name','value'].every(k => Object.hasOwn(doc,k)) &&
      Number.isInteger(doc.netuid) && doc.netuid >= 0 && doc.netuid < 65536, 'Invalid single-parameter export.')
    return {rows:[{hyperparameter:doc.name,value:doc.value}], netuid:doc.netuid}
  }
  ok(keys.every(k => !contextKeys.has(k) && (typeof doc[k] === 'boolean' ||
    Number.isSafeInteger(doc[k]) || typeof doc[k] === 'bigint')), 'Use a flat mapping of raw BTCLI values.')
  return {rows:keys.map(k => ({hyperparameter:k,value:doc[k]})), netuid:null}
}

function readCli(text, expectedNetuid) {
  const {rows,netuid} = reportInput(parseCliText(text))
  ok(netuid === null || expectedNetuid === undefined || netuid === expectedNetuid,
    'The report and ticket name different subnets.')
  const found = new Map(), seen = new Set()
  for (const row of rows) {
    ok(isRecord(row) && Object.hasOwn(row, 'value'), 'Each row needs a raw value.')
    const {hyperparameter: name, value} = row
    ok(typeof name === 'string' && id.test(name) && !seen.has(name), 'Invalid or repeated BTCLI name.')
    seen.add(name)
    if (!FIELDS.has(name)) continue
    const [, , bits] = FIELDS.get(name)
    ok(bits === 1 ? typeof value === 'boolean' :
      (Number.isSafeInteger(value) || typeof value === 'bigint') && value >= 0 && BigInt(value) < (1n << BigInt(bits)),
      'Wrong type or range for ' + name + '.')
    found.set(name, value)
  }
  ok(found.size, 'The file contains none of the three supported settings.')
  return {values:found, netuid}
}

export function parseCli(text, expectedNetuid) {
  return readCli(text, expectedNetuid).values
}

function rawAt(ticket, point, version) {
  const keys = storageKeys(ticket.observation.netuid)
  const snapshots = []
  for (const source of PEERS) {
    for (const [method, params, result] of ticket.responses[source]) {
      if (method === 'state_queryStorageAt' && params[1] === point.hash) {
        snapshots.push(decodeState({specName:'node-subtensor',specVersion:version}, result, keys, point.hash))
      }
    }
  }
  ok(snapshots.length && snapshots.every(row => row.raw.every((raw, k) => raw === snapshots[0].raw[k])),
    'Repeated storage reads disagree.')
  return snapshots[0]
}

export function inspectPair(ticket, recording, cliText = null) {
  const {result, versions} = replay(ticket)
  const pair = adjacentPair(result)
  ok(pair, 'Select a ticket for two consecutive blocks or a located change.')
  ok(exactKeys(recording,['format','responses']) && recording.format === 'subnet-checkpoint/hyperparams-1',
    'Select a runtime_view.py capture.')
  const rows = recording.responses
  ok(exactKeys(rows, PEERS) && PEERS.every(k => Array.isArray(rows[k]) && rows[k].length === 2),
    'Expected two calls per archive.')
  const {values:obs, netuid:reported} = cliText === null
    ? {values:new Map(),netuid:null} : readCli(cliText,result.netuid)
  const subnet = '0x' + storageKeys(result.netuid)[0].slice(-4)
  const blocks = [pair.before, pair.after].map((p, i) => {
    const runtime = versions.get(p.hash)
    ok([498,502,507,508,509,600,601,602].includes(runtime), 'Unsupported V3 runtime.')
    const state = rawAt(ticket, p, runtime)
    const bytes = PEERS.map(k => {
      const r = rows[k][i]
      ok(Array.isArray(r) && r.length === 3 && r[0] === 'state_call' &&
         Array.isArray(r[1]) && r[1].length === 3 && r[1][0] === METHOD && r[1][1] === subnet && r[1][2] === p.hash,
         'The runtime calls do not match this subnet and block pair.')
      return r[2]
    })
    ok(bytes[0] === bytes[1], 'Archive responses disagree.')
    const effective = decodeV3(bytes[0])
    const fields = {}
    for (const [name, [idx]] of FIELDS) {
      const raw = state.raw[idx], stored = state.values[idx]
      const [value, payload] = effective.get(name)
      const relation = raw === null ? 'absent' : stored === value ? 'same' : 'different'
      fields[name] = {raw, stored:portable(stored), relation, effective:portable(value), payload}
    }
    return {height:p.height, hash:p.hash, runtime, fields}
  })
  const cli = {}
  for (const key of FIELDS.keys()) {
    const value = portable(obs.get(key) ?? null)
    const matches = blocks.filter(b => b.fields[key].effective === value).map(b => b.height)
    cli[key] = {reported:obs.has(key), value, matching_heights:matches}
  }
  return {format:'subnet-checkpoint/btcli-comparison-1', mode:'offline', network:'Finney',
    netuid:result.netuid, blocks, cli_origin:obs.size ? 'unknown' : 'not_supplied',
    ...(reported === null ? {} : {reported_netuid:reported}),
    recordings_authenticated:false, cli,
    matching_heights:blocks.filter(b => obs.size && Array.from(obs.keys()).every(k => cli[k].matching_heights.includes(b.height))).map(b => b.height),
    complete:obs.size === FIELDS.size, storage_sources:result.status === 'located' ? 2 : 1,
    review:blocks.some(b => Object.values(b.fields).some(f => f.relation === 'different'))}
}

// Compare the selected report against the six built-in readings. Show a
// counterexample to uniqueness without claiming to identify the operator.
export function sampleMatches(selected, examples) {
  const reported = Array.from(FIELDS.keys()).filter(key => selected.cli[key].reported)
  if (selected.review || !reported.length) return null
  const hits = []
  let total = 0
  for (const example of examples) {
    if (selected.reported_netuid !== undefined && example.netuid !== selected.reported_netuid) continue
    ok(!example.review, 'An example needs review before comparing its values.')
    for (const block of example.blocks) {
      total++
      if (reported.every(k => selected.cli[k].value === block.fields[k].effective)) {
        hits.push({netuid:example.netuid,height:block.height,runtime:block.runtime})
      }
    }
  }
  return {total, settings:reported.length, hits}
}

export function inspectFiles(ticket, runtime, cli = null) {
  return inspectPair(parseTicket(ticket), parseTicket(runtime), cli)
}
