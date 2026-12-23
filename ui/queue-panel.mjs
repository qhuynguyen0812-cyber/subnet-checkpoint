import { LIMIT } from '../docs/replay.mjs?v=finney601'
import { checkCount, reviewQueue, shareReport, pairReason, markdown, names, labels, origins } from '../docs/review-queue.mjs'
import { demos } from './embedded.mjs'

const $ = id => document.getElementById(id)
const write = (id,t) => { $(id).textContent=t }
const show = (id,visible=true) => { $(id).hidden=!visible }
const tag = n => String(n).padStart(2,'0')
const block = n => n.toLocaleString('en-US')
const exact = (n,s) => n+' '+(n===1?s:s==='recorded reply'?'recorded replies':s+'s')
const el = (name,cls='',text='') => {
  const v=document.createElement(name)
  if (cls) v.className=cls
  if (text) v.textContent=text
  return v
}
const svgNode = (type,attr,text) => {
  const v=document.createElementNS('http://www.w3.org/2000/svg',type)
  for (const [k,x] of Object.entries(attr)) v.setAttribute(k,String(x))
  if (text) v.textContent=text
  return v
}
let revision=0, current=null, localNames=[]
function reset(source) {
  revision++
  current=null
  write('changeNotice','')
  localNames=[]
  for(const id of ['output','error','empty','names']) show(id,false)
  for(const id of ['sheet','pairs','chart','announce','error','origin','outcome','explain','metric','count','compared']) write(id,'')
  for(const key of ['sample','simulation','upgrade']) $(key).setAttribute('aria-pressed',String(key===source))
  $('names').setAttribute('aria-pressed','false')
  write('names','Show filenames')
  $('files').value=''
  for (const id of ['saveMd','saveJson']) $(id).disabled=true
  $('drop').classList.remove('drag')
  return revision
}

function reading(field,raw) {
  if(raw===null) return 'No stored value'
  if(field==='CommitRevealWeightsEnabled') return raw==='0x01'?'On':'Off'
  return BigInt('0x'+raw.slice(2).match(/../g).reverse().join('')).toLocaleString('en-US')
}
function verdict(note,report) {
  const rows=note.tickets
  const broken=rows.filter(r=>r.action==='request_new_ticket').length
  const repeated=rows.filter(r=>r.copy_of).length
  const conflicts=note.pairs.filter(p=>p.status==='conflict')
  const held=note.pairs.filter(p=>p.withheld).length
  const consecutive=rows.find(t=>t.action==='equal_adjacent')
  const match=note.suggestions[0]
  const problem=conflicts[0]?.disagreements[0]
  const inputs=conflicts[0]?.ids||match
  const pair=inputs?.map(id=>rows[id-1])
  let title,detail
  if (problem) {
    title='Check inputs '+inputs.join(' and ')+' first'
    const diff=report.pairs.find(p=>p.status==='conflict').conflicts[0]
    const where=problem.heights.map(block).join(' / ')
    detail=problem.fields.length===1&&problem.fields[0]==='setting'?
      'At block '+where+', '+names[pair[0].field].toLowerCase()+' reads '+reading(pair[0].field,diff.first.raw)+' in input '+inputs[0]+' and '+reading(pair[1].field,diff.second.raw)+' in input '+inputs[1]+'. ':
      'The recordings disagree on '+problem.fields.join(' and ')+' at block '+where+'. '
    if (held) detail+=exact(held,'matching pair')+(held===1?' is':' are')+' on hold. '
    if (conflicts.length>1) detail+='Review all '+conflicts.length+' conflicts below.'
    else if (note.source==='simulation') detail+='Input 2 only covers blocks 10 and 11. It cannot resolve this conflict.'
    else detail+='Verify this point independently.'
  } else if (match) {
    const t=rows[match[0]-1]
    title=note.suggestions.length===1?'Inspect inputs '+match.join(' and ')+' together':exact(note.suggestions.length,'pair')+' to inspect'
    detail='Inputs '+match.join(' and ')+' show the same '+names[t.field].toLowerCase()+' change on subnet '+t.netuid+' at block '+block(t.boundary[1])+'. '
    if (note.source==='sample') detail+='It switched from on to off. Inputs 2 and 4 cover other subnets.'
    else detail+='Confirm the change before linking reports.'
  } else if(broken===rows.length) {
    title='Request new tickets'
    detail='None of these files replayed. Use complete UTF-8 ticket-1 captures up to 1 MiB each.'
  } else if (rows.length-broken-repeated===1 && repeated) {
    title='One distinct recording'
    detail='A repeated attachment adds no independent evidence. Ask for a second recording of the same setting.'
  } else if (rows.some(t=>t.action==='request_range')) {
    title='Look for different readings'
    detail='Equal endpoint values can hide changes in between. Ask for two heights showing different readings.'
  } else {
    if (consecutive) {
      title=note.source==='upgrade'?'The runtime changed. The stored setting stayed off.':'Check the two consecutive readings'
      detail=note.source==='upgrade'?
        'Input 1 records a change at block 9,650,157. Input 2 records the same bytes at 9,773,891 and 9,773,892 as Finney moved to 601. Check both heights against trusted archives.':
        'Input '+consecutive.id+' records equal storage at consecutive heights. Check both blocks against trusted archives. There is no gap to search.'
    } else {
    title='Keep these reports separate'
    detail=note.checked_pairs?'These recordings do not locate the same change. Inspect the pair evidence below.':
      'No two readable, distinct tickets have the same subnet and setting.'
    }
  }
  if (broken && broken<rows.length) detail+=' Replace '+exact(broken,'unreadable input')+'.'
  $('hero').classList.toggle('warn',Boolean(problem||broken))
  write('origin',origins[note.source]+' · '+(note.source==='simulation'?'Practice only':'Finney'))
  write('outcome',title)
  write('explain',detail)
  write('metric',exact(rows.length,'input')+'  ·  '+exact(rows.length-broken-repeated,'distinct recording')+
    '  ·  '+note.checked_pairs+' of '+note.possible_pairs+' pairs checked')
  diagram(note,pair,problem)
}

function diagram(note,pair,problem) {
  const place=$('chart')
  const svg=svgNode('svg',{viewBox:'0 0 350 133','aria-hidden':'true'})
  const ink=problem?'#ffbb97':'#b7f2b7', soft='#d2e4dc'
  const text=(x,y,t,c=soft,size=13,anchor='start')=>svg.append(svgNode('text',
    {x,y,fill:c,'font-size':size,'font-weight':550,'text-anchor':anchor,'font-family':'Consolas, monospace'},t))
  const line=(x1,y1,x2,y2,c,thick=2)=>svg.append(svgNode('line',{x1,y1,x2,y2,stroke:c,'stroke-width':thick,'stroke-linecap':'round'}))
  const dot=(cx,cy,r,fill)=>svg.append(svgNode('circle',{cx,cy,r,fill}))
  let caption
  if(pair) {
    const [first,second]=pair
    const h=problem?.heights||first.boundary
    text(8,16,'INPUT');text(340,16,problem?'DISPUTED BLOCK':'SHARED BLOCKS',ink,12,'end')
    const labels=h.length===1?[236]:[152,293]
    const font=Math.min(15,Math.floor(142/Math.max(...h.map(n=>block(n).length))/.64))
    labels.forEach((x,i)=>text(x,43,block(h[i]),'#ffffff',font,'middle'))
    for(const [i,row] of pair.entries()) {
      const y=72+i*39
      text(10,y+5,'#'+tag(row.id),'#ffffff',16)
      line(66,y,338,y,'#cbded34f')
      if(!problem) line(152,y,293,y,ink,3)
      for(const [k,x] of labels.entries()) {
        if(problem && h.length===2 && i!==k) continue
        dot(x,y,11,ink+'30')
        if(problem) {
          line(x-4,y-4,x+4,y+4,ink,2.8)
          line(x-4,y+4,x+4,y-4,ink,2.8)
        } else dot(x,y,5.5,ink)
      }
    }
    caption=problem?'Check the disputed point on subnet '+first.netuid+'.':
      'Same two blocks across '+first.samples+' and '+second.samples+' sampled heights.'
  } else if (note.source==='upgrade') {
    text(8,17,'SUBNET 46');text(341,17,'COMMIT/REVEAL',ink,12,'end')
    line(75,78,275,78,ink,2)
    for (const [i,height] of note.tickets[1].equal_blocks.entries()) {
      const x=i?275:75
      text(x,48,'v'+(600+i),'white',16,'middle')
      dot(x,78,17,ink)
      text(x,82,'OFF','#113d37',12,'middle')
      text(x,120,block(height),'white',14,'middle')
    }
    caption='Input 2 · Consecutive blocks. No intervening height.'
  } else {
    text(8,19,'INPUTS');text(338,19,'REVIEW STATUS',ink,12,'end')
    const rows=note.tickets
    const width=Math.min(55,310/rows.length)
    for (const [i,t] of rows.entries()) {
      const x=175+(i-(rows.length-1)/2)*width
      const label=t.action==='request_new_ticket'?'×':t.copy_of?'=':t.action==='request_range'?'?':t.action==='equal_adjacent'?'≈':'•'
      const color=label==='×'?'#ffbf91':ink
      line(x,45,x,67,color,Math.min(width*.7,26))
      text(x,92,label,color,16,'middle')
      text(x,117,String(t.id),'white',12,'middle')
    }
    caption='• Separate   = Copy   ? Gap   × Replace'+(rows.some(t=>t.equal_blocks)?'   ≈ Equal readings':'')
  }
  place.replaceChildren(svg,el('figcaption','',caption))
}

function follow(t,note) {
  switch(t.action) {
    case 'request_new_ticket': return 'Ask for a complete, unedited ticket-1 JSON export, up to 1 MiB. Broken, unreadable, or unsupported recordings cannot supply evidence.'
    case 'repeated_attachment': return 'The same observations and recorded responses appeared in input '+t.copy_of+'. Follow that input’s decision.'
    case 'check_disagreement': return 'Compare the conflicting heights with a trusted archive. Keep this input apart until the discrepancy is resolved.'
    case 'equal_adjacent': return 'Both blocks recorded the same storage bytes or both lacked a value. Check each block with a trusted archive. A runtime default can change even when storage is absent.'
    case 'request_range': return 'Ask for two heights where the setting differs. Equal readings at both ends do not exclude a change and reversal.'
    case 'review_together': {
      const others=note.suggestions.filter(ids=>ids.includes(t.id)).flat().filter(i=>i!==t.id)
      return 'Inspect alongside '+(others.length===1?'input ':'inputs ')+others.join(', ')+'. Check independent archive history before linking the reports.'
    }
    default:return note.pairs.some(p=>p.withheld&&p.ids.includes(t.id))?
      'Another report conflicts with a potential match. Treat this evidence separately.':'Check the subnet and these blocks independently.'
  }
}
function ticketRows(note,visibleNames=false) {
  const open=new Set([...$('sheet').querySelectorAll('details[open]')].map(v=>Number(v.dataset.id)))
  const header=el('div','line')
  header.setAttribute('aria-hidden','true')
  for(const s of ['Input','Subnet and setting','Adjacent blocks','Next step','']) header.append(el('span','',s))
  $('sheet').replaceChildren(header)
  for(const t of note.tickets) {
    const detail=el('details')
    detail.dataset.id=t.id
    detail.open=open.has(t.id)
    const summary=el('summary')
    const scope=el('span','scope')
    const name=t.copy_of?'Copy of #'+tag(t.copy_of):t.netuid===undefined?'Cannot replay':'Subnet '+t.netuid
    scope.append(el('strong','',name))
    if(t.field) scope.append(el('small','',names[t.field]))
    if(visibleNames) scope.append(el('bdi','',localNames[t.id-1]))
    const heights=t.boundary ?? t.equal_blocks
    const blocks=heights?heights.map(block).join(' → '):t.boundary===null?'Equal endpoints':'—'
    summary.append(el('span','num',tag(t.id)),scope,el('span','boundary',blocks),el('span','tag '+t.action,labels[t.action]))
    const why=el('div','note')
    if(t.samples) why.append(el('strong','',exact(t.samples,'sampled height')+' · '+exact(t.reads,'recorded reply')))
    why.append(el('p','',follow(t,note)))
    detail.append(summary,why)
    $('sheet').append(detail)
  }
}

function render(report,source) {
  const note=shareReport(report,source)
  verdict(note,report)
  ticketRows(note)
  write('count',note.tickets.length)
  write('compared',note.checked_pairs+' / '+note.possible_pairs)
  const status={same_change:'Same change',inconclusive:'Inconclusive',conflict:'Conflict',different_change:'Other change'}
  const priority=p=>p.status==='conflict'?0:p.withheld?1:p.status==='same_change'?2:3
  for(const p of [...note.pairs].sort((a,b)=>priority(a)-priority(b))) {
    const row=el('div','pairrow')
    const reason=el('p','',pairReason(p))
    const heights=p.shared_heights.map(block)
    reason.append(el('small','',heights.length?'Shared heights · '+heights.join(' · '):'No shared heights'))
    row.append(el('span','pair-id',p.ids.map(tag).join(' + ')),
      el('span','tag '+(p.withheld?'held':p.status),p.withheld?'On hold':p.equal_adjacent?.length&&!p.unresolved_range.length?'No shared change':status[p.status]),reason)
    $('pairs').append(row)
  }
  if(!note.pairs.length) $('pairs').append(el('p','','Only distinct recordings with the same subnet and setting are compared.'))
  show('names',note.source==='local')
  for(const id of ['saveMd','saveJson']) $(id).disabled=note.tickets.every(t=>t.action==='request_new_ticket')
  current=note
  write('announce','')
  show('output')
  write('changeNotice',origins[note.source]+'. '+$('outcome').textContent+'. '+$('metric').textContent)
}
function showError(message) {
  reset()
  write('error',message)
  show('error')
}
function play(source) {
  reset(source)
  const bytes=demos[source].map(s=>new TextEncoder().encode(s))
  render(reviewQueue(bytes),source)
}
async function openFiles(list) {
  const files=Array.from(list)
  if (!files.length) return
  const id=reset('local')
  try { checkCount(files.length) }
  catch(e) { showError(e.message); return }
  const inputs=[]
  for(const f of files) {
    if(id!==revision) return
    write('announce','Reading file '+(inputs.length+1)+' of '+files.length+' on this device…')
    try { inputs.push(f.size>LIMIT?null:new Uint8Array(await f.arrayBuffer())) }
    catch { inputs.push(null) }
  }
  if(id!==revision) return
  try {
    localNames=files.map(f=>f.name.replace(/[\u202a-\u202e\u2066-\u2069]/g,''))
    render(reviewQueue(inputs),'local')
  } catch {showError('This set could not be processed. Reopen complete ticket-1 JSON files.')}
}
function save(kind) {
  if(!current || current.tickets.every(t=>t.action==='request_new_ticket')) return
  const json=kind==='json'
  const text=json?JSON.stringify(current,null,2)+'\n':markdown(current)
  const url=URL.createObjectURL(new Blob([text],{type:json?'application/json':'text/markdown;charset=utf-8'}))
  const a=el('a')
  a.href=url
  a.download='finney-'+current.source+'-review.'+kind
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1500)
}
$('saveJson').onclick=()=>save('json')
$('saveMd').onclick=()=>save('md')
$('clear').onclick=()=>{reset();show('empty')}
$('names').onclick=()=>{
  if(!current || current.source!=='local') return
  const on=$('names').getAttribute('aria-pressed')!=='true'
  $('names').setAttribute('aria-pressed',String(on))
  write('names',on?'Hide filenames':'Show filenames')
  ticketRows(current,on)
}
$('pick').onclick=()=>$('files').click()
$('files').onchange=e=>openFiles(e.target.files)
document.addEventListener('dragover',e=>{e.preventDefault();$('drop').classList.add('drag')})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').classList.remove('drag')})
document.addEventListener('drop',e=>{e.preventDefault();$('drop').classList.remove('drag');openFiles(e.dataTransfer.files)})
for(const k of ['sample','simulation','upgrade']) $(k).onclick=()=>play(k)
play('sample')
