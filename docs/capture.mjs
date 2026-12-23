// Act only on an explicit search. Files are consumed by replay(), never here.
import { LIMIT, hash, height, parseTicket, replay, search } from './replay.mjs?v=finney602'
import { endpoints } from './live.mjs?v=finney602'

export const MAX_DISTANCE = 65536
export const TIMEOUT = 90000
const REPLY_LIMIT = 131072
const names = {archive: 'Opentensor', onfinality: 'OnFinality'}

export function plan({netuid, field, range}) {
  if (!Array.isArray(range) || range.length !== 2) throw Error('Enter two block heights.')
  const [start, end] = range
  if (!Number.isSafeInteger(netuid) || netuid < 0 || netuid > 65535)
    throw Error('Enter a subnet number from 0 to 65,535.')
  if (![start, end].every(Number.isSafeInteger) || start < 0 || start >= end)
    throw Error('Use whole block heights with the start below the end.')
  if (end - start > MAX_DISTANCE) throw Error('Choose blocks at most 65,536 apart.')
  const spec = {netuid, field, range: [start, end]}
  const operation = search(spec)
  const first = operation.next() // validate the selected setting before any network access
  // Identity (3), probes (3 each), independent reads (4 × 6), parents (2).
  return {operation, first, maximum: 35 + 3 * Math.ceil(Math.log2(end - start))}
}

// The file contains only fields needed for replay. Drop digests, API lists
// and extensions that can vary by service or reveal request metadata.
function compact(method, value) {
  if (method === 'chain_getHeader') {
    height(value)
    const header = {number: value.number}
    if (Object.hasOwn(value, 'parentHash')) header.parentHash = hash(value.parentHash)
    return header
  }
  if (method === 'state_getRuntimeVersion')
    return {specName: value?.specName, specVersion: value?.specVersion}
  if (method === 'state_queryStorageAt' && Array.isArray(value))
    return value.map(group => ({block: group?.block, changes: group?.changes}))
  return value
}

// A u64 is a JSON integer in ticket-1. Avoid floating-point round trips,
// string placeholders and reliance on the browser supporting JSON.rawJSON.
function encode(value) {
  if (typeof value === 'bigint') return value.toString()
  if (Array.isArray(value)) return '[' + value.map(encode).join(',') + ']'
  if (value && typeof value === 'object') return '{' + Object.entries(value)
    .map(([key, v]) => JSON.stringify(key) + ':' + encode(v)).join(',') + '}'
  return JSON.stringify(value)
}

async function limitedBody(response) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', {fatal:true})
  let bytes = 0, text = ''
  try {
    while (true) {
      const {value, done} = await reader.read()
      if (done) break
      if ((bytes += value.byteLength) > REPLY_LIMIT) {
        await reader.cancel()
        throw Error('Oversized reply')
      }
      text += decoder.decode(value, {stream:true})
    }
    return parseTicket(text + decoder.decode())
  } finally { reader.releaseLock() }
}

async function read(service, id, method, params, request, signal) {
  let data
  try {
    const response = await request(endpoints[service], {
      method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
      referrerPolicy: 'no-referrer', signal, headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({jsonrpc: '2.0', id, method, params})
    })
    if (!response.ok) throw Error('HTTP')
    data = await limitedBody(response)
  } catch {
    signal.throwIfAborted()
    throw Error(names[service] + ' did not return a usable reply. Retry later or use the Python command.')
  }
  if (data?.jsonrpc !== '2.0' || data.id !== id || !Object.hasOwn(data, 'result') || 'error' in data)
    throw Error(names[service] + ' could not confirm this read. Historical state may be unavailable.')
  return compact(method, data.result)
}

export async function capture(spec, {
  signal = AbortSignal.timeout(TIMEOUT), request = fetch, progress = () => {}
} = {}) {
  const {operation, first, maximum} = plan(spec)
  const responses = {archive: [], onfinality: []}
  let count = 0, step = first
  while (!step.done) {
    signal.throwIfAborted()
    if (++count > maximum) throw Error('Read limit exceeded.')
    const [service, method, params] = step.value
    const value = await read(service, count, method, params, request, signal)
    signal.throwIfAborted()
    responses[service].push([method, params, value])
    step = operation.next(value)
    progress({count, maximum, provider: names[service], method})
  }
  signal.throwIfAborted()
  const observation = step.value.result
  const text = encode({format: 'subnet-checkpoint/ticket-1', observation, responses}) + '\n'
  if (new TextEncoder().encode(text).length > LIMIT) throw Error('Recording exceeds 1 MiB.')
  const ticket = parseTicket(text)
  const data = replay(ticket)
  const {netuid, field, range} = observation
  return {ticket, data, text, filename: ['finney',netuid,field,...range].join('-') + '.json'}
}
