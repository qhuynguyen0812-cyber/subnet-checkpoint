import { capture, plan, TIMEOUT } from './capture.mjs?v=finney602'
import { LIMIT, parseTicket, replay, adjacentPair, matchesPublishedCall } from './replay.mjs?v=finney602'
import { compareArchives } from './live.mjs?v=finney602'

import { comparisonPanel } from './compare-panel.mjs?v=finney602'
import { brief } from './brief.mjs?v=finney602'

const el = id => document.getElementById(id)
const put = (id, value) => { el(id).textContent = value }
const fmt = n => n.toLocaleString('en-US')
const label = v => v === null ? 'Absent' : typeof v === 'boolean' ? (v ? 'Enabled' : 'Disabled') : fmt(v)
const titles = {CommitRevealWeightsEnabled: 'Commit/reveal for weights', Tempo: 'Tempo', WeightsSetRateLimit: 'Weight-setting rate limit'}
let current, original, loading = false, revision = 0
const publishedCalls = new Map()
// Fixed cases only. Never fetch a path supplied by a query, fragment or ticket.
const examples = new Map([[46, 'example'], [120, 'proxyCase'], [3, 'runtimeCase'], ['upgrade', 'upgradeCase'], ['upgrade602', 'upgrade602Case']])
const examplePath = id => id === 'upgrade602' ? 'sn46-upgrade-602.json' : id === 'upgrade' ? 'sn46-upgrade-601.json' : 'sn' + id + '-ticket.json'

let jumpToNote = location.hash === '#handoff'
let jumpToImpact = location.hash === '#impact'
let jumpToExecution = location.hash === '#execution'

// Load each public case once. Opening a local file never triggers a lookup.
function renderCall() {
  const c = publishedCalls.get(current?.result.netuid)
  const panel = el('execution')
  el('jump').hidden = panel.hidden = true
  if (!matchesPublishedCall(current?.result, c)) return
  put('callBlock', 'FINNEY  /  BLOCK ' + fmt(c.height))
  put('callIndex', 'Extrinsic ' + c.extrinsic_index)
  put('changeIndex', 'Event ' + c.event_index)
  put('successIndex', 'Event ' + c.success_event_index)
  const proxy = Boolean(c.proxy)
  const subnet = c.args.netuid
  const dispatch = !proxy ? 'AdminUtils set commit/reveal to false for subnet 46.'
    : c.proxy.type === null ? 'Proxy.proxy submitted the subnet 3 change without specifying a proxy type.'
    : 'An Owner proxy sent the disable call for subnet 120.'
  put('dispatch', dispatch)
  el('proxyStep').hidden = el('proxyTrial').hidden = !proxy
  put('outerResult', proxy ? 'The outer transaction succeeded.' : 'The direct call succeeded.')
  el('decoderLink').hash = subnet === 3 ? 'replay-three-runtimes' : proxy ? 'recheck-a-delegated-change' : 'which-call-changed-the-setting'
  if (proxy) showProxy(c, false)
  el('eventSource').href = 'sn' + c.args.netuid + '-call.json'
  el('impact').hidden = proxy
  el('jump').hidden = panel.hidden = false
  if (jumpToExecution) {
    jumpToExecution = false
    requestAnimationFrame(() => panel.scrollIntoView({block:'start'}))
  }
  if (jumpToImpact && !proxy) {
    jumpToImpact = false
    requestAnimationFrame(() => el('impact').scrollIntoView({block: 'center'}))
  }
}
// Keep recorded storage evidence separate from the optional execution evidence.
function showProxy(call, omitResult) {
  const candidate = structuredClone(call)
  if (omitResult) delete candidate.proxy
  const accepted = matchesPublishedCall(current.result, candidate)
  const index = call.proxy.event_index
  el('proxyStep').classList.toggle('missing', omitResult)
  put('proxyIndex', omitResult ? 'Simulation' : 'Event ' + index)
  put('innerResult', omitResult ? 'Event ' + index + ' omitted in this copy.' : 'ProxyExecuted returned Ok for the inner call.')
  put('proxyLimit', accepted
    ? 'Inner call confirmed. The proxy result links the recorded change to the delegated call. Try removing it from a copy.'
    : 'Attribution withheld. The setting still changed, but the outer success alone cannot confirm the inner call. The original recording is intact.')
  put('toggleEvidence', omitResult ? 'Restore event ' + index : 'Try without event ' + index)
}
el('toggleEvidence').onclick = () => {
  const call = publishedCalls.get(current?.result.netuid)
  if (!call?.proxy || !matchesPublishedCall(current?.result, call)) return
  showProxy(call, !el('proxyStep').classList.contains('missing'))
}
for (const netuid of examples.keys()) {
  if (typeof netuid !== 'number') continue
  fetch('./sn' + netuid + '-call.json').then(async res => {
    if (!res.ok) return
    publishedCalls.set(netuid, await res.json())
    if (current?.result.netuid === netuid) renderCall()
  }).catch(() => {}) // An unavailable event summary never invalidates a ticket.
}

function setCase(netuid, simulation = false) {
  for (const [id, button] of examples) el(button).setAttribute('aria-pressed', String(netuid === id))
  el('jump').hidden = true
  const link = el('exampleFile')
  link.hidden = !examples.has(netuid)
  if (link.hidden) {
    link.removeAttribute('href')
    link.textContent = ''
    return
  }
  link.href = examplePath(netuid)
  const name = netuid === 'upgrade602' ? 'SN46 v602 upgrade' : netuid === 'upgrade' ? 'SN46 upgrade' : 'SN' + netuid
  link.textContent = (simulation ? 'Download original ' : 'Download ') + name + ' JSON ↓'
}

const resetComparison = comparisonPanel(saveFile)
let active, note
function resetNote() {
  note = null
  el('handoff').hidden = true
  el('download').disabled = true
  el('preview').open = false
  el('handoff').removeAttribute('data-state')
  put('decision', '')
  put('note', '')
}
function showNote(check) {
  note = brief(current, check)
  put('note', note.text)
  put('decision', note.title + '. ' + note.action)
  el('handoff').dataset.state = note.state
  el('handoff').hidden = false
  el('download').disabled = false
}
el('download').onclick = () => {
  if (!note || active || !current) return
  saveFile(note.text, 'text/plain;charset=utf-8', note.filename)
}
function saveFile(text, type, filename) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([text], {type}))
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function clearLive() {
  resetNote()
  active?.abort()
  active = null
  for (const id of ['peerGrid', 'freshDetails']) el(id).hidden = true
  for (const id of ['outcome', 'archive', 'onfinality', 'evidence']) put(id, '')
  el('freshDetails').open = false
  el('readPair').textContent = 'Check both archives'
  el('fresh').removeAttribute('data-status')
}
function peerMessage(peer) {
  if (peer.status !== 'confirmed') {
    const where = peer.side ? ' at ' + fmt(adjacentPair(current.result)[peer.side].height) : ''
    return (peer.status === 'conflict' ? 'Conflict' : 'Incomplete') + ' · ' + peer.reason + where
  }
  return 'Match · ' + (peer.before.raw ?? 'Absent') + ' → ' + (peer.after.raw ?? 'Absent')
}
el('readPair').onclick = async () => {
  if (active) {
    clearLive()
    showNote()
    put('outcome', 'Check stopped. The recorded replay is unchanged.')
    return
  }
  if (!original || !current || !adjacentPair(current.result)) return
  clearLive()
  el('peerGrid').hidden = false
  put('readPair', 'Stop check')
  for (const id of ['archive', 'onfinality']) put(id, 'Connecting…')
  put('outcome', 'Checking both sources. This may take up to 30 seconds.')
  const run = active = new AbortController()
  const timer = setTimeout(() => run.abort(), 30000)
  try {
    const data = await compareArchives(original.ticket, {
      adjacent: true,
      signal: run.signal,
      progress: (id, n) => { if (active === run) put(id, fmt(n) + (n === 1 ? ' reply' : ' replies')) }
    })
    if (active !== run) return
    showNote(data)
    el('fresh').dataset.status = data.status
    for (const [id, peer] of Object.entries(data.peers)) put(id, peerMessage(peer))
    const summary = {
      confirmed: 'Both archives matched the recorded setting at both blocks.',
      incomplete: 'Check incomplete. At least one source could not confirm the pair. Try again or use the Python check below.',
      conflict: 'Conflict. Do not rely on these readings until you check the differing evidence.'
    }
    put('outcome', summary[data.status] + ' ' + data.checked_at.slice(11, 19) + ' UTC')
    put('evidence', JSON.stringify(data, (_, v) => typeof v === 'bigint' ? String(v) : v, 2))
    el('freshDetails').hidden = false
  } catch {
    if (active === run) {
      showNote()
      put('outcome', 'Unable to complete this check. Verify with Python below.')
    }
  } finally {
    clearTimeout(timer)
    if (active === run) {
      active = null
      put('readPair', 'Check again')
    }
  }
}

function add(parent, tag, content) {
  const item = document.createElement(tag)
  item.textContent = content
  parent.append(item)
  return item
}
function draw(steps, active, start, end) {
  const plot = el('plot')
  plot.replaceChildren()
  const pos = n => 15 + (n - start) / (end - start) * 450
  function line(x1, y1, x2, y2, stroke, width) {
    const mark = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    for (const [key, value] of Object.entries({x1,y1,x2,y2,stroke,'stroke-width':width,'stroke-linecap':'round'}))
      mark.setAttribute(key, value)
    plot.append(mark)
  }
  for (let i=0; i<=4; i++) line(15+i*112.5, 9, 15+i*112.5, 155, '#d7e1dd', 1)
  const size = Math.min(6, 95 / steps.length)
  steps.forEach(({left, right}, i) => {
    const y = 10 + (i + .5) * 144 / steps.length
    line(pos(left.height), y, pos(right.height), y,
      i === active ? '#c64b12' : i < active ? '#187d6c' : '#b8c9c4', size)
  })
}
function select(index) {
  const {steps, result} = current
  const {left, right, mid} = steps[index]
  const width = right.height-left.height
  el('slider').value = index+1
  el('slider').disabled = steps.length === 1
  el('prev').disabled = index === 0
  el('next').disabled = index === steps.length-1
  put('at', 'Step ' + (index+1) + ' of ' + steps.length + (mid ? ' · Probe ' + fmt(mid.height) : ' · Endpoints'))
  draw(steps, index, ...result.range)
  put('low', fmt(left.height))
  put('high', fmt(right.height))
  put('width', fmt(width+1) + ' blocks')
  const detail = mid ? 'The archive returned ' + (mid.raw ?? 'no stored value') +
    ' at this midpoint. It became the ' + (mid === left ? 'lower' : 'upper') + ' bound.' :
    result.status === 'located' ? 'The endpoints differ. Keep two different values while halving the search interval.' :
      width === 1 ? 'Both consecutive heights have the same stored value. There is no block between them.' :
      'Matching endpoints leave the interior unknown. The search stopped here.'
  put('probe', detail + (width === 1 && result.status === 'located' ? ' The two blocks are adjacent.' : ''))
}
function showVersions({result, versions}) {
  const samples = [...result.archive_probes].sort((a, b) => a.height - b.height)
  const list = el('versionList')
  list.replaceChildren()
  const unique = new Set()
  for (const point of samples) {
    const version = versions.get(point.hash)
    unique.add(version)
    const row = add(list, 'li', '')
    const height = add(row, 'span', fmt(point.height))
    if (result.status === 'located') {
      const side = point.hash === result.before.hash ? 'Parent' : point.hash === result.after.hash ? 'Child' : null
      if (side) {
        row.className = 'boundary'
        add(height, 'strong', side)
      }
    }
    add(row, 'small', 'v' + version)
    add(row, 'span', label(point.value))
  }
  put('versionSummary', 'The sampled blocks use ' +
    [...unique].map(v => 'v' + v).join(', ') + '.')
  el('runtimeDetails').open = false
}

function show(data, source, ticket) {
  resetComparison(ticket)
  const {result:r, counts, steps} = data
  current = data
  const id = [...examples.keys()].find(key => source === 'Example / ' + examplePath(key))
  const sample = examples.has(id)
  showVersions(data)
  setCase(id)
  renderCall()
  const found = r.status === 'located'
  clearLive()
  showNote()
  const pair = adjacentPair(r)
  const matching = pair && !found
  const {left, right} = steps.at(-1)
  el('fresh').hidden = !pair
  put('freshTitle', matching ? 'Can both archives confirm these readings?' : 'Do the archives still agree?')
  if (pair) put('freshScope', 'Check subnet ' + r.netuid + ' at blocks ' + fmt(left.height) + ' and ' + fmt(right.height) + '.')
  put('source', source)
  put('network', 'Finney / Subnet ' + r.netuid)
  put('verdict', found ? '✓ Consistent replay' : matching ? 'Matching stored values' : 'Inconclusive')
  put('field', titles[r.field])
  for (const [side, point, name] of [['left',left,found?'Parent':'Start'],['right',right,found?'Child':'End']]) {
    const version = matching ? ' · v' + data.versions.get(point.hash) : ''
    put(side+'Label', name+' · '+fmt(point.height)+version)
    put(side+'Val', label(point.value))
    put(side+'Bytes', point.raw ?? 'No stored override')
  }
  put('meaning', (found ? 'Both recordings agree on this change. Other changes in the range are possible.' :
    matching ? 'The stored value matches at consecutive heights. Only Opentensor was sampled in this ticket.' :
    'The stored endpoints match. Unsampled blocks may differ. Only Opentensor was queried.') +
    (left.raw === null || right.raw === null ? ' An absent entry may use a runtime default.' : ''))
  put('summary', fmt(r.archive_probes.length) + ' heights sampled across ' + fmt(r.range[1]-r.range[0]+1) + ' blocks.')
  el('slider').max = steps.length
  select(steps.length-1)
  const checks = el('checks')
  checks.replaceChildren()
  add(checks, 'li', 'Finney genesis and recorded finality')
  add(checks, 'li', counts.archive + ' Opentensor responses')
  if (found) {
    add(checks, 'li', counts.onfinality + ' OnFinality responses')
    add(checks, 'li', 'Both hashes, all four storage keys and parent link')
    const versions = [data.result.before, data.result.after].map(p => data.versions.get(p.hash))
    add(checks, 'li', 'Parent and child runtimes · ' + versions.join(' → '))
  }
  add(checks, 'li', 'Recomputed search matches the ticket')
  const example = sample && [3, 46].includes(r.netuid)
  if (example) el('sampleCheck').href = id === 'upgrade602' ? 'sn46-upgrade-602-check.json' : id === 'upgrade' ? 'sn46-upgrade-check.json' : 'sn' + r.netuid + '-live-check.json'
  el('pairCheck').hidden = !pair
  el('sampleCheck').hidden = !pair || !example
  put('pairHint', sample
    ? 'Check just these two blocks against both archives. Run this in the project folder with Python 3.10 or later.'
    : 'Save a copy as investigation.json in the project folder. Run this to check both blocks. Only block and storage queries go to the archives.')
  const path = sample ? 'docs/' + examplePath(id) : 'investigation.json'
  put('pairCommand', 'python verify_ticket.py ' + (matching ? '--adjacent ' : '') + path)
  put('command', ['python','locate_change.py',r.netuid,r.field,...r.range].join(' '))
  put('alterText', found ? 'Break one recorded parent link and see the check fail. Your file stays intact.' :
    'Change the reported outcome and see the check fail. Your file stays intact.')
  el('rows').replaceChildren()
  for (const item of r.archive_probes) {
    const row = add(el('rows'),'li',fmt(item.height) + ' · ' + label(item.value) + ' · ' + (item.raw ?? 'Absent'))
    add(row,'code',item.hash)
  }
  el('report').hidden = false
  if (jumpToNote) {
    jumpToNote = false
    el('preview').open = true
    requestAnimationFrame(() => el('handoff').scrollIntoView({block:'start'}))
  }
  el('error').hidden = true
}

function stop(reason, demo = false) {
  resetComparison(null)
  // The damaged copy is never a download. Keep only the verified example it came from.
  setCase(demo ? original?.example : null, demo)
  el('saveTicket').hidden = true
  clearLive()
  current = null
  el('fresh').hidden = true
  el('report').hidden = true
  el('error').hidden = false
  put('source', demo ? 'Altered copy · simulation' : 'No result')
  put('reason', reason)
  el('restore').hidden = !original
}
function evaluate(ticket, source, demo = false) {
  try { show(replay(ticket), source, ticket) }
  catch (e) { stop(e instanceof TypeError ? 'Malformed or incomplete ticket.' : e.message, demo) }
}
async function load(file, netuid = 46) {
  resetComparison(null)
  setCase(null)
  const filename = examplePath(examples.has(netuid) ? netuid : 46)
  resetRecording()
  clearLive()
  el('fresh').hidden = true
  const id = ++revision
  original = current = null
  el('report').hidden = el('error').hidden = true
  loading = true
  put('source', 'Reading ticket…')
  try {
    if (file && file.size > LIMIT) throw Error('Ticket exceeds 1 MiB.')
    const response = file || await fetch('./' + filename)
    if (!file && !response.ok) throw Error('Could not load the example. Try a local ticket.')
    const bytes = await response.arrayBuffer()
    if (id !== revision) return
    if (bytes.byteLength > LIMIT) throw Error('Ticket exceeds 1 MiB.')
    const ticket = parseTicket(new TextDecoder('utf-8', {fatal:true}).decode(bytes))
    const source = file ? 'Local file · ' + fmt(file.size) + ' bytes' : 'Example / ' + filename
    evaluate(ticket, source)
    if (current) {
      const example = !file && examples.has(netuid) ? netuid : null
      original = {ticket, source, example}
    }
  } catch (e) {
    if (id === revision) stop(e instanceof TypeError ? 'Could not read the recording. Choose a local UTF-8 ticket.' : e.message)
  } finally {
    if (id === revision) loading = false
  }
}
el('choose').onclick = () => el('file').click()
el('file').onchange = event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (file) load(file)
}
function switchCase(netuid) {
  jumpToExecution = jumpToImpact = jumpToNote = false
  toggleCapture(false)
  const href = netuid === 46 ? location.pathname : '?case=' + netuid
  history.replaceState(null, '', href)
  load(null, netuid)
}
for (const [id, button] of examples) el(button).onclick = () => switchCase(id)
el('slider').oninput = e => select(Number(e.target.value)-1)
el('prev').onclick = () => select(Number(el('slider').value)-2)
el('next').onclick = () => select(Number(el('slider').value))
el('break').onclick = () => {
  const copy = structuredClone(original.ticket)
  if (copy.observation.status === 'located') copy.responses.onfinality.at(-1)[2].parentHash = null
  else copy.observation.status = 'located'
  evaluate(copy, 'Simulation', true)
  el('restore').focus()
}
el('restore').onclick = () => {
  evaluate(original.ticket, original.source)
  if (download && current && original.ticket === download.ticket) {
    download.data = current
    el('saveTicket').hidden = false
  }
  el('break').focus()
}

// Captures can only begin here. A file or fragment must never start a read.
let recording, recordingTimer, download
function readForm() {
  function integer(id) {
    const text = el(id).value.trim()
    return /^[0-9]+$/.test(text) ? Number(text) : NaN
  }
  return {netuid:integer('netuid'), field:el('setting').value,
    range:[integer('startBlock'), integer('endBlock')]}
}
function describe() {
  const spec = readForm()
  const estimate = el('estimate')
  try {
    const {maximum} = plan(spec)
    estimate.removeAttribute('data-invalid')
    put('estimate', fmt(spec.range[1] - spec.range[0] + 1) + ' blocks · up to ' + maximum + ' read requests')
    put('recordCommand', ['python', 'ticket.py', 'capture', spec.netuid, spec.field, ...spec.range, '> investigation.json'].join(' '))
    el('fallback').hidden = false
    return spec
  } catch (error) {
    estimate.dataset.invalid = 'true'
    put('estimate', error.message)
    el('fallback').hidden = true
    put('recordCommand', '')
  }
}
function resetRecording() {
  clearTimeout(recordingTimer)
  recording?.abort()
  recording = download = null
  el('saveTicket').hidden = true
  el('recordStatus').removeAttribute('data-invalid')
  put('recordStatus', '')
  el('controls').disabled = el('preset').disabled = false
  el('meter').hidden = el('cancel').hidden = true
  el('record').hidden = false
}
function invalidate() {
  resetComparison(null)
  setCase(null)
  ++revision
  loading = false
  clearLive()
  current = original = null
  el('report').hidden = el('fresh').hidden = el('error').hidden = true
}
function change() {
  if (recording || download || current || original || loading) {
    invalidate()
    put('source','Run the new search or open a ticket.')
  }
  resetRecording()
  describe()
}
el('controls').oninput = change
el('preset').onclick = () => { el('search').reset(); change(); el('netuid').focus() }
function toggleCapture(open) {
  el('capture').hidden = !open
  el('newTicket').setAttribute('aria-expanded', String(open))
  put('newTicket', open ? 'Close search' : 'New ticket')
  if (open) describe()
}
el('newTicket').onclick = () => {
  if (recording) el('cancel').click()
  toggleCapture(el('capture').hidden)
  if (!el('capture').hidden) el('netuid').focus()
}
el('cancel').onclick = () => {
  if (!recording) return
  invalidate()
  resetRecording()
  put('source', 'No ticket saved')
  put('recordStatus', 'Stopped. Partial replies were discarded.')
  el('record').focus()
}
el('saveTicket').onclick = () => {
  if (!download || !current || current !== download.data || original?.ticket !== download.ticket || recording) return
  saveFile(download.text, 'application/json', download.filename)
}
el('search').onsubmit = async event => {
  event.preventDefault()
  if (recording || el('capture').hidden) return
  const spec = describe()
  if (!spec) {
    el('recordStatus').dataset.invalid = 'true'
    put('recordStatus', el('estimate').textContent)
    return
  }
  invalidate()
  resetRecording()
  const run = recording = new AbortController()
  const meter = el('meter')
  meter.max = plan(spec).maximum
  meter.value = 0
  meter.hidden = el('cancel').hidden = false
  el('record').hidden = el('controls').disabled = el('preset').disabled = true
  el('cancel').focus()
  put('source', 'Capturing a new ticket…')
  put('recordStatus', 'Checking Finney finality…')
  recordingTimer = setTimeout(() => run.abort(), TIMEOUT)
  try {
    const saved = await capture(spec, {signal: run.signal, progress({count, provider, method}) {
      if (recording !== run) return
      meter.value = count
      const phase = method === 'state_queryStorageAt' ? 'Read storage' : 'Checking blocks'
      put('recordStatus', phase + ' · ' + provider + ' · ' + count + (count === 1 ? ' reply' : ' replies'))
    }})
    if (recording !== run) return
    run.signal.throwIfAborted()
    const replies = meter.value
    resetRecording()
    const source = 'Captured here · ' + fmt(replies) + ' replies · ' + new Date().toISOString().slice(11,19) + ' UTC'
    show(saved.data, source, saved.ticket)
    original = {ticket:saved.ticket, source}
    download = saved
    el('saveTicket').hidden = false
    const r = saved.data.result
    put('recordStatus', (r.status === 'located'
      ? 'Both archives agree. ' + label(r.before.value) + ' → ' + label(r.after.value) +
        ' at block ' + fmt(r.after.height) + '.'
      : adjacentPair(r) ? 'Matching stored values one block apart. Only Opentensor was queried.'
      : 'Matching endpoints. Changes inside the range remain possible. Only Opentensor was queried.') +
      ' Replay passed. Save the JSON to share this recording.')
    el('saveTicket').focus({preventScroll:true})
    el('recordStatus').scrollIntoView({block:'nearest'})
    el('saveTicket').scrollIntoView({block:'nearest'})
  } catch (error) {
    if (recording !== run) return
    const timedOut = run.signal.aborted
    resetRecording()
    el('recordStatus').dataset.invalid = 'true'
    put('source', 'No ticket saved')
    put('recordStatus', timedOut ? 'Timed out after 90 seconds. Try a smaller range or the Python command.' :
      'Search stopped. ' + (error instanceof TypeError ? 'The archive response was incomplete.' : error.message))
    el('record').focus()
  }
}
if (location.hash === '#capture') toggleCapture(true)

const requested = new URLSearchParams(location.search).get('case')
load(null, [...examples.keys()].find(id => String(id) === requested) ?? 46)
