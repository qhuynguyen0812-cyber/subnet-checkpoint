// Run the desk's actual parser and decision logic on the fixed public library.
// The source label is used only to generate the example and score the result.
import {keys, inputs, blank, analyze, fmt, nextChecks} from './logic.mjs'

export const modes=[
  ['tempo_only','Tempo only'],
  ['three_values','All 3 settings'],
  ['tempo_with_id','Tempo + subnet ID']
]
const classes=['original','neighbor','different','excluded']
const types=['Original block','Same subnet, other block','Other subnet','Excluded']
const code=['✓','=','↗','·']

export function trial(blocks,mode,i){
  const seed=blocks[i]
  if(!seed||!modes.some(([key])=>key===mode))throw Error('Unknown exercise.')
  const fields=Object.fromEntries(keys.map(k=>[k,seed.fields[k].effective]))
  const data=mode==='three_values'?fields:mode==='tempo_with_id'?
    {netuid:seed.netuid,name:'tempo',value:fields.tempo}:{tempo:fields.tempo}
  const input=inputs(JSON.stringify(data))
  return {input,ctx:blank(),files:null,blocks,sample:true,id:null,title:'Practice · '+modes.find(([key])=>key===mode)[1]}
}

export function replayStudy(blocks){
  if(blocks.length!==6||blocks.some(b=>b.review)||new Set(blocks.map(b=>b.netuid+'/'+b.hash)).size!==6)
    throw Error('Expected six distinct reference readings.')
  return modes.map(([mode,label])=>{
    const totals=[0,0,0,0]
    const rows=blocks.map((source,i)=>{
      const c=trial(blocks,mode,i)
      const a=analyze(c.input,c.ctx,c.blocks)
      const cells=a.rows.map((b,j)=>{
        const kind=b.exclude?3:i===j?0:b.netuid===source.netuid?1:2
        totals[kind]++
        return kind
      })
      if(cells[i]!==0)throw Error('Source missing from replay.')
      return {source,cells,report:c.input.raw,matched:a.hits.length}
    })
    return {mode,label,totals,rows}
  })
}

// Do not export working cases or imported filenames. Recompute from source.
export function studyExport(blocks){
  const results=replayStudy(blocks).map(({mode,rows,totals})=>({
    mode,original:totals[0],same_subnet_other_block:totals[1],other_subnet:totals[2],excluded:totals[3],
    cases:rows.map(({source,report,cells})=>({
      source_subnet:source.netuid,source_height:source.height,source_hash:source.hash,
      simulated_report:JSON.parse(report),
      matches:blocks.flatMap(({netuid,height,hash},j)=>cells[j]===3?[]:[{netuid,height,hash}])
    }))
  }))
  return JSON.stringify({format:'subnet-checkpoint/replay-study-1',network:'Finney',
    reports_simulated:true,recordings_authenticated:false,results},null,2)+'\n'
}

export function checkPanel(a,escape){
  const checks=nextChecks(a)
  if(!checks.length)return ''
  const n=a.hits.length
  const useful=checks.filter(x=>x.largest<n)
  const same=checks.filter(x=>x.largest===n).map(x=>x.label.toLowerCase())
  return '<section class="ask"><h3>What to ask next</h3>'+
    '<p>Start with the same '+n+' candidates for each question. A different answer could rule out every block.</p>'+
    useful.map(x=>'<div class="ask-row"><span>'+escape(x.label)+'</span><b>At most '+x.largest+' left</b>'+
      '<div class="split" role="img" aria-label="Group sizes '+x.counts.join(', ')+'">'+
      x.counts.map(count=>'<i data-count="'+count+'">'+count+'</i>').join('')+'</div></div>').join('')+
    (same.length?'<p>Identical across these blocks · '+escape(same.join(', '))+'. Still confirm these details with the sender.</p>':'')+
    '<small>Each segment counts blocks with the same answer. No values are filled in.</small></section>'
}

export function studyView(study,selected,source,btn,icon){
  const {rows,label,mode}=study[selected]
  const detail=rows[source]
  const block=b=>'SN '+b.netuid+' · '+fmt(b.height)
  const glyph=t=>'<i aria-hidden="true" class="match-cell '+classes[t]+'">'+code[t]+'</i>'
  const payload=JSON.parse(detail.report)
  const values=mode==='tempo_with_id'?'Tempo '+payload.value+' · SN '+payload.netuid:
    'Tempo '+payload.tempo+(mode==='three_values'?' · Limit '+payload.weights_rate_limit+
    ' · Commit/reveal '+(payload.commit_reveal_weights_enabled?'on':'off'):'')
  const other=detail.cells.filter(t=>t===2).length
  const near=detail.cells.filter(t=>t===1).length
  const risk=other?'Also fits '+other+' block'+(other===1?'':'s')+' on another subnet.':
    near?'Right subnet, but '+near+' other '+(near===1?'height fits.':'heights fit.'):'Only the original block fits.'
  const num=i=>String.fromCharCode(65+i)
  const buttons=study.map(({label},i)=>btn('mode',label,null,'','data-id="'+i+'" aria-pressed="'+(selected===i)+'"')).join('')
  const matrix=rows.map(({source:b,cells},i)=>btn('origin',
    '<span class="row-key"><b>'+num(i)+'</b><span>SN '+b.netuid+'</span><span>'+fmt(b.height)+'</span></span>'+
    cells.map(glyph).join(''),null,'sample-line','data-id="'+i+'" aria-pressed="'+(source===i)+'" aria-label="Report '+num(i)+', '+block(b)+'. '+cells.map((t,j)=>num(j)+' '+types[t]).join('. ')+'"')).join('')
  const match=detail.cells.flatMap((t,j)=>t===3?[]:['<li>'+glyph(t)+'<span class="sr">'+types[t]+' </span><b>'+num(j)+'</b><span>'+block(rows[j].source)+'</span></li>']).join('')
  const comparison=study.map((s,i)=>'<tr'+(selected===i?' class="on"':'')+'><th scope="row">'+s.label+'</th><td>'+s.totals[2]+'</td><td>'+s.totals[1]+'</td><td>'+(36-s.totals[3])+'</td></tr>').join('')
  return '<section class="replay" aria-labelledby="replay-title"><div class="replay-top"><div>'+
    '<span class="replay-kicker">FINNEY &nbsp; / &nbsp; OFFLINE REPLAY</span><h1 id="replay-title">Which block was it?</h1>'+
    '<p>Six saved Bittensor blocks share a tempo of 360. Which details help a maintainer tell them apart?</p></div>'+
    btn('guide','Back to guide','prev','outline')+'</div>'+
    '<div class="replay-tabs" role="group" aria-label="Sender includes">'+buttons+'</div>'+
    '<div class="replay-grid"><section class="map"><div class="map-title"><h2>Six reports × six blocks</h2><span>36 checks</span></div>'+
    '<p>Pick a simulated report. Columns A–F are the six saved blocks.</p>'+
    '<div class="sample-labels" aria-hidden="true"><span>Report source</span>'+rows.map((_,i)=>'<b>'+num(i)+'</b>').join('')+'</div>'+
    '<div class="sample-rows" role="group" aria-label="Source block">'+matrix+'</div>'+
    '<div class="map-legend">'+types.map((s,t)=>'<span>'+glyph(t)+s+'</span>').join('')+'</div>'+
    btn('see-report','<span>Report '+num(source)+' · '+detail.matched+' of 6 fit</span><span>Details ↓</span>',null,'jump-report','aria-controls="replay-reading"')+'</section>'+
    '<section class="reading" id="replay-reading" tabindex="-1" aria-labelledby="replay-id"><div><span id="replay-id" class="replay-kicker">REPORT '+num(source)+' &nbsp; / &nbsp; '+label+'</span>'+
    '<h2><strong>'+detail.matched+'</strong> of 6 blocks fit</h2>'+
    '<p class="report-fields">'+values+'</p><div class="report-risk">'+risk+'</div>'+
    '<ul>'+match+'</ul></div><div class="inspect-act">'+btn('practice-case','Investigate this report'+icon('arrow'),null,'lime')+
    '<small>The desk gets only the fields above. You decide what to ask the sender.</small></div></section></div>'+
    '<section class="replay-result"><div><h2>Same total, different risk</h2>'+
    '<p>Three settings and tempo with a subnet ID each yield '+(36-study[1].totals[3])+' matches. With three settings, '+study[1].totals[2]+' point to another subnet. Adding an ID to tempo removes those cross-subnet matches, yet '+study[2].totals[1]+' other heights still fit. Ask for the original block hash.</p>'+
    '<small>Six selected readings. No estimate of real support error rates.</small></div>'+
    '<table><caption>Matches in each set of 36 checks</caption><thead><tr><th scope="col">Report</th><th scope="col">Other<br>subnet</th><th scope="col">Same subnet,<br>other block</th><th scope="col">All<br>fits</th></tr></thead><tbody>'+comparison+'</tbody></table></section>'+
    '<div class="replay-foot"><p>“All fits” includes six original blocks. Save results in the project folder, then run <code>python ambiguity.py --check-replay finney-replay.json</code> to check all 108 comparisons offline. This cannot authenticate the recordings.</p>'+
    btn('save-study','Save results','download','outline')+'</div></section>'
}
