// The support desk applies explicit context after comparing raw settings.
// It cannot infer a missing network or authenticate an archive recording.
import {inspectFiles, parseCli} from '../docs/runtime-view.mjs'
import {parseCliText, LIMIT} from '../docs/replay.mjs'

export const keys=['commit_reveal_weights_enabled','weights_rate_limit','tempo']
export const labels=['Commit/reveal','Weight update limit','Tempo']
export const fmt = n=>Number(n).toLocaleString('en-US')
export const show = x=>x===true?'On':x===false?'Off':x==null?'—':String(x)
export const blank=()=>({network:'',subnet:'',hash:''})
const fail=(t,m)=>{if(!t)throw new Error(m)}
const isObj=x=>x&&typeof x==='object'&&!Array.isArray(x)
const tracked=(x,keys)=>isObj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
const str=x=>typeof x==='string'
const bytes=t=>new TextEncoder().encode(t).length
const CASE='subnet-checkpoint/context-1'


export function context(ctx){
  fail(tracked(ctx,['network','subnet','hash']) && Object.values(ctx).every(str),'Enter the network, subnet and block hash as text.')
  const {network,subnet,hash}=ctx
  fail(['','Finney','Other'].includes(network),'Choose a network from the list.')
  fail(!subnet || (/^(0|[1-9][0-9]{0,4})$/.test(subnet) && Number(subnet)<65536),'Use a subnet ID between 0 and 65535.')
  fail(!hash || /^0x[0-9a-fA-F]{64}$/.test(hash),'A block hash starts with 0x and has 64 hexadecimal digits.')
  return {network,subnet,hash:hash.toLowerCase()}
}

export function inputs(text){
  const doc=parseCliText(text)
  const reported=parseCli(text)
  const values=Object.fromEntries(keys.filter(k=>reported.has(k)).map(k=>[k,show(reported.get(k))]))
  let safe
  if(isObj(doc)&&Object.hasOwn(doc,'netuid')){
    safe='{"netuid":'+doc.netuid+',"name":'+JSON.stringify(doc.name)+',"value":'+String(doc.value)+'}'
  }else{
    safe='{'+Object.keys(values).map(k=>JSON.stringify(k)+':'+String(reported.get(k))).join(',')+'}'
  }
  return {values,raw:safe,netuid:isObj(doc)&&Object.hasOwn(doc,'netuid')?doc.netuid:null}
}

export function recordings(files){
  fail(Array.isArray(files)&&[1,3].includes(files.length),'Use the three sample pairs or one ticket and its matching runtime file.')
  const seen=new Set()
  return files.flatMap(({ticket,runtime},index)=>{
    const pair=inspectFiles(ticket,runtime)
    return pair.blocks.map(block=>{
      const id=pair.netuid+'/'+block.height
      fail(!seen.has(id),'Repeated height for the same subnet.')
      seen.add(id)
      return {...block,id,netuid:pair.netuid,pair:index,review:pair.review,storage:pair.storage_sources}
    })
  })
}

export function analyze(input,ctx,blocks){
  const c=context(ctx)
  const fields=keys.filter(k=>Object.hasOwn(input.values,k))
  fail(fields.length>0 && blocks.length>0,'No comparison available.')
  const net=input.netuid
  const different=net!==null&&c.subnet!==''&&net!==Number(c.subnet)
  const sid=net!==null?String(net):c.subnet
  const reason=different?'conflict':c.network==='Other'?'network':null
  const full=fields.length===keys.length
  const rows=blocks.map(b=>{
    const diff=fields.filter(k=>show(b.fields[k].effective)!==input.values[k])
    const exclude=reason || (b.review?'review':
      sid!=='' && b.netuid!==Number(sid)?'subnet':
      c.hash && b.hash!==c.hash?'hash':
      diff.length?'values':null)
    return {...b,diff,exclude}
  })
  const hits=rows.filter(b=>b.exclude===null)
  const missing=[!c.network?'network':'',sid===''?'subnet ID':'',!c.hash?'block hash':''].filter(Boolean)
  const status=reason || (rows.some(b=>b.review)?'review':!hits.length?'none':
    missing.length?'missing':hits.length>1?'ambiguous':full?'consistent':'partial')
  return {hits,fields,rows,missing,status,sid,full,ctx:c,reported:input.netuid}
}

export const hints={
  conflict:'The subnet ID inside the BTCLI file differs from the one supplied separately. Confirm which ticket belongs to the report.',
  network:'All available records come from Finney. Request a recording from the reported network.',
  review:'A stored value differs from a runtime response. Repeat the archive checks before using this pair.',
  none:'No saved block fits every supplied detail. Ask for the original block reference and a fresh recording.',
  missing:'Several blocks can return the same settings. Ask for the missing context before relying on a match.',
  ambiguous:'Several records fit. Check which archive supplied the reading.',
  partial:'Only the reported fields were checked. Request the full export to compare all three settings.',
  consistent:'The supplied details agree with this recording. Recheck the hash against a trusted archive before closing the case.'
}
export const statuses={conflict:'Subnet conflict',network:'Different network',none:'No match',review:'Review recording',missing:'Needs context',ambiguous:'Ambiguous',partial:'Partial match',consistent:'Values agree'}
export const reasons={conflict:'ID conflict',network:'Network',subnet:'Subnet ID',hash:'Block hash',values:'Settings',review:'Review'}
const list=items=>new Intl.ListFormat('en',{style:'long',type:'conjunction'}).format(items)
const setting=k=>labels[keys.indexOf(k)].toLowerCase()
export function pendingFields(a){
  return keys.filter(k=>!a.fields.includes(k)).map(setting)
}

// Only compare the remaining candidates. One group per possible response
// in those recordings. An answer outside this set could leave zero matches.
export function nextChecks(a){
  if(!['missing','ambiguous'].includes(a.status)||a.hits.length<2)return []
  const checks=[]
  function add(field,label,value){
    const groups=new Map()
    for(const block of a.hits){
      const v=value(block)
      groups.set(v,(groups.get(v)??0)+1)
    }
    const counts=[...groups.values()].sort((x,y)=>y-x)
    checks.push({field,label,counts,largest:counts[0]})
  }
  if(!a.ctx.hash)add('hash','Original block hash',b=>b.hash)
  if(a.sid==='')add('subnet','Subnet ID',b=>b.netuid)
  for(let i=0;i<keys.length;i++){
    const key=keys[i]
    if(!a.fields.includes(key))add(key,labels[i],b=>show(b.fields[key].effective))
  }
  if(!a.ctx.network)add('network','Network',()=>'Finney')
  return checks.sort((x,y)=>x.largest-y.largest)
}

export function checkNote(a){
  const checks=nextChecks(a)
  if(!checks.length)return ''
  const lines=checks.map(x=>'- '+x.label+' — '+(x.counts.length===1?
    'identical across the remaining recordings':
    'at most '+x.largest+' of '+a.hits.length+' remain ('+x.counts.join(' + ')+')'))
  return ['## What to ask next',...lines,
    'Each check starts from the same candidates. An unseen answer can exclude every recording. Confirm the original context even when a value repeats.'].join('\n')
}

// Run the visible count in stages. A missing constraint is left out. Do not
// treat a conflicting report, a different network or a bad pair as evidence.
export function trail(a){
  let rows=a.rows
  const out=[]
  function narrow(label,test){
    const from=rows.length
    rows=rows.filter(test)
    out.push({label,from,count:rows.length})
  }
  if(a.status==='network')narrow('Reported network differs from Finney',()=>false)
  else if(a.status==='conflict')narrow('Subnet '+a.reported+' in the file conflicts with '+a.ctx.subnet+' in the note',()=>false)
  else{
    if(rows.some(r=>r.review))narrow('Hold disputed recording pairs for review',r=>!r.review)
    if(a.ctx.network && rows.length)narrow('Network specified as Finney',()=>true)
    if(rows.length)narrow('Match '+a.fields.length+' of 3 settings supplied',r=>!r.diff.length)
    if(a.sid!=='' && rows.length)narrow('Keep subnet '+a.sid+(a.reported===null?' from the note':' from the report'),r=>r.netuid===Number(a.sid))
    if(a.ctx.hash && rows.length)narrow('Check the full supplied block hash',r=>r.hash===a.ctx.hash)
  }
  fail(rows.length===a.hits.length,'Inconsistent comparison counts.')
  return out
}

export function pairSummary(first,last){
  const [left,right]=first.height<last.height?[first,last]:[last,first]
  const delta=keys.filter(k=>left.fields[k].effective!==right.fields[k].effective)
  const version=left.runtime===right.runtime?'Both use v'+left.runtime+'.':'The runtime changed from v'+left.runtime+' to v'+right.runtime+'.'
  const detail=delta.length?delta.map(k=>labels[keys.indexOf(k)]+' changed from '+show(left.fields[k].effective)+' to '+show(right.fields[k].effective)+'.').join(' '):'All three runtime settings stayed the same.'
  return 'Blocks '+fmt(left.height)+' → '+fmt(right.height)+'. '+version+' '+detail
}
export function reply(c,a){
  const prefix=c.sample?'Simulated support case. ':''
  let start,action=''
  const n=a.hits.length,m=a.rows.length
  const fields=a.fields.map(k=>setting(k)+' '+c.input.values[k].toLowerCase())
  const id=a.sid!==''?' on subnet '+a.sid:''
  const pending=pendingFields(a)
  if(a.status==='network'){
    start='The supplied network differs from Finney. I only have Finney recordings here.'
    action='Could you send a recording from the network you used?'
  }else if(a.status==='conflict'){
    start='The export names subnet '+a.reported+', but the accompanying note says subnet '+a.ctx.subnet+'.'
    action='Could you confirm the subnet and resend the matching report?'
  }else if(a.status==='review'){
    start='A stored value differs from a runtime response. I have held the pair for review.'
    action='Could you repeat the check with two trusted archives?'
  }else{
    if(!n){
      start='None of the '+m+' saved Finney blocks fit all the supplied details. This alone cannot show a fault.'
      if(a.ctx.hash&&!a.rows.some(r=>r.hash===a.ctx.hash))start+=' The supplied hash is outside these recordings.'
      if(!a.missing.length)action='Could you send a fresh recording for this block?'
    }else if(n===1){
      const b=a.hits[0]
      start='Only block '+fmt(b.height)+' on Finney subnet '+b.netuid+' fits the supplied details among these '+m+' saved blocks.'
      if(!a.full)start+=' This is a partial comparison.'
      if(a.missing.length)start+=' The source is still uncertain.'
    }else{
      const ids=[...new Set(a.hits.map(b=>b.netuid))]
      start=n+' of the '+m+' saved Finney blocks fit'+(id||' on subnet'+(ids.length>1?'s ':' ')+list(ids.map(String)))+'. The settings alone cannot identify the source.'
    }
    if(a.missing.length)action='Could you share the '+list(a.missing)+' from the original run'+(!n?' and a recording from that block':'')+'?'
    if(a.status==='consistent')action='Please confirm this hash and the settings with an independent archive before closing the case. The recording is unsigned.'
    if(a.status==='ambiguous')action=hints.ambiguous
    if(pending.length && n)action+=(action?' ':'')+'Please include the raw '+list(pending)+(pending.length===1?' value':' values')+' in the export.'
  }
  const detail='The report lists '+list(fields)+'.'+(!a.full?' Other settings were not compared.':'')
  const pair=a.rows.length===2&&a.rows[0].runtime!==a.rows[1].runtime&&
    !['network','conflict','review'].includes(a.status)?pairSummary(a.rows[0],a.rows[1]):''
  return [prefix+start,detail,pair,action,a.ctx.hash?'Supplied block hash '+a.ctx.hash:''].filter(Boolean).join('\n\n')
}
export function report(c,a){
  const questions=checkNote(a)
  return ['# Subnet Checkpoint · '+statuses[a.status],c.sample?'Simulated BTCLI report with recorded Finney samples.':'Imported data. The origin of the report is unverified.',
    '## Reply draft',reply(c,a),'## Context',
    ['Network '+(a.ctx.network||'unknown'),'Subnet from report '+(a.reported??'unknown'),'Subnet supplied separately '+(a.ctx.subnet||'unknown'),'Block hash '+(a.ctx.hash||'unknown')].join('\n\n'),
    '## Decision trail',trail(a).map(t=>'- '+t.label+' ('+t.from+' → '+t.count+')').join('\n'),
    'Missing context · '+(a.missing.join(', ')||'none'),'Unreported settings · '+(pendingFields(a).join(', ')||'none'),
    ...(questions?[questions]:[]),'## Evidence',
    ...[...new Set(a.rows.map(b=>b.pair))].map(index=>{
      const pair=a.rows.filter(b=>b.pair===index)
      return 'Blocks '+pair.map(b=>String(b.height)).join(' and ')+': two runtime sources per block, '+
        (pair[0].storage===1?'one recorded storage source. No parent link in this ticket.':'two recorded storage sources and parent links.')
    }),
    a.rows.map(b=>'- SN '+b.netuid+' / '+b.height+' / v'+b.runtime+' / '+(b.exclude?'Excluded ('+reasons[b.exclude]+')':'Fits')+' / '+b.hash+' / '+keys.map(k=>k+'='+show(b.fields[k].effective)+(a.fields.includes(k)?(b.diff.includes(k)?' (differs)':''):' (unreported)')).join(', ')).join('\n'),
    'Only the saved blocks listed here were checked. Values and context cannot authenticate the recordings. Check important conclusions with an independent archive.',''].join('\n\n')
}

// Keep only the supported report fields in an exported case. Never trust a
// stored verdict. Re-read both evidence files and recompute the result.
export function example(id,library){
  const raw=['{"commit_reveal_weights_enabled":false,"weights_rate_limit":100,"tempo":360}',
             '{"name":"tempo","value":360,"netuid":3}',
             '{"weights_rate_limit":100,"tempo":360,"commit_reveal_weights_enabled":false}',
             '{"weights_rate_limit":101,"tempo":360,"commit_reveal_weights_enabled":false}'][id]
  fail(raw,'Unknown example.')
  const ctx=id===0?blank():{network:'Finney',subnet:'46',hash:''}
  return {input:inputs(raw),ctx,blocks:library,files:null,sample:true,id,
    title:['Unlabeled export','Conflicting subnet IDs','Runtime upgrade','Unexpected rate limit'][id]}
}

// This case carries its own two blocks and never changes the reference set.
export function upgradeExample(text,library){
  const c=open([text],library)
  fail(c.sample && c.files && c.blocks.length===2 && c.blocks[0].runtime===601 &&
    c.blocks[1].runtime===602 && c.blocks[0].height===9781143 && c.blocks[1].height===9781144 &&
    c.blocks.every(b=>b.netuid===46 && !b.review),'Unexpected upgrade example.')
  return {...c,id:4,title:'Finney 601 → 602'}
}

export function demonstration(c,a){
  if(!c.sample || !Number.isInteger(c.id) || c.id===3) return null
  const n=c.id===1?'3':'46'
  const height=[9650157,9765290,9773892,null,9781144][c.id]
  const b=c.blocks.find(b=>b.height===height && String(b.netuid)===n)
  if(!b||a.status==='network'||a.status==='review'||a.ctx.hash&&a.ctx.hash!==b.hash)return null
  if(a.ctx.subnet!==n) return {label:c.id===1?'Use subnet 3':'Try subnet 46',ctx:{...a.ctx,network:'Finney',subnet:n}}
  if(!a.ctx.hash || !a.ctx.network) return {label:a.ctx.hash?'Use Finney':'Add sample hash',ctx:{network:'Finney',subnet:n,hash:b.hash}}
  return null
}
export function snapshot(c){
  const text=JSON.stringify({format:CASE,simulated:c.sample,report:c.input.raw,context:context(c.ctx),attachments:c.files},null,2)+'\n'
  fail(bytes(text)<=LIMIT,'This case exceeds 1 MiB. Save the Markdown note and retain the original files.')
  return text
}
function restore(doc,library){
  fail(tracked(doc,['format','simulated','report','context','attachments']) && typeof doc.simulated==='boolean' && str(doc.report),'Invalid case file.')
  const files=doc.attachments
  fail(files===null || (tracked(files,['ticket','runtime']) && str(files.ticket) && str(files.runtime)),'Invalid attachments.')
  const blocks=files?recordings([files]):library
  return {input:inputs(doc.report),ctx:context(doc.context),files,blocks,sample:doc.simulated,id:null,title:doc.simulated?'Saved example':'Reopened report'}
}
export function open(files,library){
  fail(files.length>0&&files.length<=3,'Choose one report, or a report with one ticket and one runtime recording.')
  let raw=null,ticket=null,runtime=null
  for(const s of files){
    fail(str(s)&&bytes(s)>0&&bytes(s)<=LIMIT,'Choose nonempty JSON files up to 1 MiB each.')
    const doc=parseCliText(s)
    if(doc?.format===CASE&&files.length===1)return restore(doc,library)
    if(doc?.format==='subnet-checkpoint/ticket-1'&&!ticket)ticket=s
    else if(doc?.format==='subnet-checkpoint/hyperparams-1'&&!runtime)runtime=s
    else if(doc&&doc.format===undefined&&!raw)raw=s
    else throw new Error('Unknown or repeated file. Open saved cases separately.')
  }
  fail(raw,'Include a BTCLI report with the two recording files.')
  fail(Boolean(ticket)===Boolean(runtime),'Include both the ticket and its matching runtime capture.')
  const input=inputs(raw), pair=ticket?{ticket,runtime}:null
  const blocks=pair?recordings([pair]):library
  return {input,ctx:blank(),files:pair,blocks,sample:false,id:null,title:pair?'Custom recording':'Imported report'}
}
// A plain report can target the separate upgrade pair. Never borrow a
// simulated subnet, network, verdict or hash for a real report.
export function importReport(files,library,scope,fixture){
  if(scope==='standard')return open(files,library)
  fail(scope==='upgrade602','Choose a valid comparison set.')
  fail(files.length===1 && typeof files[0]==='string' && bytes(files[0])<=LIMIT,
    'Use one raw report for the upgrade pair. Choose Automatic for a bundle.')
  fail(parseCliText(files[0])?.format===undefined,
    'Choose Automatic for saved cases and recordings.')
  const {ticket,runtime}=upgradeExample(fixture,library).files
  const result=open([files[0],ticket,runtime],library)
  return {...result,title:'Report vs 601 → 602'}
}
export function safeError(e){
  const text=String(e?.message||'')
  if(text==='Open the JSON array from btcli sudo get.'||text==='Invalid ticket JSON. Use the output of ticket.py capture.')return 'Invalid JSON. Open a BTCLI export or a saved case.'
  return /^[A-Za-z][A-Za-z0-9_. ,–-]{2,135}$/.test(text)?text:'Import failed. Use a BTCLI report or a valid saved case.'
}

