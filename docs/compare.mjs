// Keep the wire format in step with compare_tickets.py. Both inputs are
// replayed here. Caller-supplied summaries never become comparison evidence.
import { replay } from './replay.mjs?v=finney602'

export function indexTicket(ticket) {
  const {result: r, versions, counts} = replay(ticket)
  const points = new Map(r.archive_probes.map(({height, hash, raw}) =>
    [height, {height, hash, runtime: versions.get(hash), raw}]))
  const pair = r.status === 'located' ? [points.get(r.before.height), points.get(r.after.height)] : null
  return [{netuid: r.netuid, field: r.field, range: [...r.range], samples: points.size,
    reads: counts.archive + counts.onfinality, pair}, points]
}

export function compareTickets(first, second) {
  return compareIndexed(indexTicket(first), indexTicket(second))
}

// Only call with results produced by indexTicket after full replay.
export function compareIndexed([a, left], [b, right]) {
  const report = {format: 'subnet-checkpoint/comparison-1', network: 'Finney', evidence: 'offline',
    first: a, second: b, shared_heights: [], conflicts: []}
  if (a.netuid !== b.netuid || a.field !== b.field)
    return {...report, status: 'different_scope'}
  const heights = [...left.keys()].sort((x, y) => x - y)
  for (const h of heights) {
    if (!right.has(h)) continue
    report.shared_heights.push(h)
    const x = left.get(h), y = right.get(h)
    const fields = ['hash', 'runtime', 'raw'].filter(k => x[k] !== y[k])
    if (fields.length) report.conflicts.push({fields, first:x, second:y})
  }
  const other = new Map([...right.values()].map(p => [p.hash, p]))
  for (const h of heights) {
    const x = left.get(h), y = other.get(x.hash)
    if (y && h !== y.height) report.conflicts.push({fields:['height'], first:x, second:y})
  }
  // All shared values already match if there is no conflict. The two parent
  // links were checked by replay, so equal child heights identify the pair.
  report.status = report.conflicts.length ? 'conflict' :
    !a.pair || !b.pair ? 'inconclusive' :
    a.pair[1].height === b.pair[1].height ? 'same_change' : 'different_change'
  return report
}
