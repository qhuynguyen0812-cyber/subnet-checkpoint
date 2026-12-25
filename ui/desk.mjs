import {records,upgradeCase,handoffs} from './records.mjs'
import {captureCommand,handoffPage} from './handoff.mjs'
import {replayStudy,studyView,trial,checkPanel,studyExport} from './study.mjs'
import {mark, icon, scene} from './drawing.mjs'
import {keys,labels,fmt,show,blank,context,recordings,analyze,pendingFields,pairSummary,trail,statuses,hints,reasons,example,upgradeExample,demonstration,importReport,snapshot,reply,report,safeError} from './logic.mjs'
import {LIMIT} from '../docs/replay.mjs'

const $=k=>document.getElementById(k)
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const btn=(act,text,ic,cls='',att='')=>'<button type="button" data-act="'+act+'" class="'+cls+'" '+att+'>'+(ic?icon(ic):'')+text+'</button>'
const tip=(act,text,ic,cls='',att='')=>btn(act,'',ic,'sq '+cls,att+' aria-label="'+text+'" title="'+text+'"')
const tag=(text,cls='')=>'<span class="pill '+cls+'">'+text+'</span>'
const attr=i=>'data-id="'+i+'"'
const number=i=>('0'+String(i+1)).slice(-2)
const library=recordings(records)
let study,modeIndex=1,sourceIndex=1
const runStudy=()=>study??=replayStudy(library)
const fresh=id=>id===4?upgradeExample(upgradeCase,library):example(id,library)
const cases=Array.from({length:5},(_,i)=>fresh(i))
const builtIn=cases.length, localLimit=20
const pop=$('modal')
let current=location.hash==='#upgrade602'?4:0, tab=location.hash==='#handoff'?'handoff':'desk', filter='all', focusReturn, timer, serial=0
if(location.hash==='#replay')tab='replay'
const active=()=>cases[current]
const get=c=>analyze(c.input,c.ctx,c.blocks)
const name=(c,i)=>c.id!==null?'Example '+number(i):(c.sample?'Sample ':'Local ')+number(i-builtIn)
const warning=a=>['conflict','network','none','review'].includes(a.status)
const top=()=>{window.scrollTo(0,0);$('main').focus({preventScroll:true})}
function say(msg){$('updates').textContent=msg}
function toast(msg){
  clearTimeout(timer)
  $('toast').textContent=msg
  $('toast').hidden=false
  timer=setTimeout(()=>$('toast').hidden=true,3200)
}
function nav(){
  $('bar').innerHTML='<button class="brand" data-act="desk">'+mark+'<span>Subnet Checkpoint</span></button>'+
   '<nav aria-label="Main">'+[['desk','Investigation','desk'],['cases','Cases','cases'],['handoff','Handoff','clip'],['guide','Guide','guide']].map(([act,label,ic])=>
   btn(act,label+(act==='cases'?'<span class="qty">'+cases.length+'</span>':''),ic,'nav',tab===act||tab==='replay'&&act==='guide'?'aria-current="page"':'')).join('')+
   '</nav><section class="tools">'+btn('privacy','Offline', 'lock','private','aria-label="Offline privacy"')+btn('import','Import<span class="wide"> report</span>','up','black','aria-label="Import report"')+'</section>'
  $('foot').innerHTML='<span>'+icon('lock',14)+'Local processing · No wallet or account</span><div>'+btn('guide','How it works',null,'quiet')+btn('about','About',null,'quiet')+'</div>'
}
function render(go=false){
  clearTimeout(timer)
  $('toast').hidden=true
  nav()
  $('main').innerHTML=tab==='desk'?desk():tab==='cases'?inbox():tab==='handoff'?handoffPage(btn,icon):tab==='replay'?studyView(runStudy(),modeIndex,sourceIndex,btn,icon):guide()
  if(tab==='handoff')setupHandoff()
  document.title=(tab==='desk'?active().title:tab==='cases'?'Cases':tab==='handoff'?'Handoff':tab==='replay'?'Replay':'Guide')+' · Subnet Checkpoint'
  if(go)top()
}
// Keep public lookup fields in this tab only. Never persist the report.
const handoffDraft={mode:'practice',source:'height',fields:{}}
function setupHandoff(){
  let {mode,source}=handoffDraft
  const controls=['captureNet','captureSource','captureHeight','captureHash']
  for(const k of controls)if(Object.hasOwn(handoffDraft.fields,k))$(k).value=handoffDraft.fields[k]
  const practice=()=>mode==='practice'
  const control=k=>document.querySelector('.bridge [data-act="'+k+'"]')
  function refresh(){
    handoffDraft.mode=mode
    handoffDraft.source=source
    for(const k of controls)handoffDraft.fields[k]=$(k).value
    const sample=practice()
    $('practice-panel').hidden=!sample
    $('own-panel').hidden=sample
    $('bridgeActions').hidden=!sample
    const select=sample?source:$('captureSource').value
    const target=select==='original'
    for(const [key,value] of Object.entries({practice:sample,ownreport:!sample,reference:!target,original:target}))
      control(key).setAttribute('aria-pressed',String(value))
    $('heightField').hidden=select!=='height'
    $('hashField').hidden=!target
    $('scopeHelp').textContent=target?'Only use a hash from the original run. This records the sender’s claim about Finney, the subnet and the block.':'This selects comparison blocks only. Sender context stays blank.'
    $('previewSource').textContent=sample?'Recorded example':'On your machine'
    $('captureHelp').textContent='Use Python 3.10+ in the source folder. Running this command contacts two public archives. Choose an unused output name.'
    let options
    if(sample){
      const raw=handoffs[select],c=importReport([raw],library,'standard',upgradeCase),a=get(c)
      options={mode,netuid:'46',source:select,height:'9781144',hash:c.ctx.hash}
      $('bridgeOutcome').innerHTML='<h2><strong>'+a.hits.length+'</strong> / '+a.rows.length+' blocks match</h2>'+
        '<div class="bridge-pair">'+a.rows.map(r=>'<span class="'+(r.exclude?'':'fits')+'">'+icon(r.exclude?'minus':'yes')+fmt(r.height)+'</span>').join('')+'</div>'+
        '<p>'+(target?'Only the child block matches the supplied hash. The claim still needs an independent check.':'Both blocks fit. The reference height cannot tell us when the report was made.')+'</p>'+
        '<p class="bridge-info">Saved evidence per block · '+a.rows[0].storage+' storage source'+(a.rows[0].storage===1?'':'s')+' · 2 runtime sources</p>'
    }else{
      options={mode,netuid:$('captureNet').value.trim(),source:select,height:$('captureHeight').value.trim(),hash:$('captureHash').value.trim()}
      $('bridgeOutcome').innerHTML='<h2>Report + <strong>2</strong> blocks</h2><p>Run the command, then open <code>case.json</code> with Import report. The desk will compare the settings and tell you what information is missing.</p>'+
      '<p class="bridge-info">The page never runs a command or contacts a node.</p>'
    }
    $('copyHint')?.remove()
    try{
      $('captureCode').textContent=captureCommand(options)
      $('captureCode').classList.remove('invalid')
      $('captureCopy').disabled=false
    }catch(e){
      $('captureCode').textContent=e.message
      $('captureCode').classList.add('invalid')
      $('captureCopy').disabled=true
    }
  }
  for(const k of ['practice','ownreport','reference','original'])control(k).onclick=()=>{
    if(k==='practice'||k==='ownreport')mode=k==='practice'?'practice':'report'
    else source=k==='reference'?'height':'original'
    refresh()
  }
  control('savedemo').onclick=()=>download('case.json',handoffs[source])
  control('preview').onclick=()=>{
    const id='practice-'+source
    const c=importReport([handoffs[source]],library,'standard',upgradeCase)
    const exact=snapshot(c)
    const found=cases.findIndex(item=>item.handoff===id && snapshot(item)===exact)
    if(found!==-1)return setCase(found)
    if(cases.length>=builtIn+localLimit)return toast('Save and remove a local case before adding another.')
    c.handoff=id
    c.title=source==='original'?'Sender’s hash':'Reference height'
    cases.push(c)
    setCase(cases.length-1)
  }
  $('own-panel').addEventListener('input',refresh)
  $('captureSource').addEventListener('change',refresh)
  refresh()
}
function heroText(a,c){
  const n=a.hits.length,m=a.rows.length
  const sn=[...new Set(a.hits.map(b=>b.netuid))]
  const lead='<strong>'+n+'<span> / '+m+'</span></strong>'
  if(a.status==='conflict')return ['Subnet IDs disagree','The file names subnet '+a.reported+'. The note names subnet '+a.ctx.subnet+'. Check with the sender before comparing blocks.']
  if(a.status==='network')return ['Different network',hints.network]
  if(a.status==='review')return ['Check the recording',hints.review]
  if(a.status==='none'){
    const hit=a.ctx.hash&&a.rows.find(b=>b.hash===a.ctx.hash)
    let why=hints.none
    if(a.ctx.hash&&!hit)why='The supplied hash is outside these records. Ask for a ticket from that exact block.'
    else if(hit&&hit.exclude==='subnet')why='This hash belongs to subnet '+hit.netuid+' in the saved data. The report refers to subnet '+a.sid+'. Confirm the subnet and block together.'
    else{
      const scope=a.rows.filter(r=>!r.review&&(a.sid===''||String(r.netuid)===a.sid)&&(!a.ctx.hash||r.hash===a.ctx.hash))
      const field=a.fields.find(k=>scope.length&&scope.every(r=>r.diff.includes(k))&&new Set(scope.map(r=>show(r.fields[k].effective))).size===1)
      if(!scope.length&&a.sid!=='')why='The recordings do not cover subnet '+a.sid+'. Request a ticket and a runtime capture for that subnet.'
      else if(field)why=labels[keys.indexOf(field)]+' is '+show(scope[0].fields[field].effective)+' in '+(scope.length===1?'this recording':'all '+scope.length+' relevant blocks')+'. The report says '+c.input.values[field]+'. Check the original recording.'
    }
    return ['No blocks match',why]
  }
  if(a.status==='consistent')return ['<strong>1</strong> block matches','All three settings fit block '+fmt(a.hits[0].height)+' on subnet '+a.hits[0].netuid+'. Verify the supplied hash with a trusted archive before closing.']
  if(a.status==='partial')return ['<strong>1</strong> partial match','Block '+fmt(a.hits[0].height)+' fits the '+(a.fields.length===1?'only reported setting':'two reported settings')+'. Request '+pendingFields(a).join(' and ')+' to finish the comparison.']
  const missing=new Intl.ListFormat('en').format(a.missing)
  const where=sn.length>1?'on subnets '+new Intl.ListFormat('en').format(sn.map(String)):'on subnet '+sn[0]
  if(n===2 && m===2 && a.rows[0].runtime!==a.rows[1].runtime && a.status==='missing')
    return [lead+' blocks match',pairSummary(...a.rows)+' Confirm the original '+missing+'.']
  const description=a.status==='ambiguous'?hints.ambiguous:
    (n===1?'One recording fits ':'These values repeat ')+where+'. Confirm the original '+missing+'.'+(a.full?'':' Only '+a.fields.length+' of 3 settings supplied.')
  return [lead+(n===1?' block matches':' blocks match'),description]
}
function toolRow(c){
  return '<div class="subbar"><div class="crumb">'+btn('cases','Cases','cases','quiet')+icon('next',14)+
    btn('casepick','<span>'+esc(c.title)+'</span>'+icon('down',16),null,'casepick')+
    tag(c.sample?'Sample':'Local','tag-origin')+'</div><div class="group">'+
    tip('reset','Reset this case','reset','faint')+btn('save','<span class="wide">Save case</span>','download','faint save','aria-label="Save case"')+
    '<span class="vline"></span>'+tip('prev','Previous case','prev','small')+tip('next','Next case','next','small')+'</div></div>'
}
function desk(){
  const c=active(),a=get(c)
  const [title,explain]=heroText(a,c)
  const action=demonstration(c,a)
  const brief=a.fields.map(k=>(k===keys[0]?'Commit/reveal':k===keys[1]?'Limit':'Tempo')+' '+c.input.values[k]).join(' · ')
  const needsInput=!c.sample && !warning(a) && a.missing.length>0
  const practice=c.exercise&&a.hits.length>1&&!warning(a)
  const primary=practice?btn('trace','What to ask next'+icon('arrow'),null,'lime'):needsInput?btn('context','Add context'+icon('arrow'),null,'lime'):action?btn('step',action.label+icon('arrow'),null,'lime'):btn('draft','Draft reply'+icon('arrow'),null,'lime')
  const secondary=c.exercise?btn('replay','Back to replay','prev','glass'):(action||needsInput)?btn('draft','Draft reply','inbox','glass'):btn('context','Edit context','edit','glass')
  return toolRow(c)+
    '<section class="feature '+(warning(a)?'bad':'')+'" aria-labelledby="verdict">'+
     '<div class="intro"><div class="flag">'+icon(warning(a)?'warn':a.status==='consistent'?'yes':'target',16)+'<span class="phone">'+(c.sample?'Sample':'Local')+' · </span>'+statuses[a.status]+'</div>'+
     '<h1 id="verdict" tabindex="-1">'+title+'</h1><div class="brief phone">'+brief+'</div><p>'+explain+'</p>'+
     '<div class="commands">'+primary+secondary+'</div></div>'+
     '<div class="plot">'+scene(a.rows)+'<div class="key"><span><i></i>Matches</span><span><i></i>Excluded</span><span class="hide-s">Select a block to inspect</span></div></div>'+
    '</section><div class="columns"><div>'+side(c,a)+'</div><section class="card evidence" aria-labelledby="blocktitle">'+
    '<div class="panelhead"><h2 id="blocktitle">Block evidence</h2><div class="seg" role="group" aria-label="Filter blocks">'+
    btn('all','All '+a.rows.length,null,'','aria-pressed="'+(filter==='all')+'"')+
    btn('hits','Matches '+a.hits.length,null,'','aria-pressed="'+(filter==='hits')+'"')+'</div></div>'+
    '<div id="table">'+matrix(a)+'</div>'+
    '<div class="panelbottom"><span>'+icon('lock',15)+(c.files?(c.sample?'Attached sample pair':'Attached ticket'):'Saved Finney blocks')+'</span>'+
    btn('trace','Decision trail','layers','quiet')+'</div></section></div>'
}
function side(c,a){
 const row=(label,value)=>'<div class="fact"><span>'+label+'</span><b>'+value+'</b></div>'
 const value=k=>c.input.values[k]===undefined?'<em>Missing</em>':show(c.input.values[k])
 const unknown='<em>Unknown</em>'
 return '<section class="card report">'+
   '<div class="panelhead"><h2>BTCLI report</h2>'+btn('raw','JSON','code','muted')+'</div>'+
   '<div class="source">'+icon('prompt',17)+(c.sample?'Simulated export':'Local export')+(a.reported!==null?' · SN '+a.reported:'')+'</div>'+
   '<div class="facts">'+keys.map((k,i)=>row(labels[i],value(k))).join('')+'</div>'+
   '<div class="context"><div class="panelhead"><h3>Sender context</h3>'+btn('context','Edit','edit','quiet')+'</div>'+
   '<div class="facts">'+row('Network',a.ctx.network||unknown)+row('Subnet ID',a.ctx.subnet||unknown)+
   row('Block hash',a.ctx.hash?btn('context',a.ctx.hash.slice(0,7)+'…'+a.ctx.hash.slice(-5),null,'mono quiet','aria-label="View or edit block hash"'):unknown)+'</div></div></section>'
}
function matrix(a){
 const rows=a.rows.map((b,i)=>[b,i]).filter(([b])=>filter==='all'||!b.exclude)
 const field=a.fields.find(k=>a.rows.some(r=>r.exclude==='values'&&r.diff.includes(k)))??a.fields[0]
 const column=field===keys[1]?'Update limit':labels[keys.indexOf(field)]
 if(!rows.length)return '<div class="empty">'+icon('target',28)+'<h3>No candidates remain</h3><p>Show all blocks to see which details differ.</p>'+btn('all','Show all blocks',null,'outline')+'</div>'
 return '<table><thead><tr><th>Subnet</th><th>Block</th><th class="rv">Runtime</th><th class="cr">'+column+'</th><th>Result</th><th><span class="sr">Inspect</span></th></tr></thead><tbody>'+
   rows.map(([r,i])=>'<tr data-act="inspect" '+attr(i)+' class="'+(r.exclude?'out':'in')+'"><td><span class="sn">'+
   '<b class="tile '+(r.netuid===3?'violet':'')+'">'+icon(r.netuid===3?'branch':'layers',14)+'</b>SN '+r.netuid+'</span></td><td>'+
   '<button data-act="inspect" '+attr(i)+' aria-label="Inspect block '+r.height+'" class="blockno">'+fmt(r.height)+'</button></td><td class="rv">v'+r.runtime+'</td><td class="cr'+(r.diff.includes(field)?' discrepancy':'')+'">'+show(r.fields[field].effective)+'</td><td>'+
    (r.exclude?'<span class="result no">'+icon('minus',13)+(r.exclude==='values'?'Mismatch':reasons[r.exclude])+'</span>':'<span class="result yes">'+icon('yes',13)+(a.full?'Match':'Fits '+a.fields.length+'/3')+'</span>')+'</td><td>'+icon('next',15)+'</td></tr>').join('')+
   '</tbody></table>'
}
function caseCards(start,end){
 return cases.slice(start,end).map((c,j)=>{
   const i=j+start, a=get(c)
   return '<div class="liner '+(i===current?'here':'')+'">'+btn('pick','<span class="file-icon">'+icon(c.sample?'book':'clip',21)+'</span><span class="case-name"><small>'+name(c,i)+'</small><b>'+esc(c.title)+'</b>'+(c.id===null?'<small class="case-info">'+(a.sid!==''?'SN '+a.sid+' · ':'')+a.fields.length+' of 3 settings'+(a.ctx.hash?' · '+a.ctx.hash.slice(0,8)+'…':'')+'</small>':'')+'</span><span class="stat">'+a.hits.length+' / '+a.rows.length+' fit</span>'+tag(statuses[a.status],warning(a)?'orange':a.status==='consistent'?'green':'neutral')+icon('next'),null,'casecard',attr(i))+
   (c.id===null?tip('drop','Remove this local case','cross','faint',attr(i)):'')+'</div>'
 }).join('')
}
function inbox(){
 return '<section class="widepage"><div class="intro2"><div><h1>Cases</h1><p>Open a case to continue. Save local work before closing this tab.</p></div>'+btn('import','Import report','up','black')+'</div>'+
 '<h2>Local cases</h2><div class="card list">'+(cases.length===builtIn?'<div class="empty"><span class="file-icon">'+icon('cases',22)+'</span><h3>No local reports yet</h3><p>Open a BTCLI file, paste an export or restore a saved case.</p>'+btn('import','Choose a file','plus','outline')+'</div>':caseCards(builtIn))+'</div>'+
 '<h2>Examples</h2><p>Simulated reports checked against saved Bittensor data.</p><section class="card list">'+caseCards(0,builtIn)+'</section></section>'
}
function method(){
 const [tempo,all,subnet]=runStudy()
 return '<p>The same values can occur on different subnets. This experiment compares six simulated reports with six recorded Finney blocks for each of three input types.</p>'+
  '<div class="study"><div><strong>'+tempo.totals[2]+'</strong> cross-subnet matches using tempo alone</div><div><strong>'+all.totals[2]+'</strong> with all three values</div><div><strong>'+subnet.totals[2]+'</strong> with tempo and a subnet ID</div></div>'+
  '<p>Each group contains 36 comparisons, including six self-matches. Adding a subnet ID still leaves '+subnet.totals[1]+' matches on the right subnet at a different height. These examples cannot predict how often that happens in real support cases.</p>'+
  '<div class="buttons">'+btn('replay','Replay all 108 checks'+icon('arrow'),null,'black')+'</div>'+
  '<details><summary>How the desk decides</summary><p>It replays the ticket, checks adjacent block references, compares the two saved runtime calls per height and decodes three fields. A missing storage entry can still have a runtime value. Matching uses that effective value.</p>'+
  '<p>Subnet, hash and network are separate constraints. A report can carry a subnet ID without a hash. A missing field never counts as a confirmed value. Select a block for the underlying readings.</p></details>'+
  '<details><summary>What remains unverified</summary><p>The desk uses unsigned recordings. It checks internal consistency only. It cannot prove who produced a report, verify what is live now or rule out changes between other blocks. Ask an independent node to confirm the exact hash and settings.</p></details>'
}
function guide(){
 return '<section class="widepage guide"><div class="intro2"><div><h1>Check a subnet report</h1><p>For Bittensor maintainers investigating conflicting settings.</p></div>'+btn('import','Import report','up','black')+'</div><div class="steps">'+
 [['Open a report','Use a sample or import raw JSON from BTCLI. The same settings may fit multiple blocks.'],['Narrow the results','Ask for the original network, subnet ID and block hash. Edit the sender context, then inspect the matching readings.'],['Hand off the evidence','Prepare a reply or save the comparison as Markdown. Reopen the case file to check it again.']].map(([h,p],i)=>'<article><span>0'+(i+1)+'</span><h3>'+h+'</h3><p>'+p+'</p></article>').join('')+
 '</div><article class="card article"><h2>Why the block matters</h2>'+method()+'</article>'+
 '<article class="card article"><h2>Did the upgrade change these settings?</h2><p>Inspect subnet 46 at the switch to runtime 602. The report is simulated and the two Finney recordings are real. This pair is separate from the six reference blocks above.</p><div class="buttons">'+btn('pick','Explore 601 → 602','layers','outline',attr(4))+btn('export602','Save example','download','outline')+'</div></article>'+
 '<article class="card article"><h2>Use your own files</h2><p>Automatic compares a raw BTCLI export with six reference blocks. To check the separate upgrade, select SN 46 · 601 → 602 before choosing or pasting your raw export. For a different pair, include both the ticket from <code>ticket.py capture</code> and the capture from <code>runtime_view.py</code> in the same selection.</p>'+
 '<p>The reader handles a flat JSON mapping, a single setting with a subnet ID, or legacy arrays. Keep raw values for <code>tempo</code>, <code>weights_rate_limit</code> or <code>commit_reveal_weights_enabled</code>. Normalized display values are ignored.</p>'+
 '<details><summary>Try an example file</summary><p>Download this artificial BTCLI report and open it using Import report. Use the matching sample pair if you want to isolate two heights. These files contain public observations and simulated report values.</p><div class="buttons">'+btn('sample','Sample report','download','outline')+btn('ticket','Ticket','download','outline',attr(0))+btn('runtime','Runtime','download','outline',attr(0))+'</div></details>'+
 '<details><summary>Developer tools and source</summary><p>In the full repository, <code>docs/library.html</code> contains the ticket creator, evidence queue, CLI walkthrough and raw examples. This standalone page embeds the desk, three reference pairs and a separate upgrade case.</p>'+
 ''+($('edition')?.content==='full'?'<p><a class="library" href="library.html" target="_blank" rel="noopener noreferrer">Open the evidence library ↗</a></p>':'')+'<p>Python 3.10 or later can reproduce the 108 comparisons using <code>python ambiguity.py</code>. See the README for the exact capture commands and supported Finney runtimes.</p></details></article></section>'
}
function modal(title,html,focus,cls=''){
  if(!pop.open)focusReturn=document.activeElement
  pop.className=cls
  pop.innerHTML='<div class="dialogbar"><h2 id="dialog-title">'+title+'</h2>'+tip('close','Close','cross','faint')+'</div><div class="inside">'+html+'</div>'
  const replaced=pop.open
  if(!replaced)pop.showModal()
  pop.scrollTop=0
  if(focus)$(focus)?.focus({preventScroll:true})
  else if(replaced)pop.querySelector('.dialogbar button').focus({preventScroll:true})
}
function close(){
 if(pop.open)pop.close()
 pop.replaceChildren()
}
const filesText='Files stay in this tab. Do not include passwords, private keys or wallet files.'
function showImport(){
  modal('Import report','<p>Drop a saved case, a raw report or a report with both recording files. Automatic uses six reference blocks for a raw report.</p>'+
   '<label for="scope">Compare against</label><select id="scope"><option value="standard">Automatic</option><option value="upgrade602">SN 46 · 601 → 602 · raw report only</option></select>'+
   '<button type="button" class="dropzone" data-act="choose" id="choose">'+icon('up',26)+'<b>Choose JSON files</b><small>Or drop up to 3 files here · 1 MiB each</small></button>'+
   '<input id="upload" type="file" hidden multiple accept=".json,application/json">'+
   '<label for="paste">Or paste a BTCLI report</label><textarea id="paste" rows="4" spellcheck="false" placeholder=\'{"netuid":3,"name":"tempo","value":360}\'></textarea>'+
   '<p class="privacy">'+icon('lock',16)+filesText+'</p><p id="error" role="alert" hidden></p>'+
   '<div class="buttons ends">'+btn('sample','Sample file','download','quiet')+btn('submit','Check report'+icon('arrow'),null,'black','id="check"')+'</div>','choose')
}
function showContext(){
 const c=active(), {network,subnet,hash}=c.ctx
 modal('Sender context','<p>Use details from the original run. Leave anything you do not know blank.</p><form id="editor">'+
   '<label for="network">Network</label><select id="network">'+[['','Unknown'],['Finney','Finney'],['Other','Other network']].map(([v,t])=>'<option value="'+v+'" '+(network===v?'selected':'')+'>'+t+'</option>').join('')+'</select>'+
   '<label for="subnet">Subnet ID</label><input id="subnet" inputmode="numeric" maxlength="8" value="'+esc(subnet)+'" placeholder="0 – 65535">'+
   (c.input.netuid!==null?'<small>The report itself names subnet '+c.input.netuid+'.</small>':'')+
   '<label for="hash">Block hash</label><textarea id="hash" spellcheck="false" rows="3" placeholder="0x followed by 64 hexadecimal digits">'+esc(hash)+'</textarea>'+
   '<p id="error" role="alert" hidden></p><div class="buttons ends">'+btn('clear','Clear fields',null,'quiet')+'<button class="black" type="submit" id="apply">Apply context'+icon('arrow')+'</button></div></form>','network')
 $('editor').onsubmit=e=>{
    e.preventDefault()
    try{
      const v=context({network:$('network').value,subnet:$('subnet').value.trim(),hash:$('hash').value.trim()})
      apply(v)
    }catch(error){alertIn(error)}
 }
}
function showTrace(a){
 const steps=trail(a)
 const title=a.hits.length===1?'1 candidate':a.hits.length+' candidates'
 modal('Decision trail','<div class="triple"><b>'+title+' remain'+(a.hits.length===1?'s':'')+'</b>'+tag(statuses[a.status],warning(a)?'orange':'neutral')+'</div>'+
  '<p>Starting with '+a.rows.length+' saved Finney blocks. Each row counts the blocks left after one check.</p>'+
  '<ol class="trail">'+steps.map(s=>'<li><span>'+esc(s.label)+'</span><b>'+s.from+' → '+s.count+'</b></li>').join('')+'</ol>'+
  checkPanel(a,esc)+
  (a.missing.length?'<p><b>Missing context</b><br>'+esc(a.missing.join(', '))+'</p>':'')+
  (a.full?'':'<p><b>Unreported settings</b><br>'+esc(pendingFields(a).join(', '))+'</p>')+
  '<p>'+esc(hints[a.status])+'</p><div class="buttons ends">'+btn('method','See method','info','quiet')+btn('draft','Draft reply','inbox','black')+'</div>',null,'big')
}
function draft(){
 const c=active(), a=get(c)
 modal('Reply draft','<p>'+tag(statuses[a.status],warning(a)?'orange':'neutral')+'</p>'+
 '<textarea id="reply" readonly rows="9" aria-label="Suggested reply">'+esc(reply(c,a))+'</textarea><p class="privacy">'+icon('info',16)+'Review before sharing. Nothing is sent automatically.</p>'+
 '<div class="buttons ends">'+btn('note','Save evidence (.md)','download','outline')+btn('copy','Copy reply','copy','black','id="copyreply" data-for="reply"')+'</div>','copyreply')
}
function inspect(i){
 const c=active(),a=get(c),r=a.rows[i],b=a.rows[i^1]
 const state=r.exclude?'Excluded · '+reasons[r.exclude]:(a.full?'Matches all 3 settings':'Fits '+a.fields.length+' of 3 settings')
 const relation=r.exclude==='values'?r.diff.map(k=>labels[keys.indexOf(k)]).join(', ')+(r.diff.length>1?' differ':' differs')+' from the report.':r.exclude==='subnet'?'This block belongs to a different subnet than SN '+a.sid+'.':r.exclude==='hash'?'The hash differs from the supplied reference.':r.exclude?hints[r.exclude]:'A match cannot prove which block the sender originally used.'
 modal('Block '+fmt(r.height),'<div class="triple"><b>SN '+r.netuid+' · v'+r.runtime+'</b>'+tag(state,r.exclude?'neutral':'green')+'</div><p>'+esc(relation)+'</p>'+
  '<div class="detailgrid"><div><small>Setting</small><small>Report</small><small>Runtime</small><small>Storage</small></div>'+
  keys.map((k,index)=>'<div class="'+(r.diff.includes(k)?'different':'')+'"><span>'+labels[index]+'</span><b>'+show(c.input.values[k])+'</b><b>'+show(r.fields[k].effective)+'</b><b>'+(r.fields[k].relation==='absent'?'Absent':show(r.fields[k].stored))+'</b></div>').join('')+'</div>'+
  '<p class="pairsummary">'+esc(pairSummary(r,b))+'</p>'+
  (keys.some(k=>r.fields[k].relation==='absent')?'<p class="storage-note">“Absent” means there was no stored override. Compare the report with the effective runtime value.</p>':'')+
  '<div class="hashline"><div><small>Finney · Block hash</small><code id="rawhash">'+esc(r.hash)+'</code></div>'+tip('copy','Copy hash','copy','faint','data-for="rawhash"')+'</div>'+
  '<details><summary>Recorded evidence</summary><p>Two saved runtime calls agree. '+(r.storage===1?'This ticket stores one archive’s storage readings and no parent link. A fresh recheck can compare both archives.':'The ticket includes storage readings and parent links from both archives.')+' An absent storage entry can still have a runtime value. These recordings are unsigned.</p><pre>'+esc(JSON.stringify(r.fields,null,2))+'</pre>'+
  '<div class="buttons">'+btn('ticket','Ticket','download','outline',attr(r.pair))+btn('runtime','Runtime','download','outline',attr(r.pair))+'</div></details>'+
  '<div class="buttons ends">'+btn('inspect','Paired block','layers','outline',attr(i^1))+btn('close','Done','yes','black')+'</div>',null,'big')
}

function alertIn(err){
  const node=$('error')
  if(!node)return toast(safeError(err))
  node.textContent=safeError(err)
  node.hidden=false
  node.scrollIntoView({block:'nearest'})
}
function updateDesk(){
  close()
  tab='desk';filter='all'
  render()
  const box=$('verdict')
  box.focus({preventScroll:true})
  if(box.getBoundingClientRect().top<0||box.getBoundingClientRect().bottom>innerHeight)box.scrollIntoView({block:'center'})
  say(statuses[get(active()).status]+'. '+box.textContent+'.')
}
function apply(v){active().ctx=v;updateDesk()}
function accept(texts){
 const c=importReport(texts,library,$('scope').value,upgradeCase)
 if(cases.length>=builtIn+localLimit)throw new Error('Save a case and remove it from this tab first.')
 cases.push(c);current=cases.length-1;updateDesk()
 toast(c.sample?'Saved example reopened':'Report replayed locally')
}
async function upload(files){
 if(!$('upload'))showImport()
 const src=$('upload'),scope=$('scope'),id=++serial
 scope.disabled=true
 try{
   if(!files.length||files.length>3||files.some(f=>!f.size||f.size>LIMIT))throw new Error('Choose one to three nonempty JSON files up to 1 MiB each.')
   $('error').hidden=true
   const decoder=new TextDecoder('utf-8',{fatal:true})
   const texts=await Promise.all(files.map(async f=>decoder.decode(await f.arrayBuffer())))
   if(serial===id && src===$('upload') && pop.open)accept(texts)
 }catch(err){
   if(id===serial && src===$('upload')&&pop.open)alertIn(err)
 }finally{src.value='';if(id===serial)scope.disabled=false}
}
function download(name,text,type='application/json'){
 const url=URL.createObjectURL(new Blob([text],{type}))
 const a=document.createElement('a')
 a.href=url;a.download=name
 ;(pop.open?pop:document.body).append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function setCase(id){
  if(!cases[id])return
  current=id;filter='all';tab='desk';close();render(true)
}
async function copy(b){
 const t=$(b.dataset.for)
 const text=t.value??t.textContent
 try{
   await navigator.clipboard.writeText(text)
   if(!b.isConnected)return
   const old=b.innerHTML
   b.innerHTML=icon('yes')+(b.classList.contains('sq')?'':'Copied')
   say('Copied to clipboard')
   setTimeout(()=>{if(b.isConnected)b.innerHTML=old},1800)
 }catch{
   if(t.select){t.focus();t.select()}
   else{const range=document.createRange();range.selectNodeContents(t);const sel=getSelection();sel.removeAllRanges();sel.addRange(range)}
   let p=$('copyHint')
   if(!p){p=document.createElement('p');p.id='copyHint';p.setAttribute('role','status');t.after(p)}
   p.textContent='Text selected. Use your device’s Copy command.'
 }
}
function go(b){
 const k=b.dataset.act,i=Number(b.dataset.id),c=active(),a=get(c)
 if(k==='replay'){close();tab='replay';render(true);return}
 if(tab==='replay'){
   if(k==='see-report'){
     const target=$('replay-reading')
     target.focus({preventScroll:true})
     target.scrollIntoView({block:'start'})
     return
   }
   if(k==='mode'||k==='origin'){
     if(k==='mode')modeIndex=i
     else sourceIndex=i
     const old=$('main').querySelector('.replay')
     const y=b.getBoundingClientRect().top
     old.outerHTML=studyView(runStudy(),modeIndex,sourceIndex,btn,icon)
     const next=$('main').querySelector('[data-act="'+k+'"][data-id="'+i+'"]')
     next.focus({preventScroll:true})
     window.scrollBy(0,next.getBoundingClientRect().top-y)
     const row=study[modeIndex].rows[sourceIndex]
     say('Report '+String.fromCharCode(65+sourceIndex)+'. '+study[modeIndex].label+'. '+row.matched+' of 6 blocks fit.')
     return
   }
   if(k==='save-study')return download('finney-replay.json',studyExport(library))
   if(k==='practice-case'){
     const practice=trial(library,study[modeIndex].mode,sourceIndex)
     const exact=snapshot(practice)
     const prev=cases.findIndex(entry=>entry.exercise&&snapshot(entry)===exact)
     if(prev!==-1)return setCase(prev)
     if(cases.length>=builtIn+localLimit)return toast('Save and remove a local case before adding another.')
     cases.push({...practice,exercise:true})
     return setCase(cases.length-1)
   }
 }
 if(['desk','cases','handoff','guide'].includes(k)){close();tab=k;render(true);return}
 if(k==='close')return close()
 if(k==='import')return showImport()
 if(k==='casepick')return modal('Switch case','<div class="list">'+caseCards(0)+'</div>')
 if(k==='pick')return setCase(i)
 if(k==='prev'||k==='next')return setCase((current+(k==='next'?1:-1)+cases.length)%cases.length)
 if(k==='drop' && i>=builtIn && i<cases.length)return modal('Remove local case?','<p>Only the in-memory copy will be removed. Save it first if you need to resume later. Your original files will stay on disk.</p><div class="buttons ends">'+btn('close','Cancel',null,'outline')+btn('remove','Remove from tab',null,'black',attr(i))+'</div>')
 if(k==='remove'&&i>=builtIn&&i<cases.length){
   cases.splice(i,1)
   if(current===i)current=0
   else if(current>i)current--
   close();filter='all';render(true);say('Local case removed.');return
 }
 if(k==='export602')return download('sn46-case-602.json',upgradeCase)
 if(k==='sample')return download('btcli-sample.json',example(0,library).input.raw+'\n')
 if(k==='reset'){
   if(c.id===null){apply(blank());toast('Sender context cleared. The report is unchanged.')}
   else {cases[current]=fresh(c.id);updateDesk();toast('Example reset')}
   return
 }
 if(k==='step'){const d=demonstration(c,a);if(d){apply(d.ctx);toast('Sample context applied')}return}
 if(k==='context')return showContext()
 if(k==='clear'){$('network').value=$('subnet').value=$('hash').value='';$('error').hidden=true;return}
 if(k==='inspect')return inspect(i)
 if(k==='all'||k==='hits'){
    filter=k
    document.querySelectorAll('.seg button').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.act===k)))
    $('table').innerHTML=matrix(a)
    if(!b.isConnected)document.querySelector('.seg [data-act="all"]').focus()
    say('Showing '+(k==='hits'?a.hits.length:a.rows.length)+' blocks')
    return
 }
 if(k==='draft')return draft()
 if(k==='note')return download('subnet-checkpoint-'+(c.sample?'sample-':'')+'note.md',report(c,a),'text/markdown;charset=utf-8')
 if(k==='save'){
    try{
      snapshot(c)
      return modal('Save case','<p>This JSON file lets you resume in another tab or hand the case to a teammate. Every result is recalculated when the file opens.</p>'+
        '<p class="privacy">'+icon('lock')+(c.files?'Includes the two original recording files, the supported report values and the sender context. Review the files before sharing.':'Includes only the supported report values, its sample label and sender context. The built-in records are read again on import.')+'</p>'+
        '<div class="buttons ends">'+btn('note','Evidence (.md)','download','outline')+btn('savefile','Case (.json)','download','black')+'</div>')
    }catch(err){return modal('Case too large','<p>'+esc(safeError(err))+'</p>'+btn('note','Save evidence','download','black'))}
 }
 if(k==='savefile')return download('subnet-checkpoint-'+(c.sample?'sample-':'')+'case.json',snapshot(c))
 if(k==='raw')return modal('Report values','<p>Only supported raw settings are retained. Large integers keep their exact digits.</p><pre id="jsontext">'+esc(c.input.raw.replaceAll(',',',\n ').replace('{','{\n ').replace('}','\n}'))+'</pre><div class="buttons ends">'+btn('saveinput','Save JSON','download','outline')+btn('copy','Copy','copy','black','data-for="jsontext"')+'</div>')
 if(k==='saveinput')return download(c.sample?'simulated-btcli.json':'btcli-values.json',c.input.raw+'\n')
 if(k==='ticket'||k==='runtime'){
   const file=tab==='guide'||!c.files?records[i]:c.files
   return download((file.name||'local')+'-'+k+'.json',file[k])
 }
 if(k==='trace')return showTrace(a)
 if(k==='method')return modal('Why the block matters',method(),null,'big')
 if(k==='privacy')return modal('Offline by design','<p>The desk reads reports in this tab. It makes no API calls, stores no files in browser storage and never touches your wallet.</p><p>Save a case before reloading. Files you download stay on your device. The Copy button writes only the visible selection to the clipboard.</p>'+btn('close','Got it',null,'black'))
 if(k==='about')return modal('Subnet Checkpoint','<p>A local tool for Bittensor maintainers. Built by Quang Huy for the Bittensor Global Hackathon, Track 2. OpenAI Codex assisted with code, design, tests and documentation.</p><p>Six reference blocks and a separate two-block upgrade. The reports in the examples are simulated.</p><details><summary>Geist and Geist Mono · Font license</summary><pre>'+esc($('license').content.textContent)+'</pre></details>')
 if(k==='copy')return copy(b)
 if(k==='choose')return $('upload').click()
 if(k==='submit'){
   ++serial
   $('scope').disabled=false
   try{accept([$('paste').value.trim()])}catch(err){alertIn(err)}
 }
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b)go(b)})
document.addEventListener('change',e=>{if(e.target.id==='upload'&&e.target.files.length)upload([...e.target.files])})
document.addEventListener('keydown',e=>{
 const t=e.target.closest('.cube')
 if(t&&(e.key==='Enter'||e.key===' ')){e.preventDefault();go(t)}
})
pop.addEventListener('close',()=>{
 if(!pop.open){pop.replaceChildren();if(focusReturn?.isConnected)focusReturn.focus({preventScroll:true})}
})
pop.addEventListener('click',e=>{
 if(e.target!==pop)return
 const b=pop.getBoundingClientRect()
 if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()
})
for(const ev of ['dragover','drop','dragleave']) window.addEventListener(ev,e=>{
  if(!e.dataTransfer?.types.includes('Files'))return
  e.preventDefault()
  $('drag').hidden=ev!=='dragover'||pop.open
  if(ev==='drop'&&(!pop.open||$('upload')))upload([...e.dataTransfer.files])
})
render()


function linkEvidence(e,enter){
 const row=e.target.closest?.('.cube,tr[data-act="inspect"]')
 if(!row||(e.relatedTarget instanceof Node && row.contains(e.relatedTarget)))return
 const selector='.cube[data-id="'+row.dataset.id+'"],tr[data-act="inspect"][data-id="'+row.dataset.id+'"]'
 document.querySelectorAll(selector).forEach(el=>el.classList.toggle('glow',enter))
}
for(const type of ['pointerover','pointerout','focusin','focusout']){
 $('main').addEventListener(type,e=>linkEvidence(e,type==='pointerover'||type==='focusin'))
}

