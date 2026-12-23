import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const navy='#062540',gold='#ffcf24',aqua='#30c7e0',white='#fffefa',red='#ff6465';
const path=(d,fill='none')=>`<path d="${d}" fill="${fill}"/>`;
const dot=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const body={};
for(const file of fs.readdirSync('.').filter(f=>f.endsWith('.svg'))) body[file.slice(0,-4)]=fs.readFileSync(file,'utf8').replace(/^<svg[^>]+>|<\/svg>\s*$/g,'').replace(/ stroke(-width)?="[^"]+"/g,'');
body.notes=path('M12 7H51V56H12Z',white)+path('M12 7H21V56H12Z',aqua)+path('M8 17H15M8 32H15M8 46H15M28 17H44M28 25H40')+path('M28 51L30 42 51 21Q54 18 59 24L60 27 38 49Z',gold);
body.report=path('M10 8H43L54 19V58H10Z',white)+path('M43 8V19H54M19 48V38H25V48ZM30 48V30H36V48ZM41 48V24H47V48Z',aqua)+path('M18 18H32');
body.sliders=[14,32,50].map((y,i)=>path('M6 '+y+'H58')+dot([20,43,26][i],y,7,[gold,aqua,red][i])).join('');
body.trip=path('M11 10H53V58H11Z',white)+path('M23 14V5H41V14Z',gold)+[25,37,49].map(y=>path('M17 '+y+'l3 3 6-7M32 '+y+'h13')).join('');
body.coins= [39,28,17].map(y=>path('M9 '+y+'v10c0 12 46 12 46 0v-10Z',gold)+`<ellipse cx="32" cy="${y}" rx="23" ry="9" fill="${gold}"/>`).join('')+path('M21 17Q26 13 35 14');
body.year=path('M6 14Q6 10 11 10H53Q58 10 58 14V54H6Z',white)+path('M6 10H58V24H6Z',gold)+path('M17 5V15M47 5V15M17 45V39H23V45ZM29 45V34H35V45ZM41 45V29H47V45Z',aqua);
body.clock=dot(32,32,26,gold)+dot(32,32,20,white)+path('M32 18V33L42 37');
body.shield=path('M32 4Q43 13 56 13V31Q55 48 32 60Q9 48 8 31V13Q21 13 32 4Z',gold)+path('M20 31L29 40 45 22');
body.tire='<rect x="7" y="6" width="48" height="52" rx="21" fill="#8996A5"/><ellipse cx="39" cy="32" rx="18" ry="26" fill="#b9c4cf"/><ellipse cx="39" cy="32" rx="10" ry="17" fill="#fffefa"/>'+path('M26 7C9 13 9 51 26 57M10 18l6 3M8 31l6 3M10 44l7 3');
body.road=path('M21 7H43L60 56H4Z','#9db0be')+path('M32 13V20M32 27V34M32 42V50')+dot(49,18,12,gold)+path('M45 18h8M49 13v10');
body.tools=body.maintenance;
body.ledger=path('M9 5H53V59H9Z',white)+path('M18 16H43M18 26H43M18 36H29M18 46H26')+'<g transform="translate(29 26) scale(.55)">'+body.maintenance+'</g>';
const svg=(v,s)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${v}" stroke="${navy}" stroke-linecap="round" stroke-linejoin="round" fill="none">${s}</svg>`;
const themedPalettes = {
  tech: {
    ink: '#59f1f5', paper: '#102c42', gold: '#ffc346', accent: '#16a9bc', neutral: '#22516a',
    car: '#133e56', tire: '#12364f', hub: '#267283', signal: '#ffc346',
  },
  retro: {
    ink: '#413423', paper: '#f8edd6', gold: '#d6a343', accent: '#83905b', neutral: '#b8a482',
    car: '#7f824c', tire: '#4d4231', hub: '#c9b78c', signal: '#a75a32',
  },
};
function themedFill(color, palette) {
  const hex = color.length === 4 ? [...color.slice(1)].map(digit => digit.repeat(2)).join('') : color.slice(1);
  const [r, g, b] = hex.match(/../g).map(value => parseInt(value, 16));
  if (Math.min(r, g, b) > 214 && Math.max(r, g, b) - Math.min(r, g, b) < 41) return palette.paper;
  if (r > g + 28 && r > b + 30) return palette.signal;
  if (r > 170 && g > 115 && g > b + 28) return palette.gold;
  if (Math.max(r, g, b) < 95) return palette.tire;
  if (Math.max(r, g, b) - Math.min(r, g, b) < 39) return palette.neutral;
  return palette.accent;
}
function circuitBoard() {
  const traces = [
    'M0 46H80L105 70H174', 'M0 197H204L225 217H307',
    'M720 32H634L606 60H550', 'M720 166H660L634 191H523',
    'M307 0V31L326 50V88', 'M431 240V219L410 198V160',
  ];
  return '<defs><pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">'+
    '<path d="M24 0H0V24" fill="none" stroke="#184158" stroke-width="1"/></pattern>'+
    '<radialGradient id="field"><stop stop-color="#133e54"/><stop offset="1" stop-color="#041321"/></radialGradient></defs>'+
    '<rect width="720" height="240" fill="url(#field)" stroke="none"/><rect width="720" height="240" fill="url(#grid)" stroke="none"/>'+
    '<g stroke="#25849b" opacity=".62" stroke-width="2">'+traces.map(d=>path(d)).join('')+
    [[174,70],[307,217],[550,60],[523,191],[326,88],[410,160]].map(([x,y])=>dot(x,y,3,'#57e9f4')).join('')+'</g>'+
    '<path d="M14 32V14H64M656 14H706V32M14 208V226H64M656 226H706V208" stroke="#6ce1ed" opacity=".75" stroke-width="2"/>';
}
function gear(cx, cy, radius, rotation) {
  const teeth = Array.from({length:48}, (_,i) => {
    const angle=i*Math.PI/24;
    const r=radius*(i%4===0 || i%4===3 ? .85 : 1);
    return [Math.cos(angle)*r,Math.sin(angle)*r].map(n=>n.toFixed(1)).join(' ');
  });
  return '<g transform="translate('+cx+' '+cy+') rotate('+rotation+')">'+path('M'+teeth.join('L')+'Z')+
    dot(0,0,radius*.62,'none')+dot(0,0,radius*.22,'none')+'</g>';
}
function workshopPaper() {
  return '<defs><linearGradient id="paper" x2="0" y2="1"><stop stop-color="#f9eed6"/><stop offset="1" stop-color="#d8c296"/></linearGradient>'+
    '<pattern id="fiber" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M1 1h2m7 8h2" stroke="#a88a59" opacity=".24"/></pattern></defs>'+
    '<rect width="720" height="240" fill="url(#paper)" stroke="none"/><rect width="720" height="240" fill="url(#fiber)" stroke="none"/>'+
    '<g stroke="#8c744c" opacity=".47" stroke-width="2">'+gear(86,176,72,7)+gear(662,53,88,14)+gear(596,180,45,2)+
    '<path d="M18 23H702M18 218H702"/>'+[23,697].map(x=>dot(x,23,3,'#8c744c')+dot(x,218,3,'#8c744c')).join('')+'</g>';
}

function bulbArtwork(style) {
  const glass = 'M24 36V16a8 8 0 0 1 16 0v20Z';
  const socket = 'M20 36h24v8H20ZM24 44h16v10H24ZM29 54v5m6-5v5';
  const filament = 'M29 35V23l3-3 3 3v12';
  const rays = 'M15 15l-4-4m3 14H8m41-10 4-4m-3 14h6';

  if (style === 'minimal') {
    return `<g stroke-width="2.1">${path(glass) + path(socket) + path(filament)}</g>`;
  }
  if (style === 'tech') {
    return `<g stroke-width="2.8">${
      path('M24 36V17l4-8h8l4 8v19Z', '#102c42') +
      path(socket, '#22516a') + path(filament, 'none').replace('<path', '<path stroke="#ffc346"') +
      path('M20 12h-7v7m31-7h7v7M20 30h-7v-5m31 5h7v-5')
    }</g>`;
  }
  if (style === 'retro') {
    return `<g stroke-width="2.7">${
      path(glass, '#f8edd6') + path(socket, '#b8a482') + path(filament) +
      path('M26 39h12m-10 9h8m-8 3h8M27 17l2-4m-2 10 2-4')
    }</g>`;
  }
  return `<g stroke-width="3.4">${path(rays) + path(glass, gold) + path(socket, aqua) + path(filament)}</g>`;
}

function airconArtwork(style) {
  const panel = 'M12 10H52Q56 10 56 14V28Q56 32 52 32H12Q8 32 8 28V14Q8 10 12 10Z';
  const vent = 'M14 23H50V32H14Z';
  const lamp = 'M44 16.5H49';
  const air = 'M20 39q-5 4.5 0 9t0 9M32 39q-5 4.5 0 9t0 9M44 39q-5 4.5 0 9t0 9';
  const [width, body, slot] = {
    minimal: [2.1, 'none', 'none'], tech: [2.8, '#102c42', '#22516a'], retro: [2.7, '#f8edd6', '#b8a482'],
  }[style] ?? [3.4, gold, aqua];
  const flow = style === 'tech' ? path(air).replace('<path', '<path stroke="#ffc346"') : path(air);
  return `<g stroke-width="${width}">${path(panel, body) + path(vent, slot) + path(lamp) + flow}</g>`;
}

function maintenanceScene(palette, minimal) {
  const paint = palette?.car ?? (minimal ? white : gold);
  const glass = palette?.accent ?? (minimal ? white : '#b0edf5');
  const tire = palette?.tire ?? (minimal ? white : navy);
  const hub = palette?.hub ?? (minimal ? white : '#d7e6ee');
  const grip = palette?.accent ?? (minimal ? white : aqua);
  const metal = palette?.paper ?? white;
  const oil = palette?.signal ?? (minimal ? white : gold);

  const sideProfile =
    path('M34 170V137Q34 125 48 121L92 84Q102 76 115 76H179Q197 76 209 90L235 119L284 127Q304 131 306 145V170Q306 177 298 177H42Q34 177 34 170Z', paint) +
    // Keep the rear glass edge parallel to the straight segment of the tail outline.
    path('M62 119L100.5 86.625H133V119ZM146 88H179Q190 88 199 98L217 119H146Z', glass) +
    path('M136 126V168M148 134H164M65 166H276') +
    path('M36 139H49V151H36Z', minimal ? white : palette?.signal ?? red) +
    path('M288 137L300 141V149H288Z', metal) +
    [79, 260].map(x => dot(x, 166, 23, tire) + dot(x, 166, 9, hub)).join('');

  const screwdriver =
    path('M387 56H403L405 75L400 85V128H390V85L385 75Z', metal) +
    path('M391 128H399Q413 128 413 142V175Q413 189 399 189H391Q377 189 377 175V142Q377 128 391 128Z', grip) +
    path('M390 143V175M400 143V175');
  const wrench =
    path('M477 56V80Q477 89 486 89H488Q497 89 497 80V56Q517 66 517 84Q517 105 499 112V177A12 12 0 0 1 475 177V112Q457 105 457 84Q457 66 477 56Z', metal) +
    path('M487 121V163') + dot(487, 177, 3.5, 'none');
  const oilCan =
    path('M579 143V133Q579 127 586 127H602Q609 127 609 133V143Z', metal) +
    path('M560 143H630L668 128H690L654 155L643 189H560Z', oil);

  return '<g stroke-width="' + (minimal ? 4.5 : 6.5) + '">' + sideProfile + screwdriver + wrench + oilCan + '</g>';
}

for(const style of ['illustrated','minimal','classic',...Object.keys(themedPalettes)]){
 const dir='../public/themes/'+style+'/';fs.mkdirSync(dir,{recursive:true});
 const min=style==='minimal',solid=style==='classic';
 const palette=themedPalettes[style];
 const artworkSvg=(viewBox,content)=>palette ? svg(viewBox,content).replace('stroke="'+navy+'"','stroke="'+palette.ink+'"') : svg(viewBox,content);
 function art(id){
   const raw=body[id];if(!raw) throw Error(id);
   const base = id==='calendar' ? raw.replaceAll('rx="1"','rx="1" stroke-width="1"').replace('M35 44','M35 44').replace('<path d="M35 44','<path stroke="#fff" stroke-width="1.6" d="M35 44') : raw;
   const original = solid ? base.replace(/<(path|circle|ellipse|rect) [^>]*>/g, (tag,kind,offset)=>{
    if(offset>0 && /fill="none"/.test(tag) && ['battery','insurance','language','coins','tire','cost','shield','charge','brake','palette','efficiency'].includes(id)) return tag.replace(' fill=', ' stroke="#ffffff" fill=');
    return tag;
   }) : base;
   const contrast = solid && ['battery','fuel','charge','plug'].includes(id) ? original.replaceAll('#24CFDE','#FFF9E6') : original;
   const colors=style==='illustrated' ? contrast.replace(/(<path data-tool="wrench"[^>]*fill=")[^"]+/, '$1'+gold) : contrast;
   const content=colors.replace(/fill="(#[a-f0-9]{3}(?:[a-f0-9]{3})?)"/gi,(_,v)=>'fill="'+(palette?themedFill(v,palette):min?white:solid?(/fff|031641|062540/i.test(v)?white:navy):v)+'"');
   return '<g stroke-width="'+(min?2.1:style==='tech'?2.8:3.4)+'">'+content+'</g>';
 }
 const icon=(id,x,y,size)=>`<g transform="translate(${x} ${y}) scale(${size/64})">${art(id)}</g>`;
 for(const id in body) fs.writeFileSync(dir+id+'.svg',artworkSvg('-3 -3 70 70',art(id)));
 if (!solid) fs.writeFileSync(dir+'bulb.svg', artworkSvg('-3 -3 70 70', bulbArtwork(style)));
 if (!solid) fs.writeFileSync(dir+'aircon.svg', artworkSvg('-3 -3 70 70', airconArtwork(style)));
 function car(){
   const trim=palette?.accent ?? (min||solid?white:aqua);
   return '<g transform="translate(33 14)" stroke-width="'+(min?5:9)+'">'+
    path('M12 151L15 107Q17 92 38 89L66 50Q75 39 90 39H160Q175 39 188 55L222 94 270 101Q296 105 299 126L301 153Q301 166 288 166H23Q12 166 12 151Z',palette?.car ?? (min?white:solid?navy:gold))+
    path('M45 91L79 55H116V91ZM130 55H160Q171 55 179 68L198 91H130Z',trim)+path('M212 119H252L260 135H216Z',palette?.tire ?? navy)+path('M267 116H292V134H276ZM13 112H31V131H13Z',palette?.signal ?? (min||solid?white:red))+
    path('M106 106H116M124 103V151M97 153H205')+
    [67,239].map(x=>dot(x,162,30,palette?.tire ?? (min?white:navy))+dot(x,162,14,palette?.hub ?? (min?white:'#d7e6ee'))).join('')+'</g>';
 }
 const scenes={
  energy:car()+icon('fuel',385,17,191)+icon('plug',555,80,116),
  charge:car()+icon('charge',390,18,192)+icon('plug',560,82,110),
  maintenance:maintenanceScene(palette,min),
  dues:icon('trip',150,9,218)+icon('shield',344,22,204)+'',
  cost:icon('coins',82,57,163)+icon('chart',235,13,194)+icon('calculator',446,21,194),
  calendar:icon('calendar',164,7,218)+icon('clock',359,56,163),
  reminder:icon('reminder',141,12,216)+icon('trip',364,13,210),
  settings:icon('settings',247,8,224)
 };
 for(const [id,scene] of Object.entries(scenes)){
  const bg=solid?({maintenance:'#aef2d5',energy:'#ffebae',charge:'#d9f4ff',dues:'#dbe5ff',cost:'#ccedff',calendar:'#c6e7ff',reminder:'#ffdddc',settings:'#e7defc'}[id]):min?white:'url(#sky)';
  const sky='<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#81d9ff"/><stop offset="1" stop-color="#defaff"/></linearGradient></defs><rect width="720" height="240" stroke="none" fill="'+bg+'"/>';
  const clouds=path('M36 57Q38 40 55 41Q73 9 96 36Q119 31 126 57ZM570 61Q578 42 595 46Q611 15 636 43Q660 35 670 61Z',white);
  const hills=min&&id==='maintenance'?'':path('M-10 183Q50 81 170 166T430 161Q500 139 560 163Q665 70 735 150V260H-10Z',min?white:'#8add84')+path('M-10 211Q146 142 344 202T735 175V260H-10Z',min?white:'#58c894');
  const land=solid?'':'<g stroke="'+(min?navy:'none')+'" stroke-width="3">'+hills+clouds+'</g>';
  const backdrop=style==='tech'?circuitBoard():style==='retro'?workshopPaper():sky+land;
  fs.writeFileSync(dir+'banner-'+id+'.svg',artworkSvg('0 0 720 240',backdrop+scene));
 }
}
