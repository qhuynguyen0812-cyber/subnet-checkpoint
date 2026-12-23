import { LIMIT, parseTicket } from './replay.mjs?v=finney602'
import { compareTickets } from './compare.mjs?v=finney602'

const el = id => document.getElementById(id)
const fmt = n => n.toLocaleString('en-US')
const messages = {
  same_change: ['Same change recorded', 'Both files agree on the parent and child, runtime and stored bytes. Check a trusted archive before closing the case.'],
  different_scope: ['Different questions', 'Choose the same subnet and setting in both files. No readings have been compared.'],
  different_change: ['Different changes', 'The searches ended at different block pairs. Keep the two incidents separate.'],
  inconclusive: ['No change to match', 'At least one search returned equal endpoints. Choose a range with different endpoint readings.'],
  conflict: ['Conflicting evidence', 'Keep the case open. Check the disputed readings with a trusted node.']
}
const fields = {hash:'block hash', raw:'stored bytes', runtime:'runtime', height:'height'}
const names = {Tempo:'Tempo', WeightsSetRateLimit:'Weight-setting rate limit', CommitRevealWeightsEnabled:'Commit/reveal'}
const equalNeighbors = file => !file.pair && file.range[1]-file.range[0]===1
const line = p => fmt(p.height) + '  ·  v' + p.runtime + '  ·  ' + (p.raw ?? 'absent')
function describe(id, file, label) {
  el(id+'Name').textContent = label
  el(id+'Scope').textContent = 'SN' + file.netuid + ' · ' + names[file.field]
  el(id+'Stats').textContent = fmt(file.range[1]-file.range[0]+1) + ' blocks · ' + file.samples + ' sampled · ' + file.reads + ' RPC replies'
  el(id+'Pair').textContent = file.pair ? file.pair.map(line).join('\n') :
    equalNeighbors(file) ? file.range.map(fmt).join(' → ') + ' · equal readings' : 'Matching endpoints'
}

export function comparisonPanel(save) {
  let base, generation = 0, output
  let deepLink = location.hash === '#compare'
  const panel = el('compare')
  // Fetch this fixed public example once with the page. A local file selection
  // never starts a lookup, even if the sample was unavailable.
  const sample = fetch('./sn46-browser.json').then(async res =>
    res.ok ? parseTicket(await res.text()) : null).catch(() => null)
  function reset() {
    ++generation
    output = null
    el('crossSave').disabled = true
    el('crossBody').hidden = true
    el('crossDetails').open = false
    el('crossDetails').hidden = true
    for (const id of ['crossTitle','crossAction','crossEvidence','crossShared','disputed']) el(id).textContent = ''
    panel.removeAttribute('data-result')
    return generation
  }
  function render(report, label) {
    let [title, action] = messages[report.status]
    const files = [report.first, report.second]
    if (report.status === 'inconclusive' && files.some(equalNeighbors)) {
      action = 'Equal readings at consecutive blocks leave no gap. Check both heights with trusted archives.'
      if (files.some(file => !file.pair && !equalNeighbors(file))) action += ' The wider interval is still unresolved.'
    }
    const n = report.shared_heights.length
    const shared = n + (n === 1 ? ' shared height' : ' shared heights')
    describe('leftCase', report.first, 'Current ticket')
    describe('rightCase', report.second, label)
    panel.dataset.result = report.status
    el('crossTitle').textContent = title
    el('crossAction').textContent = action
    el('crossShared').textContent = report.status === 'different_scope' ? 'Separate scopes' :
      shared + ' · ' + report.conflicts.length + (report.conflicts.length === 1 ? ' conflict' : ' conflicts')
    const issue = report.conflicts[0]
    if (issue) {
      const side = p => line(p) + '\n' + p.hash
      el('disputed').textContent = 'First difference in ' + issue.fields.map(k => fields[k]).join(', ') +
        '\nA  ' + side(issue.first) + '\nB  ' + side(issue.second)
    }
    output = JSON.stringify(report, null, 2) + '\n'
    el('crossEvidence').textContent = output
    el('crossSave').disabled = false
    el('crossDetails').hidden = false
    el('crossBody').hidden = false
  }
  async function compare(file) {
    if (!base) return
    const run = reset()
    el('crossTitle').textContent = 'Replaying both tickets…'
    try {
      if (file?.size > LIMIT) throw Error()
      const other = file ? parseTicket(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())) : await sample
      if (run !== generation) return
      if (!other) throw Error()
      render(compareTickets(base, other), file ? 'Second ticket' : 'Short SN46 example')
    } catch {
      if (run !== generation) return
      reset()
      panel.dataset.result = 'invalid'
      el('crossTitle').textContent = file ? 'Second ticket rejected' : 'Example unavailable'
      el('crossAction').textContent = file ? 'Open a valid ticket-1 JSON file up to 1 MiB. The current replay is unchanged.' :
        'Choose a second file from this device.'
    }
  }
  el('crossExample').onclick = () => compare()
  el('crossChoose').onclick = () => el('crossFile').click()
  el('crossFile').onchange = event => {
    const file = event.target.files[0]
    event.target.value = ''
    if (file) compare(file)
  }
  el('crossSave').onclick = () => {
    if (output && base) save(output, 'application/json', 'finney-comparison.json')
  }
  el('crossClear').onclick = reset
  return ticket => {
    reset()
    base = ticket
    panel.open = false
    if (deepLink && ticket) {
      deepLink = false
      panel.open = true
      compare()
      requestAnimationFrame(() => panel.scrollIntoView({block:'start'}))
    }
  }
}
