import {inspectFiles, sampleMatches} from '../docs/runtime-view.mjs'
import {parseCliText, LIMIT} from '../docs/replay.mjs'
import {cases} from './runtime-data.mjs'

const $ = id => document.getElementById(id)
const names = ['commit_reveal_weights_enabled','weights_rate_limit','tempo']
const labels = ['Commit / reveal', 'Weight update limit', 'Tempo']
const format = value => value === true ? 'On' : value === false ? 'Off' :
  value === null ? 'Absent' : typeof value === 'number' ? value.toLocaleString('en-US') : String(value)
const el = (tag, text, cls) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}
const node = (cls,...children) => {
  const d = el('div', undefined, cls)
  d.append(...children)
  return d
}
const dataset = ['sn46','sn3','upgrade']
let active = null, report = null, serial = 0

function reveal(id, moveFocus = true) {
  const target = $(id)
  if (moveFocus) target.focus({preventScroll:true})
  const box = target.getBoundingClientRect()
  if (box.top < 0 || box.bottom > window.innerHeight) target.scrollIntoView({block:'start'})
}
function reset(message = '') {
  ++serial
  active = report = null
  $('save').disabled = true
  $('tryOther').onclick = $('tryAgain').onclick = null
  $('experiment').hidden = true
  $('evidenceCounts').hidden = true
  $('evidenceCounts').replaceChildren()
  $('selection').replaceChildren()
  $('result').hidden = true
  $('evidence').open = false
  $('coverage').open = false
  $('coverage').hidden = true
  $('hits').replaceChildren()
  $('hitlabel').textContent = ''
  for (const id of ['pair','settings','proof','outcome','reason','lesson','source','context']) $(id).replaceChildren()
  for (const key of dataset) $(key).setAttribute('aria-pressed','false')
  $('files').value = ''
  $('alert').hidden = !message
  $('alert').textContent = message
  $('notice').textContent = message ? '' : 'Comparison cleared.'
  if (message) reveal('alert')
}
function summary(r) {
  const [left,right] = r.blocks
  const matches = r.matching_heights
  const limit = r.reported_netuid !== undefined
    ? (r.cli_origin === 'simulated' ? 'This example' : 'The report') + ' names subnet ' +
      r.reported_netuid + '. Confirm the network and block hash separately.'
    : r.cli_origin === 'simulated'
      ? 'The report uses simulated values. A full BTCLI export lacks a block reference.'
      : 'These values cannot identify the network, subnet or block of origin.'
  if (r.review) return ['Check the recording', 'An explicit storage value differs from the runtime response. Ask for a fresh reading from both archives.']
  if (r.cli_origin === 'not_supplied') return ['Two blocks replayed', 'Both saved runtime responses agree at each block. Open a BTCLI file to compare its values.']
  if (!r.complete) {
    const count = names.filter(k => r.cli[k].reported).length
    return ['Partial report · ' + count + ' of 3 settings',
      (matches.length ? 'Reported values match ' + matches.map(format).join(' and ') + '. ' :
        'Neither block matches all the reported values. ') + limit]
  }
  if (matches.length === 2) return ['Both blocks match', 'The three values agree at both heights. They cannot distinguish the two blocks. ' + limit]
  if (!matches.length) return ['Neither block matches', 'Check the network, subnet and block before treating a mismatch as a fault. ' + limit]
  const other = left.height === matches[0] ? right : left
  const diff = names.filter(k => !r.cli[k].matching_heights.includes(other.height))
  const why = diff.length === 1 ? labels[names.indexOf(diff[0])] + ' is the only setting that differs between these blocks.' : diff.length + ' settings differ between these blocks.'
  return ['Values match block ' + format(matches[0]), why + ' ' + limit]
}

let sampleLibrary
function showCoverage(r) {
  sampleLibrary ??= dataset.map(id => inspectFiles(cases[id].ticket, cases[id].runtime))
  const comparison = sampleMatches(r, sampleLibrary)
  if (!comparison) return
  const {total, settings, hits} = comparison
  const scoped = r.reported_netuid !== undefined
  if (!total) return
  const counts = new Map()
  for (const sample of sampleLibrary) {
    if (scoped && r.reported_netuid !== sample.netuid) continue
    const id = sample.netuid
    const n = counts.get(id) || {total:0, matched:0}
    n.total += sample.blocks.length
    n.matched += hits.filter(hit => hit.netuid === id &&
      sample.blocks.some(b => b.height === hit.height)).length
    counts.set(id,n)
  }
  for (const [id,n] of counts) {
    const group = el('span','SN ' + id)
    const strip = el('span',undefined,'track')
    strip.setAttribute('aria-hidden','true')
    for (let i=0; i<n.total; i++) strip.append(el('i',undefined,i<n.matched ? 'yes' : ''))
    group.append(strip,el('b',n.matched + '/' + n.total))
    $('evidenceCounts').append(group)
  }
  $('evidenceCounts').hidden = false
  const label = settings === 3 ? 'All three values match ' : 'Partial report matches '
  $('hitlabel').textContent = label + hits.length + ' of ' + total + ' example blocks'
  const list = el('ul')
  for (const pt of hits)
    list.append(el('li', 'Subnet ' + pt.netuid + ' · Block ' + format(pt.height) + ' · v' + pt.runtime))
  if (hits.length) $('hits').append(list)
  $('hits').append(el('p', scoped
    ? 'Only recorded blocks for subnet ' + r.reported_netuid + ' are included. The reported subnet is unverified. Confirm the network and hash. The download covers the selected pair only.'
    : 'This checks only the six bundled blocks. A match cannot tell you which subnet produced a report. Ask for the network, subnet and block hash. The download covers the selected pair only.'))
  $('coverage').hidden = false
  return comparison
}

function highlight(pair, r, comparison) {
  if (!pair.id || r.review || r.cli_origin !== 'simulated' || !comparison) return
  const {hits,total,settings} = comparison
  const seen = [...new Set(hits.map(h => h.netuid))]
  if (settings === 3 && seen.length > 1) {
    $('outcome').textContent = hits.length + ' of ' + total + ' blocks match'
    $('reason').textContent = 'Commit/reveal ' + format(r.cli[names[0]].value).toLowerCase() +
      ', limit ' + format(r.cli[names[1]].value) + ' and tempo ' + format(r.cli[names[2]].value) +
      ' fit subnets ' + seen.join(' and ') + '. Ask for the network, subnet ID and block hash before choosing a ticket.'
  }
  if (settings === 1 && r.reported_netuid !== undefined) {
    $('outcome').textContent = 'Right subnet ID, block unknown'
    $('reason').textContent = 'The report names subnet ' + r.reported_netuid + '. Tempo ' +
      format(r.cli.tempo.value) + ' matches ' + hits.length + ' of ' + total +
      ' saved blocks for this subnet. Confirm the network and block hash before relying on the report.'
  }
  const other = r.netuid === 46 ? 3 : 46
  $('tryOther').textContent = 'Try a subnet ' + other + ' report'
  $('tryOther').onclick = () => demo(pair,'mismatch')
  $('tryAgain').hidden = settings === 3 && seen.length > 1
  $('tryAgain').onclick = () => { demo(pair,'second'); reveal('decision') }
  $('experiment').hidden = false
}

function draw(pair, r, caption) {
  reset()
  active = pair
  report = r
  $('save').disabled = false
  const [left,right] = r.blocks
  if (dataset.includes(pair.id)) $(pair.id).setAttribute('aria-pressed','true')
  const [title,reason] = summary(r)
  $('context').textContent = (r.cli_origin === 'simulated' ? 'Simulated report' :
    r.cli_origin === 'unknown' ? 'Local report' : 'No report') + '  /  ' +
    (pair.id ? 'Finney examples' : 'Local recording')
  $('selection').textContent = 'Selected ticket  /  Finney subnet ' + r.netuid
  $('outcome').textContent = title
  $('reason').textContent = reason
  $('result').querySelector('.banner').classList.toggle('caution',r.review || (r.cli_origin !== 'not_supplied' && !r.matching_heights.length))
  $('pair').replaceChildren(...r.blocks.map((block,i) => {
    const match = !r.review && r.matching_heights.includes(block.height)
    return node('block' + (match ? ' active' : ''),el('span',i ? 'Later' : 'Earlier'),
      el('strong',format(block.height)),el('span','v' + block.runtime + (match ? (r.complete ? ' · Match' : ' · Partial') : '')))
  }))
  $('source').textContent = caption
  const caps = ['Setting','BTCLI report',...r.blocks.map(b => 'Block ' + format(b.height))]
  const heading = node('line cap',...caps.map(k => el('div', k, 'cell')))
  heading.setAttribute('role', 'row')
  for (const cell of heading.children) cell.setAttribute('role', 'columnheader')
  $('settings').replaceChildren(heading)
  names.forEach((name,i) => {
    const cli = r.cli[name]
    const row = node('line',node('cell label',el('span',labels[i]),el('code',name)),
      node('cell cli',el('span','BTCLI report','mobile'),el('span',cli.reported ? format(cli.value) : 'Missing','num'),
        el('small',cli.reported ? (cli.matching_heights.length === 2 ? 'Matches both' : cli.matching_heights.length === 1 ? 'Matches one' : 'No match') : 'Not compared')))
    r.blocks.forEach((b,j) => {
      const v = b.fields[name]
      const mark = cli.matching_heights.includes(b.height)
      const cls = v.relation === 'different' ? ' warn' : mark && !r.review ? ' match' : ''
      const hint = v.relation === 'absent' ? 'No stored value' : 'Stored · ' + format(v.stored)
      row.append(node('cell'+cls,el('span',caps[2+j],'mobile'),el('span',format(v.effective),'num'),
        el('small',hint + (v.relation === 'different' ? ' · Review' : ''))))
    })
    row.setAttribute('role', 'row')
    for (const [index, cell] of Array.from(row.children).entries())
      cell.setAttribute('role', index ? 'cell' : 'rowheader')
    $('settings').append(row)
  })
  const rate = r.blocks.map(b => b.fields.weights_rate_limit)
  let lesson = 'Each block shows the runtime response above the stored value.'
  if (rate.every(v => v.relation === 'absent' && v.effective === 100)) {
    lesson = 'Both blocks return 100 for the weight update limit. Neither stores an override. Try the subnet 3 example to see the same number stored explicitly.'
  } else if (rate.every(v => v.relation === 'same' && v.effective === 100)) {
    lesson = 'Both blocks store 100 explicitly. Compare subnet 46, where the runtime returns 100 with no stored override.'
  }
  if (left.runtime !== right.runtime) lesson = 'The runtime changed from v' + left.runtime + ' to v' + right.runtime + '. ' + lesson
  $('lesson').textContent = lesson
  highlight(pair, r, showCoverage(r))
  $('controls').hidden = !pair.id
  $('proof').replaceChildren(el('p','Replayed from saved responses. V3 has two archive records per block. Storage has ' +
     (r.storage_sources === 2 ? 'two recorded providers.' : 'one recorded provider. The ticket samples adjacent heights and omits the parent check.') +
     ' No live query ran. No source has been authenticated. V3 payloads omit the type tag.'))
  for (const b of r.blocks) {
    $('proof').append(el('strong','Block ' + format(b.height) + ' · runtime ' + b.runtime),el('code',b.hash))
    for (const key of names) {
      const v = b.fields[key]
      $('proof').append(el('code',key + '  /  storage ' + (v.raw ?? 'absent') + '  /  V3 ' + v.payload))
    }
  }
  $('result').hidden = false
  $('notice').textContent = $('outcome').textContent + '. ' + caption
}

function demo(pair, kind) {
  try {
    const base = inspectFiles(pair.ticket,pair.runtime)
    if (kind === 'remove') return draw(pair,base,'No BTCLI report')
    const block = base.blocks[kind === 'first' ? 0 : 1]
    if (kind === 'detail' || kind === 'mismatch') {
      const other = base.netuid === 46 ? 3 : 46
      const netuid = kind === 'detail' ? base.netuid : other
      const value = block.fields.tempo.effective
      const text = JSON.stringify({netuid,name:'tempo',value})
      let r
      try {
        r = inspectFiles(pair.ticket,pair.runtime,text)
      } catch (err) {
        if (kind !== 'mismatch' || err.message !== 'The report and ticket name different subnets.') throw err
        const warning = 'Both subnets show tempo ' + format(value) +
          ', but the report names subnet ' + other + ' and the ticket names subnet ' + base.netuid +
          '. Choose the matching ticket before comparing.'
        rejectReport(pair, warning)
        $('outcome').textContent = 'Wrong subnet'
        $('context').textContent = 'Simulated report  /  Finney examples'
        $('reason').textContent = 'The ID in the report disagrees with this ticket. The values below come only from the saved blocks. Export is disabled.'
        const target = other === 3 ? 'sn3' : 'sn46'
        $('tryOther').textContent = 'Use subnet ' + other + ' ticket'
        $('tryOther').onclick = () => {
          const next = {...cases[target],id:target}
          try {
            const result = inspectFiles(next.ticket,next.runtime,text)
            result.cli_origin = 'simulated'
            draw(next,result,'Simulated BTCLI · tempo on subnet ' + other)
            reveal('decision')
          } catch { reset('Cannot compare the report with the selected ticket.') }
        }
        $('tryAgain').hidden = false
        $('tryAgain').onclick = () => {demo(pair,'second');reveal('decision')}
        $('experiment').hidden = false
        return
      }
      if (kind === 'mismatch') throw new Error('Cross-subnet check failed.')
      r.cli_origin = 'simulated'
      return draw(pair,r,'Simulated BTCLI · tempo on subnet ' + netuid)
    }
    const rows = names.map(key => ({hyperparameter:key,value:kind === 'different' && key === 'weights_rate_limit' ? 101 : block.fields[key].effective}))
    const r = inspectFiles(pair.ticket,pair.runtime,JSON.stringify(rows))
    r.cli_origin = 'simulated'
    draw(pair,r,kind === 'different' ? 'Simulated BTCLI · limit set to 101' : 'Simulated BTCLI · ' + (kind === 'first' ? 'earlier' : 'later') + ' values')
  } catch { reset('The embedded recordings failed replay. Open another pair.') }
}
for (const id of dataset) $(id).onclick = () => demo({...cases[id],id},'second')
for (const kind of ['first','second','different','detail','mismatch','remove']) $(kind).onclick = () => {
  if (active?.id) {
    demo(active,kind)
    if ($('alert').hidden && !$('result').hidden) reveal('decision')
  }
}
$('reset').onclick = () => reset()
$('pick').onclick = () => $('files').click()
$('files').onchange = e => { if (e.target.files.length) load(Array.from(e.target.files)) }
function rejectReport(pair, note) {
  draw(pair,inspectFiles(pair.ticket,pair.runtime),'No report applied')
  report = null
  $('save').disabled = true
  $('alert').textContent = note
  $('alert').hidden = false
  $('notice').textContent = ''
  $('outcome').textContent = 'Report rejected'
  $('reason').textContent = 'The saved blocks remain visible. No imported values were used.'
  $('result').querySelector('.banner').classList.add('caution')
  reveal('alert')
}

async function load(files) {
  const prior = active
  reset()
  const mine = serial
  const fail = 'Select a ticket and its matching runtime recording together. Optionally include a BTCLI report.'
  try {
    if (files.length < 1 || files.length > 3 || files.some(file => file.size > LIMIT || !file.size))
      throw new Error('Select one to three nonempty JSON files up to 1 MiB each.')
    $('notice').textContent = 'Reading files locally.'
    const texts = await Promise.all(files.map(async file => {
      const buf = await file.arrayBuffer()
      return new TextDecoder('utf-8',{fatal:true}).decode(buf)
    }))
    if (mine !== serial) return
    let cli = null, pair = {}
    for (const t of texts) {
      // Identify file roles without rounding u64 values. inspectFiles then
      // applies the stricter ticket reader to both evidence documents.
      const f = parseCliText(t)
      if (f?.format === 'subnet-checkpoint/ticket-1' && !pair.ticket) pair.ticket = t
      else if (f?.format === 'subnet-checkpoint/hyperparams-1' && !pair.runtime) pair.runtime = t
      else if (f && !Object.hasOwn(f,'format') && cli === null) cli = t
      else throw new Error(fail)
    }
    if (texts.length === 1 && cli !== null) pair = prior
    if (!pair?.ticket || !pair.runtime) throw new Error(fail)
    const r = inspectFiles(pair.ticket,pair.runtime,cli)
    const scope = r.reported_netuid !== undefined ? ' · reported subnet ' + r.reported_netuid : ''
    draw(pair,r,cli ? 'Local BTCLI' + scope + ' · origin unknown' : 'No BTCLI report')
    reveal('decision')
  } catch (err) {
    if (mine === serial) {
      const msg = /^(?:Wrong type or range for (?:tempo|weights_rate_limit|commit_reveal_weights_enabled)\.|Duplicate JSON field\.|Invalid or repeated BTCLI name\.|The report and ticket name different subnets\.|Archive responses disagree\.|Select one to three nonempty JSON files up to 1 MiB each\.)$/.test(err.message)
      if (prior && files.length === 1) {
        const note = (msg ? err.message : 'File rejected.') + ' The same block pair is ready. Choose a matching BTCLI report to try again.'
        rejectReport(prior, note)
      } else reset(msg ? err.message : 'Files rejected. ' + fail)
    }
  }
}
for (const ev of ['dragover','drop','dragleave']) window.addEventListener(ev,e => {
  e.preventDefault()
  document.body.classList.toggle('drag',ev === 'dragover')
  if (ev === 'drop') load(Array.from(e.dataTransfer.files))
})
$('save').onclick = () => {
  if (!report) return
  const blob = new Blob([JSON.stringify(report,null,2) + '\n'],{type:'application/json'})
  const link = el('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'subnet-' + report.netuid + (report.cli_origin === 'simulated' ? '-simulated' : '') + '-btcli-comparison.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href),30000)
}
demo({...cases.sn46,id:'sn46'},'second')
