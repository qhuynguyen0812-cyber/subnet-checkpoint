// Browser peer of review_queue.py. The file reader accepts byte buffers, never paths.
import { LIMIT, parseTicket } from './replay.mjs?v=finney602'
import { indexTicket, compareIndexed } from './compare.mjs?v=finney602'

export const MAX_FILES = 16

// Observation and response order matter. Object key order and annotations do not.
// Exact decimal integers avoid the rounding of u64 storage values by JSON.parse.
function canonical(x) {
  if (typeof x === 'bigint') return x.toString()
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']'
  if (x && typeof x === 'object') {
    return '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canonical(x[k])).join(',') + '}'
  }
  return JSON.stringify(x)
}

function readRecording(payload) {
  if (!(payload instanceof Uint8Array) || payload.byteLength > LIMIT) throw Error('Invalid size')
  const text = new TextDecoder('utf-8', {fatal:true}).decode(payload)
  const ticket = parseTicket(text)
  const index = indexTicket(ticket)
  return {index, key:canonical([ticket.observation, ticket.responses])}
}

export function checkCount(n) {
  if (!Number.isInteger(n) || n < 2 || n > MAX_FILES) throw RangeError('Choose 2 to 16 JSON tickets together.')
}

export function reviewQueue(payloads) {
  checkCount(payloads.length)
  const groups = new Map(), copies = new Map(), pairs = [], tickets = []
  for (let n = 0; n < payloads.length; n++) {
    const row = {id:n + 1}
    tickets.push(row)
    let record
    try { record = readRecording(payloads[n]) }
    catch {
      row.action = 'request_new_ticket'
      continue
    }
    if (copies.has(record.key)) {
      Object.assign(row, {action:'repeated_attachment', copy_of:copies.get(record.key)})
      continue
    }
    copies.set(record.key, row.id)
    const [summary] = record.index
    const action = summary.pair ? 'check_individually' :
      summary.range[1] - summary.range[0] === 1 ? 'equal_adjacent' : 'request_range'
    Object.assign(row, summary, {action})
    const scope = summary.netuid + '/' + summary.field
    if (!groups.has(scope)) groups.set(scope, [])
    groups.get(scope).push({id:row.id, index:record.index})
  }
  const disputed = new Set()
  for (const group of groups.values()) {
    for (const [n, a] of group.entries()) {
      for (const b of group.slice(n + 1)) {
        const {status,shared_heights,conflicts} = compareIndexed(a.index,b.index)
        const item = {ids:[a.id,b.id], status, shared_heights}
        if (status === 'inconclusive') {
          const where = action => item.ids.filter(id => tickets[id-1].action === action)
          item.equal_adjacent = where('equal_adjacent')
          item.unresolved_range = where('request_range')
        }
        if (status === 'conflict') {
          item.conflicts = conflicts
          disputed.add(a.id)
          disputed.add(b.id)
        }
        pairs.push(item)
      }
    }
  }
  // Do not merge connected components. A short recording can overlap conflicting
  // longer ones while missing the disputed point in both of its own comparisons.
  const suggestions = []
  for (const pair of pairs) {
    if (pair.status !== 'same_change') continue
    if (pair.ids.some(id => disputed.has(id))) {
      pair.withheld = true
      continue
    }
    suggestions.push(pair.ids)
    for (const id of pair.ids) tickets[id - 1].action = 'review_together'
  }
  for (const id of disputed) tickets[id - 1].action = 'check_disagreement'
  const actions = {}
  for (const {action} of tickets) actions[action] = (actions[action] || 0) + 1
  return {format:'subnet-checkpoint/queue-1', network:'Finney', evidence:'offline',
    requires_human_review:true, tickets, actions, possible_pairs:tickets.length*(tickets.length-1)/2,
    checked_pairs:pairs.length, pairs, suggestions}
}

// Build a small receipt from a strict allowlist. Never serialize files or replay objects.
// These are planning notes. They cannot stand in for a ticket or a fresh archive check.
export function shareReport(report, source) {
  if (!['sample','simulation','upgrade','local'].includes(source)) throw Error('Unknown evidence source')
  const tickets = report.tickets.map(({id, netuid, field, samples, reads, pair, range, action, copy_of}) => {
    const row = {id, action}
    if (copy_of) row.copy_of = copy_of
    if (netuid !== undefined) Object.assign(row,{netuid,field,samples,reads,
      boundary:pair ? pair.map(p => p.height) : null})
    if (action === 'equal_adjacent') row.equal_blocks = [range[0], range[1]]
    return row
  })
  const pairs = report.pairs.map(({ids, status, shared_heights, conflicts, withheld, equal_adjacent, unresolved_range}) => {
    const result = {ids, status, shared_heights}
    if (status === 'inconclusive') Object.assign(result, {equal_adjacent, unresolved_range})
    if (withheld) result.withheld = true
    if (conflicts) result.disagreements = conflicts.map(({fields,first,second}) => ({
      fields:fields.map(k => ({raw:'setting', hash:'block identity', runtime:'runtime', height:'height'})[k]),
      heights:[...new Set([first.height,second.height])]
    }))
    return result
  })
  return {format:'subnet-checkpoint/queue-note-1', network:'Finney', evidence:'offline', source,
    requires_human_review:true, checked_pairs:pairs.length, possible_pairs:report.possible_pairs,
    tickets, pairs, suggestions:report.suggestions}
}

export const names = {
  CommitRevealWeightsEnabled:'Commit/reveal', WeightsSetRateLimit:'Weight rate limit', Tempo:'Tempo'
}
export const labels = {
  equal_adjacent:'Check equal readings', review_together:'Inspect together', request_range:'Find differing readings', request_new_ticket:'Replace file',
  repeated_attachment:'Repeated file', check_disagreement:'Resolve conflict', check_individually:'Review separately'
}
export const origins = {
  upgrade:'SN46 · Two public recordings', sample:'Four public recordings', simulation:'Synthetic conflict exercise', local:'Local files'
}
export function pairReason(p) {
  if (p.withheld) return 'Hold this match. Another comparison conflicts.'
  if (p.status === 'conflict') return 'Disagreement in ' + p.disagreements.map(d =>
    d.fields.join(' and ') + ' at ' + d.heights.join(' / ')).join(', ') + '.'
  if (p.status === 'same_change') return 'Both recordings locate the same change.'
  if (p.status === 'inconclusive') {
    const notes = []
    const refs = ids => (ids.length===1?'input ':'inputs ')+ids.join(' and ')
    if (p.equal_adjacent?.length) notes.push('Consecutive readings match in '+refs(p.equal_adjacent)+'. No intervening block.')
    if (p.unresolved_range?.length) notes.push('Check the gap in '+refs(p.unresolved_range)+'. A change and reversal are possible.')
    return notes.join(' ') || 'At least one recording has matching endpoints.'
  }
  return 'The changes are at different block heights.'
}
export function markdown(note) {
  const lines = ['## Finney ticket review','',origins[note.source] + ' · Offline replay.',
    'Check trusted archive history before closing an issue. Input numbers follow selection order.','',
    '| Input | Subnet | Setting | Blocks | Next step |','| --- | --- | --- | --- | --- |']
  for (const t of note.tickets) {
    const action = labels[t.action] + (t.copy_of ? ' of input ' + t.copy_of : '')
    lines.push(['',t.id,t.netuid ?? '-',names[t.field] ?? '-',(t.boundary ?? t.equal_blocks)?.join(' → ') ?? '-',action,''].join(' | ').trim())
  }
  lines.push('','Compared ' + note.checked_pairs + ' of ' + note.possible_pairs + ' possible pairs.','')
  for (const p of note.pairs) lines.push('- Inputs ' + p.ids.join(' and ') + '. ' + pairReason(p))
  return lines.join('\n') + '\n'
}
