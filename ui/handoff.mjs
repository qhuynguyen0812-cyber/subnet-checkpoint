// Only literal flags, normalized decimal integers and a validated block hash
// enter the command. A local report or a file name is never interpolated.
export function captureCommand({mode, netuid, source, height, hash}) {
  if (!['practice','report'].includes(mode)) throw new Error('Select a report type.')
  if (typeof netuid !== 'string' || !/^(0|[1-9][0-9]{0,4})$/.test(netuid) || Number(netuid)>65535)
    throw new Error('Use a subnet ID from 0 to 65535.')
  let reference
  if (source==='latest') reference='--latest'
  else if (source==='height') {
    if (typeof height !== 'string' || !/^[1-9]\d{0,15}$/.test(height) || !Number.isSafeInteger(Number(height)))
      throw new Error('Use a positive block height without commas.')
    reference='--height '+height
  } else if (source==='original') {
    if (typeof hash !== 'string' || !/^0x[a-fA-F0-9]{64}$/.test(hash))
      throw new Error('Use the original 0x block hash with all 64 hexadecimal digits.')
    reference='--original-hash '+hash.toLowerCase()
  } else throw new Error('Choose a block reference.')
  const args=mode==='practice'?'--example':'--report report.json'
  return 'python handoff.py capture '+netuid+' '+args+' '+reference+' -o case.json'
}

export function handoffPage(btn,icon) {
  return '<section class="bridge"><div class="bridge-head"><h1>One file for support</h1>'+
    '<p>Give a maintainer your report and the two blocks they need to replay it.</p></div>'+
    '<div class="bridge-grid"><section class="card builder" aria-label="Prepare a case">'+
    '<div class="bridge-tabs" role="group" aria-label="Source">'+
      btn('practice','Try an example','layers','','aria-pressed="true"')+
      btn('ownreport','My report','prompt','','aria-pressed="false"')+'</div>'+
    '<div id="practice-panel"><h2>Where did the report come from?</h2>'+
      '<p>The same three settings appear on both sides of the Finney 602 upgrade. See what changes when the sender includes a block hash.</p>'+
      '<div class="bridge-facts"><span>Subnet <b>46</b></span><span>Commit/reveal <b>Off</b></span><span>Limit <b>100</b></span><span>Tempo <b>360</b></span></div>'+
      '<div class="bridge-choices" role="group" aria-label="Example evidence">'+
        btn('reference','<span><b>Reference height only</b><small>Compare at block 9,781,144</small></span>','layers','option','aria-pressed="true"')+
        btn('original','<span><b>Original hash supplied</b><small>Include the sender’s exact block</small></span>','target','option','aria-pressed="false"')+'</div>'+
      '<small>Simulated report · Recorded Finney data · Works offline</small></div>'+
    '<div id="own-panel" hidden><h2>Use your BTCLI export</h2>'+
      '<p>Save the raw JSON as <code>report.json</code> in the project folder. Only the Python command reads it.</p>'+
      '<label for="captureNet">Finney subnet ID</label><input id="captureNet" inputmode="numeric" placeholder="e.g. 46" autocomplete="off" maxlength="12">'+
      '<label for="captureSource">Evidence to collect</label><select id="captureSource">'+
      '<option value="latest">Latest common finalized block</option><option value="height">Reference height</option><option value="original">Original hash from the sender</option></select>'+
      '<div id="heightField" hidden><label for="captureHeight">Block height</label><input id="captureHeight" inputmode="numeric" placeholder="e.g. 9781144" autocomplete="off" maxlength="24"></div>'+
      '<div id="hashField" hidden><label for="captureHash">Original Finney block hash</label><textarea id="captureHash" rows="2" maxlength="128" spellcheck="false" autocomplete="off" placeholder="0x…"></textarea></div>'+
      '<p id="scopeHelp"></p><small>Use only public block details. Never enter a wallet key.</small></div></section>'+
    '<div class="bridge-right"><section class="portable" aria-label="Case preview"><div class="flag">'+icon('cases')+'<span id="previewSource">Recorded example</span></div>'+
      '<div id="bridgeOutcome" aria-live="polite"></div><div id="bridgeActions" class="buttons">'+
      btn('preview','Open example'+icon('arrow'),null,'lime')+btn('savedemo','Save case','download','glass')+'</div></section>'+
    '<section class="card terminal"><div class="bridge-row"><h2>Capture command</h2>'+
      btn('copy','Copy','copy','outline','data-for="captureCode" id="captureCopy"')+'</div>'+
      '<pre id="captureCode" tabindex="0" aria-live="polite" aria-label="Command preview"></pre><p id="captureHelp"></p></section></div></div>'+
    '<details class="card bridge-detail"><summary>How can I check a file from a teammate?</summary>'+
      '<p>Choose <b>Import report → Automatic</b> to inspect a saved case in this tab. The desk recomputes matches offline. Files stay on this device.</p>'+
      '<p>From the project folder, replay a self-contained case with <code>python handoff.py inspect case.json</code>. To check both blocks again with Opentensor and OnFinality, run <code>python handoff.py recheck case.json</code>. That second command uses the network. Only public lookup parameters leave your machine.</p>'+
      '<p>Agreement covers the selected blocks and settings. A file cannot prove who created a report or when BTCLI ran.</p></details></section>'
}
