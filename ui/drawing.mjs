// Original icons and block diagram. Each button points to one actual recording.
const lines={
  desk:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 9v12"/>',
  cases:'<path d="M3 8h18v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2"/>',
  guide:'<path d="M5 3h14v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M3 18a2 2 0 0 1 2-2h14M8 7h7M8 10h4"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',download:'<path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4M12 3v12m-5-5 5 5 5-5"/>',
  up:'<path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4M12 15V3M7 8l5-5 5 5"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  cross:'<path d="m6 6 12 12M6 18 18 6"/>',down:'<path d="m6 9 6 6 6-6"/>',next:'<path d="m9 6 6 6-6 6"/>',prev:'<path d="m15 6-6 6 6 6"/>',
  arrow:'<path d="M4 12h16m-7-7 7 7-7 7"/>', back:'<path d="M20 12H4m7-7-7 7 7 7"/>',
  reset:'<path d="M3 4v6h6M3.5 10a8.5 8.5 0 1 1 1.2 7"/>',
  edit:'<path d="m4 16-1 5 5-1L21 7l-4-4L4 16ZM14 6l4 4"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2"/>',
  code:'<path d="m7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16"/>',
  prompt:'<path d="m4 6 6 6-6 6M12 18h8"/>',yes:'<path d="m4.5 12 5 5 10-10"/>',
  book:'<path d="M6 3h9l4 4v14H5V3h1M14 3v5h5M9 12h6m-6 4h4"/>',
  inbox:'<path d="M8 19H3V5h18v14h-8l-5 3v-3M7 10h10M7 14h6"/>',
  mail:'<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  minus:'<path d="M5 12h14"/>', info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.7v.1"/>',
  cube:'<path d="m12 2 9 5v10l-9 5-9-5V7l9-5zm0 20V12l9-5M3 7l9 5"/>',
  layers:'<path d="m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  disk:'<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 3v6h9V3M7 21v-8h10v8"/>',
  target:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3"/>',
  branch:'<circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M6 7.5v9M6 16c0-6 12-1 12-7.5"/>',
  undo:'<path d="m9 4-6 6 6 6M3 10h10a8 8 0 0 1 8 8v2"/>',
  warn:'<path d="M10.4 4a1.8 1.8 0 0 1 3.2 0l8 14A1.8 1.8 0 0 1 20 21H4a1.8 1.8 0 0 1-1.6-3l8-14ZM12 9v5m0 3v.2"/>',
  dot:'<circle cx="12" cy="12" r="8"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  clip:'<path d="m10 14 7-7a2 2 0 0 1 3 3l-9 9a4 4 0 0 1-6-6L15 3a6 6 0 0 1 8 8L12 22" transform="translate(-1)"/>'
}
export function icon(key,size=17){
  return '<svg aria-hidden="true" class="ico" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'+lines[key]+'</svg>'
}
export const mark='<svg viewBox="0 0 40 40" width="36" height="36" aria-hidden="true"><path d="M20 0 39 10.5 20 21 1 10.5Z" fill="#18241d"/><path fill="#18241d" d="m1 14 17.3 9.6V40L1 30.3z"/><path fill="#86c42e" d="M39 14 21.7 23.6V40L39 30.3z"/><path d="M12 10.3 19 14l10-7" fill="none" stroke="#c3fa69" stroke-linejoin="round" stroke-linecap="round" stroke-width="3.7"/></svg>'
function gradient(name,colors){
  return '<linearGradient x1="0" y1="0" x2="0.85" y2="1" id="'+name+'">'+colors.map((c,i)=>'<stop offset="'+(i/(colors.length-1))+'" stop-color="'+c+'"/>').join('')+'</linearGradient>'
}
function cube(on){
  const [top,left,right,glint,seam]=on?['limeTop','limeL','limeR','#edffce','#709831']:['darkTop','darkL','darkR','#90a69a','#1b2b28']
  const face=(d,c)=>'<path d="'+d+'" fill="url(#'+c+')" stroke="'+glint+'" stroke-opacity="'+(on?'.62':'.44')+'" stroke-width=".85" stroke-linejoin="round"/>'
  return '<g id="'+(on?'hit':'miss')+'"><path d="M0 56 -47 31 0 7 47 31Z" fill="#000" opacity=".45" filter="url(#soft)"/>'+
    (on?'<ellipse cx="0" cy="2" rx="49" ry="47" fill="url(#halo)"/>':'')+
    '<g transform="translate(0,5)"><path d="M-41 -16 0 6 41 -16V21L0 44 -41 21Z" fill="'+(on?'#8dbd44':'#152321')+'"/></g>'+
    face('M-41 -21 0 1V44L-41 21Z',left)+
    face('M41 -21 0 1V44L41 21Z',right)+
    face('M0 -43 41 -21 0 1 -41 -21Z',top)+
    [12,25,38].map(y=>'<path d="M-40 '+(y-21)+' 0 '+(y+1)+' 40 '+(y-21)+'" fill="none" stroke="'+seam+'" stroke-opacity=".7" stroke-width="1.3"/><path d="M-40 '+(y-19.6)+' 0 '+(y+2.4)+' 40 '+(y-19.6)+'" fill="none" stroke="'+glint+'" stroke-opacity=".45"/>').join('')+
    '<path fill="none" stroke="'+(on?'#284411':'#a2b2a9')+'" stroke-width="3.7" stroke-linecap="round" stroke-linejoin="round" d="'+(on?'M-12 -21 -3 -16 13 -26':'m-7 -21 14 0')+'"/>'+
    [4,10,16].map(x=>'<circle cx="'+x+'" cy="'+(9-x*.55)+'" r="1.2" fill="'+glint+'"/>').join('')+'</g>'
}

// Space represents three pairs of adjacent heights, not elapsed time.
export function scene(rows){
  const count=rows.length/2
  let s='<svg class="scene" viewBox="0 0 588 280" role="group" aria-label="Recorded block pairs"><defs>'+
   gradient('limeTop',['#f0ffc5','#cefc78','#b4f257'])+gradient('limeL',['#c5ff62','#a2de3d','#6caa20'])+gradient('limeR',['#93c836','#7fbb24','#456c18'])+
   gradient('darkTop',['#597068','#354840','#31433e'])+gradient('darkL',['#394b45','#263734','#21302c'])+gradient('darkR',['#253731','#152221'])+
   '<radialGradient id="halo"><stop stop-color="#c0ff5e" stop-opacity=".65"/><stop offset="1" stop-color="#c0ff5e" stop-opacity="0"/></radialGradient>'+
   '<filter id="soft" x="-90%" y="-100%" width="280%" height="300%"><feGaussianBlur stdDeviation="5"/></filter>'+
   '<pattern id="iso" width="66" height="36" patternUnits="userSpaceOnUse"><path d="M0 0 66 36 M0 36 66 0" stroke="#bdd3c2" fill="none" stroke-width=".7" opacity=".15"/><circle r="1.35" fill="#b0caad" cx="33" cy="18" opacity=".49"/></pattern>'+
   '<radialGradient id="fade"><stop offset=".45" stop-color="white"/><stop offset="1" stop-color="#111"/></radialGradient><mask id="mist"><ellipse cx="286" cy="147" rx="380" ry="196" fill="url(#fade)"/></mask>'+
   cube(true)+cube(false)+'</defs><rect width="588" height="280" fill="url(#iso)" mask="url(#mist)"/>'
  for(let i=0;i<count;i++){
    const x=98+(i+(3-count)/2)*196, a=rows[2*i], b=rows[2*i+1]
    const stroke=(!a.exclude||!b.exclude)?'#c5f87a':'#8ba69a'
    s+='<g transform="translate('+x+',0)">'+
      '<text x="0" y="30" text-anchor="middle" class="netlabel" fill="#e3ede8">SN '+a.netuid+'</text>'+
      '<path d="M-86 135 -33 106 33 142 84 171" stroke="'+stroke+'" opacity=".64" stroke-width="1.4" fill="none" stroke-dasharray="4 4"/>'+
      '<path d="M-80 134 -34 159 12 134 M-13 211 33 236 79 211" stroke="'+stroke+'" opacity=".43" stroke-width="1" fill="none"/>'+
      '</g>'
    for(let k=0;k<2;k++){
      const block=rows[2*i+k], px=x+(k===0?-33:33),py=k===0?97:174
      const msg='Subnet '+block.netuid+', block '+block.height+', '+(block.exclude?'excluded':'matches')+'. Inspect evidence'
      s+='<g transform="translate('+px+' '+py+')" class="cube" data-act="inspect" data-id="'+(2*i+k)+'" role="button" tabindex="0" aria-label="'+msg+'"><title>'+msg+'</title><rect x="-46" y="-46" width="92" height="100" fill="transparent"/><use href="#'+(block.exclude?'miss':'hit')+'"/><path class="halo" d="M-48 24V-25L0 -51 48 -25V24L0 53Z" fill="none" stroke="#fff" stroke-width="2"/></g>'
    }
    s+='<text text-anchor="middle" x="'+x+'" y="259" class="runtime" fill="#bfcdc7">v'+a.runtime+(a.runtime===b.runtime?'':' → '+b.runtime)+'</text>'
  }
  return s+'</svg>'
}

