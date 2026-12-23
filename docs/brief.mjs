// Inputs come from replay() and compareArchives() in this tab. Never serialize
// the original ticket, user notes, service errors, file name or raw responses.
import { adjacentPair } from './replay.mjs?v=finney602'

const actions = {
  matching: ['Matching values one block apart', 'Check both archives to verify the stored values and parent link.'],
  replay: ['Recording only', 'Check both archives before relying on this pair.'],
  inconclusive: ['Matching endpoints', 'Sample a narrower interval. Changes inside the range remain possible.'],
  confirmed: ['Both archives matched', 'Cite the two hashes below. Check events separately to attribute a cause.'],
  conflict: ['Conflict', 'Hold this conclusion. Compare the disputed block with a trusted node.'],
  incomplete: ['Incomplete check', 'Retry with historical state available. A missing response leaves the pair unconfirmed.']
}
const readings = ['before', 'after']
const services = [['archive','Opentensor'], ['onfinality','OnFinality']]
function matches(r, check) {
  return check.netuid === r.netuid && check.field === r.field &&
    r.range.every((v,i) => v === check.range[i]) &&
    readings.every(side => ['height','hash','raw'].every(k => r[side][k] === check[side][k]))
}
function reading(point) {
  const shown = point.raw === null ? 'absent (runtime default possible)' :
    (typeof point.value === 'boolean' ? (point.value ? 'enabled' : 'disabled') : String(point.value)) +
      ' (' + point.raw + ')'
  return point.height + '  ' + shown + '\n  ' + point.hash
}
function peerLine(name, peer, r) {
  if (peer.status === 'confirmed') return name + ' matched both blocks and their parent link.'
  const point = readings.includes(peer.side) ? r[peer.side] : null
  const block = point ? ' at ' + point.height : ''
  const conflict = peer.status === 'conflict'
  const observed = peer[peer.side]
  let detail = ''
  if (conflict && point && peer.reason === 'Different stored value')
    detail = ' (expected ' + (point.raw ?? 'absent') + ', saw ' + (observed.raw ?? 'absent') + ')'
  if (conflict && point && peer.reason === 'Different runtime version')
    detail = ' (expected ' + peer.expected_runtime[1] + ', saw ' + observed.runtime[1] + ')'
  if (conflict && point && peer.reason === 'Different block hash') detail = ' (saw ' + observed.hash + ')'
  return name + ' ' + peer.status + block + ' — ' + peer.reason + detail
}

export function brief({result:r, counts, versions}, check = null) {
  const located = r.status === 'located'
  const pair = adjacentPair(r)
  const matching = Boolean(pair && !located)
  if (check && (!pair || pair.relation !== check.relation || !matches(pair, check))) throw Error('The comparison belongs to another search.')
  let state = located ? 'replay' : matching ? 'matching' : 'inconclusive'
  if (check) {
    const states = services.map(([key]) => check.peers[key].status)
    state = states.includes('conflict') ? 'conflict' :
      states.every(s => s === 'confirmed') ? 'confirmed' : 'incomplete'
    if (state !== check.status || !Number.isFinite(Date.parse(check.checked_at))) throw Error('Invalid comparison.')
  }
  const [title, action] = matching && state === 'confirmed'
    ? ['Both archives matched', pair.before.raw === null
      ? 'Both entries are absent. Check the default in each runtime.'
      : 'Both heights have the same stored value. No setting change was observed between them.']
    : actions[state]
  const points = located ? [r.before, r.after] : r.archive_probes.slice(0, 2)
  const lines = [
    'Finney / Subnet ' + r.netuid + ' / ' + r.field,
    title.toUpperCase(), action, '',
    'RECORDED EVIDENCE',
    'Range ' + r.range.join(' to ') + ' · ' + r.archive_probes.length + ' sampled heights',
    'Replies from Opentensor ' + counts.archive + ' / OnFinality ' + counts.onfinality,
    located ? 'One adjacent change. Other changes may exist.' : 'Equal endpoints. Only Opentensor was sampled.',
    'Runtime versions by block: ' + points.map(p => versions.get(p.hash)).join(' → '),
    ...points.map(reading), '',
    'NETWORK CHECK'
  ]
  if (check) {
    lines.push(new Date(check.checked_at).toISOString())
    for (const [key, name] of services) lines.push(peerLine(name, check.peers[key], pair))
  } else lines.push(pair ? 'No fresh comparison included.' : 'No adjacent pair to check.')
  lines.push('', 'REPRODUCE FROM THE PROJECT FOLDER',
    ['python', 'locate_change.py', r.netuid, r.field, ...r.range].join(' '),
    'This unsigned note covers stored settings only. Verify independently before acting.', '')
  return {state, title, action, text: lines.join('\n'),
    filename: ['finney', r.netuid, r.field, points[1].height, state].join('-') + '.txt'}
}
