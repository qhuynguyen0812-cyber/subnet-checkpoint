// Read only the boundary reconstructed by replay(). No URL, method, key or
// header comes from a file. The caller must request this check explicitly.
import { replay, adjacentPair, genesis, hash, height, storageKeys, decodeState, fieldIndex, checkRuntime } from './replay.mjs?v=finney602'

export const endpoints = Object.freeze({
  archive: 'https://archive.chain.opentensor.ai',
  onfinality: 'https://bittensor-finney.api.onfinality.io/public'
})

async function probe(service, result, versions, signal, request, progress) {
  const out = { requests: 0 }
  const finish = (status, reason, side) => ({ ...out, status, reason, side })
  async function rpc(method, params) {
    signal.throwIfAborted()
    const id = ++out.requests
    const response = await request(endpoints[service], {
      method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
      referrerPolicy: 'no-referrer', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
    })
    if (!response.ok) throw Error('HTTP')
    const data = await response.json()
    if (data?.jsonrpc !== '2.0' || data.id !== id || !Object.hasOwn(data, 'result') || 'error' in data)
      throw Error('Invalid RPC response')
    progress(service, id)
    return data.result
  }
  try {
    const keys = storageKeys(result.netuid)
    const target = fieldIndex(result.field)
    if (target < 1) return finish('incomplete', 'Unknown setting')
    if (await rpc('chain_getBlockHash', [0]) !== genesis) return finish('incomplete', 'Wrong network')
    const head = hash(await rpc('chain_getFinalizedHead', []))
    const finalized = out.finalized_height = height(await rpc('chain_getHeader', [head]))
    if (finalized < result.after.height) return finish('incomplete', 'Archive behind')
    for (const side of ['before', 'after']) {
      const point = result[side]
      const digest = point.height === finalized ? head : hash(await rpc('chain_getBlockHash', [point.height]))
      out[side] = { hash: digest }
      if (digest !== point.hash) return finish('conflict', 'Different block hash', side)
      if (side === 'after') {
        const header = await rpc('chain_getHeader', [digest])
        if (height(header) !== point.height) return finish('incomplete', 'Wrong header height', side)
        out.parent_hash = hash(header.parentHash)
        if (out.parent_hash !== result.before.hash) return finish('conflict', 'Broken parent link', side)
      }
      const version = await rpc('state_getRuntimeVersion', [digest])
      checkRuntime(version)
      const groups = await rpc('state_queryStorageAt', [keys, digest])
      const state = decodeState(version, groups, keys, digest)
      Object.assign(out[side], { raw: state.raw[target], runtime: [version.specName, state.runtime] })
      if (state.runtime !== versions.get(digest)) {
        out.expected_runtime = [version.specName, versions.get(digest)]
        return finish('conflict', 'Different runtime version', side)
      }
      if (state.values[0] !== true) return finish('conflict', 'Subnet absent', side)
      if (state.raw[target] !== point.raw) return finish('conflict', 'Different stored value', side)
    }
    return finish('confirmed')
  } catch (error) {
    return finish('incomplete', signal.aborted ? 'Timed out or cancelled' :
      error?.message?.startsWith('Unrecognized runtime') ? 'Unknown runtime' : 'Read or decoding failed')
  }
}

export async function compareArchives(ticket, {
  request = fetch, signal = AbortSignal.timeout(30000), progress = () => {}, adjacent = false
} = {}) {
  const { result: saved, versions } = replay(ticket)
  const result = saved.status === 'located' || adjacent === true ? adjacentPair(saved) : null
  if (!result) return { status: 'no_boundary', peers: {} }
  const pairs = await Promise.all(Object.keys(endpoints).map(async name =>
    [name, await probe(name, result, versions, signal, request, progress)]))
  const states = pairs.map(([, peer]) => peer.status)
  const status = states.includes('conflict') ? 'conflict' :
    states.every(s => s === 'confirmed') ? 'confirmed' : 'incomplete'
  const { netuid, field, range, before, after } = result
  return { netuid, field, range, before, after, status,
    ...(result.relation ? {relation:result.relation} : {}), peers: Object.fromEntries(pairs),
    checked_at: new Date().toISOString() }
}
