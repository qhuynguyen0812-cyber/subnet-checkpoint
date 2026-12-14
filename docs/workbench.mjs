import { LIMIT, parseTicket, replay, matchesPublishedCall } from './replay.mjs'

const el = id => document.getElementById(id)
const put = (id, value) => { el(id).textContent = value }
const fmt = n => n.toLocaleString('en-US')
const label = v => v === null ? 'Absent' : typeof v === 'boolean' ? (v ? 'Enabled' : 'Disabled') : fmt(v)
const titles = {CommitRevealWeightsEnabled: 'Commit/reveal for weights', Tempo: 'Tempo', WeightsSetRateLimit: 'Weight-setting rate limit'}
let current, original, revision = 0, publishedCall

let jumpToImpact = location.hash === '#impact'

// Load the public case once. Opening a local file never triggers a lookup.
function renderCall() {
  const c = publishedCall
  const panel = el('execution')
  panel.hidden = true
  if (!matchesPublishedCall(current?.result, c)) return
  put('callBlock', 'FINNEY  /  BLOCK ' + fmt(c.height))
  put('callIndex', 'Extrinsic ' + c.extrinsic_index)
  put('changeIndex', 'Event ' + c.event_index)
  put('successIndex', 'Event ' + c.success_event_index)
  panel.hidden = false
  if (jumpToImpact) {
    jumpToImpact = false
    requestAnimationFrame(() => el('impact').scrollIntoView({block: 'center'}))
  }
}
fetch('./sn46-call.json').then(async res => {
  if (!res.ok) return
  publishedCall = await res.json()
  renderCall()
}).catch(() => { publishedCall = undefined })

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
      'Matching endpoints leave the interior unknown. The search stopped here.'
  put('probe', detail + (width === 1 && result.status === 'located' ? ' The two blocks are adjacent.' : ''))
}
function show(data, source) {
  const {result:r, counts, steps} = data
  current = data
  renderCall()
  const found = r.status === 'located'
  const {left, right} = steps.at(-1)
  put('source', source)
  put('network', 'Finney / Subnet ' + r.netuid)
  put('verdict', found ? '✓ Consistent replay' : 'Inconclusive')
  put('field', titles[r.field])
  for (const [side, point, name] of [['left',left,found?'Parent':'Start'],['right',right,found?'Child':'End']]) {
    put(side+'Label', name+' · '+fmt(point.height))
    put(side+'Val', label(point.value))
    put(side+'Bytes', point.raw ?? 'No stored override')
  }
  put('meaning', (found ? 'Both recordings agree on this change. Other changes in the range are possible.' :
    'The stored endpoints match. Only the first archive was queried.') +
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
  }
  add(checks, 'li', 'Recomputed search matches the ticket')
  const example = source === 'Example / sn46-ticket.json'
  el('pairCheck').hidden = !found
  el('sampleCheck').hidden = !found || !example
  put('pairHint', example
    ? 'Check just these two blocks against both archives. Run this in the project folder with Python 3.10 or later.'
    : 'Save a copy as investigation.json in the project folder. Run this to check both blocks. Only block and storage queries go to the archives.')
  put('pairCommand', example ? 'python verify_ticket.py docs/sn46-ticket.json' : 'python verify_ticket.py investigation.json')
  put('command', ['python','locate_change.py',r.netuid,r.field,...r.range].join(' '))
  put('alterText', found ? 'Break one recorded parent link and see the check fail. Your file stays intact.' :
    'Change the reported outcome and see the check fail. Your file stays intact.')
  el('rows').replaceChildren()
  for (const item of r.archive_probes) {
    const row = add(el('rows'),'li',fmt(item.height) + ' · ' + label(item.value) + ' · ' + (item.raw ?? 'Absent'))
    add(row,'code',item.hash)
  }
  el('report').hidden = false
  el('error').hidden = true
}

function stop(reason, demo = false) {
  el('report').hidden = true
  el('error').hidden = false
  put('source', demo ? 'Altered copy · simulation' : 'No result')
  put('reason', reason)
  el('restore').hidden = !original
}
function evaluate(ticket, source, demo = false) {
  try { show(replay(ticket), source) }
  catch (e) { stop(e instanceof TypeError ? 'Malformed or incomplete ticket.' : e.message, demo) }
}
async function load(file) {
  const id = ++revision
  original = current = null
  el('report').hidden = el('error').hidden = true
  put('source', 'Reading ticket…')
  try {
    if (file && file.size > LIMIT) throw Error('Ticket exceeds 1 MiB.')
    const response = file || await fetch('./sn46-ticket.json')
    if (!file && !response.ok) throw Error('Could not load the example. Try a local ticket.')
    const bytes = await response.arrayBuffer()
    if (id !== revision) return
    if (bytes.byteLength > LIMIT) throw Error('Ticket exceeds 1 MiB.')
    const ticket = parseTicket(new TextDecoder('utf-8', {fatal:true}).decode(bytes))
    const source = file ? 'Local file · ' + fmt(file.size) + ' bytes' : 'Example / sn46-ticket.json'
    evaluate(ticket, source)
    if (current) original = {ticket, source}
  } catch (e) {
    if (id === revision) stop(e instanceof TypeError ? 'Could not read the recording. Choose a local UTF-8 ticket.' : e.message)
  }
}
el('choose').onclick = () => el('file').click()
el('file').onchange = event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (file) load(file)
}
el('example').onclick = () => load()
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
el('restore').onclick = () => { evaluate(original.ticket, original.source); el('break').focus() }
load()
