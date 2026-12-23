// Independent, network-free reader for ticket.py capture. Never run RPC from a file.
export const LIMIT = 1024 * 1024
const genesis = '0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03'
const palletPrefix = '0x658faa385070e074c85bf6b568cf0555'
const layout = [
  ['NetworksAdded', '0e30450fc4d507a846032a7fa65d9a43', 1],
  ['Tempo', '7641384bb339f3758acddfd7053d3317', 2],
  ['WeightsSetRateLimit', '2d919f5b3b970cd2c91638872d3aa64c', 8],
  ['CommitRevealWeightsEnabled', '8fb0d3eb3d4ea01122652b09d1d43c65', 1]
]
const providers = ['archive', 'onfinality']
function check(ok, message) { if (!ok) throw new Error(message) }

// Ticket numbers are integers. Preserve large u64 values and reject duplicate
// keys (including escaped spellings) before the last one can mask an earlier one.
export function parseTicket(text) { return parseDocument(text, false) }

function parseDocument(text, cli) {
  check(typeof text === 'string' && new TextEncoder().encode(text).length <= LIMIT, 'Expected up to 1 MiB of JSON.')
  if (text.startsWith('\uFEFF')) text = text.slice(1)
  const token = /[ \t\r\n]*(\{|\}|\[|\]|:|,|null|true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*")/y
  let offset = 0
  const invalid = cli ? 'Open the JSON array from btcli sudo get.' : 'Invalid ticket JSON. Use the output of ticket.py capture.'
  function next() {
    token.lastIndex = offset
    const match = token.exec(text)
    check(match, invalid)
    offset = token.lastIndex
    return match[1]
  }
  function read(t, depth) {
    check(depth <= 24, 'Ticket is nested too deeply.')
    if (t === '{' || t === '[') {
      const array = t === '['
      const out = array ? [] : Object.create(null)
      const end = array ? ']' : '}'
      let item = next()
      if (item === end) return out
      while (true) {
        if (array) out.push(read(item, depth + 1))
        else {
          check(item[0] === '"' && next() === ':', invalid)
          const key = JSON.parse(item)
          check(!Object.hasOwn(out, key), 'Duplicate JSON field.')
          out[key] = read(next(), depth + 1)
        }
        const separator = next()
        if (separator === end) return out
        check(separator === ',', invalid)
        item = next()
      }
    }
    if (/^-?\d/.test(t)) {
      if (/[.eE]/.test(t)) {
        check(cli && Number.isFinite(Number(t)), invalid)
        return Object.freeze({ decimal: true })
      }
      check(t.length <= (cli ? 41 : 20), 'Oversized integer.')
      return Number.isSafeInteger(Number(t)) ? Number(t) : BigInt(t)
    }
    check(t[0] === '"' || ['null','true','false'].includes(t), invalid)
    return JSON.parse(t)
  }
  const ticket = read(next(), 0)
  check(/^[ \r\n\t]*$/.test(text.slice(offset)), invalid)
  return ticket
}

function same(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length &&
    keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]))
}

function hash(h) {
  check(typeof h === 'string' && /^0x[0-9a-f]{64}$/.test(h), 'Invalid block hash.')
  return h
}

function height(header) {
  check(typeof header?.number === 'string' && /^0x[0-9a-fA-F]+$/.test(header.number) &&
    Number.isSafeInteger(Number(header.number)), 'Invalid block height.')
  return Number(header.number)
}

function decode(bytes, size) {
  if (bytes === null) return null
  check(typeof bytes === 'string' && bytes.length === 2 * size + 2 &&
    /^0x[0-9a-f]+$/.test(bytes), 'Unexpected SCALE bytes.')
  const n = BigInt('0x' + bytes.slice(2).match(/../g).reverse().join(''))
  if (size === 1) {
    check(n <= 1n, 'Invalid SCALE boolean.')
    return n === 1n
  }
  return n > BigInt(Number.MAX_SAFE_INTEGER) ? n : Number(n)
}

export { genesis, hash, height }
export const fieldIndex = field => layout.findIndex(([name]) => name === field)
export function storageKeys(netuid) {
  const tail = [netuid & 255, netuid >> 8].map(n => n.toString(16).padStart(2, '0')).join('')
  return layout.map(([, prefix]) => palletPrefix + prefix + tail)
}

export function checkRuntime(version) {
  check(version?.specName === 'node-subtensor' && [498, 502, 507, 508, 509, 600, 601, 602].includes(version.specVersion),
    'Unrecognized runtime. Check the storage layout before decoding.')
}

export function decodeState(version, groups, keys, block) {
  checkRuntime(version)
  check(Array.isArray(groups) && groups.length === 1 && groups[0]?.block === block,
    'Storage response refers to the wrong block.')
  const changes = groups[0].changes
  check(Array.isArray(changes) && changes.length === keys.length &&
    changes.every(p => Array.isArray(p) && p.length === 2), 'Incomplete storage response.')
  const map = new Map(changes)
  check(keys.every(k => map.has(k)), 'Missing or duplicate storage key.')
  const raw = keys.map(k => map.get(k))
  const values = raw.map((v, i) => decode(v, layout[i][2]))
  return {runtime: version.specVersion, raw, values}
}

// One deterministic list of reads drives online capture and offline replay.
// Only the driver decides where responses come from. No file selects a service.
export function* search({netuid, field, range}) {
  const [start, end] = range
  const target = fieldIndex(field)
  check([netuid, start, end].every(Number.isSafeInteger) && netuid >= 0 && netuid <= 65535 &&
    start >= 0 && start < end && target > 0, 'Invalid subnet, setting or range.')
  const keys = storageKeys(netuid)
  function* identify(service, required) {
    check((yield [service, 'chain_getBlockHash', [0]]) === genesis, 'Wrong Finney genesis.')
    const head = hash(yield [service, 'chain_getFinalizedHead', []])
    const n = height(yield [service, 'chain_getHeader', [head]])
    check(n >= required, 'Height exceeds recorded finality.')
    return {head, n}
  }
  // A runtime upgrade may separate parent and child. One block has one runtime.
  const versions = new Map()
  function* state(service, block) {
    const version = yield [service, 'state_getRuntimeVersion', [block]]
    checkRuntime(version)
    check(!versions.has(block) || versions.get(block) === version.specVersion,
      'Two runtime versions recorded for the same block.')
    versions.set(block, version.specVersion)
    const groups = yield [service, 'state_queryStorageAt', [keys, block]]
    const snapshot = decodeState(version, groups, keys, block)
    check(snapshot.values[0] === true, 'Subnet existence is unconfirmed.')
    return snapshot
  }
  const probes = []
  function* sample(n) {
    const block = hash(yield ['archive', 'chain_getBlockHash', [n]])
    check(!versions.has(block), 'Same block hash returned for different heights.')
    const data = yield* state('archive', block)
    const obs = {height: n, hash: block, raw: data.raw[target], value: data.values[target]}
    probes.push(obs)
    return obs
  }
  yield* identify('archive', end)
  let left = yield* sample(start), right = yield* sample(end)
  const result = {netuid, field, range, archive_probes: probes, status: 'equal_endpoints'}
  const steps = [{left, right}]
  if (left.raw !== right.raw) {
    while (right.height - left.height > 1) {
      const mid = yield* sample(left.height + Math.floor((right.height - left.height) / 2))
      if (mid.raw === left.raw) left = mid
      else right = mid
      steps.push({left, right, mid})
    }
    for (const point of [left, right]) {
      const pair = []
      for (const service of providers) {
        const {head, n} = yield* identify(service, point.height)
        const digest = point.height === n ? head : hash(yield [service, 'chain_getBlockHash', [point.height]])
        check(digest === point.hash, 'Provider hash mismatch at block ' + point.height + '.')
        pair.push(yield* state(service, digest))
      }
      check(same(pair[0], pair[1]) && pair[0].raw[target] === point.raw,
        'Storage disagreement at block ' + point.height + '.')
    }
    const links = {}
    for (const provider of providers) {
      const header = yield [provider, 'chain_getHeader', [right.hash]]
      check(height(header) === right.height && header.parentHash === left.hash,
        'Broken parent link in the ' + provider + ' recording.')
      links[provider] = header.parentHash
    }
    Object.assign(result, {status: 'located', before: left, after: right, child_parent_hashes: links})
  }
  return {result, steps, versions}
}

export function replay(ticket) {
  const queues = ticket?.responses
  check(ticket?.format === 'subnet-checkpoint/ticket-1' && queues &&
    same(Object.keys(queues).sort(), providers) && providers.every(p => Array.isArray(queues[p])),
    'Choose a ticket-1 recording with both provider queues.')
  const saved = ticket.observation
  check(Array.isArray(saved?.range) && saved.range.length === 2, 'Missing search range.')
  const { netuid, field, range } = saved
  const counts = {archive: 0, onfinality: 0}
  function rpc(service, method, args) {
    const row = queues[service][counts[service]++]
    check(Array.isArray(row) && row.length === 3 && row[0] === method && same(row[1], args),
      service + ' request ' + counts[service] + ' does not match ' + method + '.')
    return row[2]
  }
  const operation = search({netuid, field, range})
  let step = operation.next()
  while (!step.done) step = operation.next(rpc(...step.value))
  const {result, steps, versions} = step.value
  check(providers.every(k => counts[k] === queues[k].length), 'Recording has unused responses.')
  check(same(result, saved), 'The reported outcome differs from the recorded responses.')
  return {result, steps, counts, versions}
}

// The search wire format stays unchanged. A matching pair can be checked
// independently when its two heights are consecutive. Wider ranges have gaps.
export function adjacentPair(result) {
  if (result.status === 'located') return result
  if (result.status !== 'equal_endpoints' || result.range[1] - result.range[0] !== 1) return null
  const [before, after] = result.archive_probes
  return {...result, before, after, relation:'equal_adjacent'}
}

// Join only the published cases. The event summary was decoded separately by
// verify_sn46_call.py. A ticket by itself contains no execution events.
export function matchesPublishedCall(r, call) {
  // The type is the force_proxy_type argument. An explicit null does not
  // identify the proxy's permission class. A missing field is different.
  return r?.status === 'located' && [3, 46, 120].includes(r.netuid) &&
    (r.netuid === 46 ? call?.proxy === undefined :
      call?.proxy?.method === 'Proxy.proxy' && call.proxy.type === (r.netuid === 120 ? 'Owner' : null) &&
      call.proxy.result === 'Ok' && Number.isSafeInteger(call.proxy.event_index) &&
      call.event_index < call.proxy.event_index && call.proxy.event_index < call.success_event_index) &&
    r.field === 'CommitRevealWeightsEnabled' &&
    r.before.value === true && r.after.value === false &&
    call?.genesis === genesis && call.height === r.after.height &&
    call.parent_hash === r.before.hash && call.block_hash === r.after.hash &&
    call.module === 'AdminUtils' && call.function === 'sudo_set_commit_reveal_weights_enabled' &&
    call.args?.netuid === r.netuid && call.args.enabled === false &&
    call.event === 'SubtensorModule.CommitRevealEnabled' &&
    same(call.event_values, [r.netuid, false]) &&
    same(call.providers, providers) &&
    [call.extrinsic_index, call.event_index, call.success_event_index,
      call.extrinsics_in_block, call.events_in_block].every(v => Number.isSafeInteger(v) && v >= 0) &&
    call.extrinsic_index < call.extrinsics_in_block &&
    call.event_index < call.success_event_index && call.success_event_index < call.events_in_block
}

// Read BTCLI numbers exactly. Decimal metadata is allowed. Even 0.0 is a
// type mismatch for an integer setting. The ticket reader stays integer-only.
export function parseCliText(text) {
  return parseDocument(text, true)
}
