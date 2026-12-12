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
for(const style of ['illustrated','minimal','classic']){
 const dir='../public/themes/'+style+'/';fs.mkdirSync(dir,{recursive:true});
 const min=style==='minimal',solid=style==='classic',ink=solid?navy:white;
 function art(id){
   const raw=body[id];if(!raw) throw Error(id);
   const base = id==='calendar' ? raw.replaceAll('rx="1"','rx="1" stroke-width="1"').replace('M35 44','M35 44').replace('<path d="M35 44','<path stroke="#fff" stroke-width="1.6" d="M35 44') : raw;
   const original = solid ? base.replace(/<(path|circle|ellipse|rect) [^>]*>/g, (tag,kind,offset)=>{
    if(offset>0 && /fill="none"/.test(tag) && ['battery','insurance','language','coins','tire','cost','shield','charge','brake','palette','efficiency'].includes(id)) return tag.replace(' fill=', ' stroke="#ffffff" fill=');
    return tag;
   }) : base;
   const contrast = solid && ['battery','fuel','charge','plug'].includes(id) ? original.replaceAll('#24CFDE','#FFF9E6') : original;
   const content=contrast.replace(/fill="(#[a-f0-9]+)"/gi,(_,v)=>'fill="'+(min?white:solid?(/fff|031641|062540/i.test(v)?white:navy):v)+'"');
   return '<g stroke-width="'+(min?2.1:3.4)+'">'+content+'</g>';
 }
 const icon=(id,x,y,size)=>`<g transform="translate(${x} ${y}) scale(${size/64})">${art(id)}</g>`;
 for(const id in body) fs.writeFileSync(dir+id+'.svg',svg('-3 -3 70 70',art(id)));
 function car(open){
   const trim=min||solid?white:aqua;
   return '<g transform="translate(33 14)" stroke-width="'+(min?5:9)+'">'+
    (open?path('M195 123L235 17Q299 9 332 31L295 126Z',min?white:navy)+path('M219 106L248 30Q285 27 312 38',trim):'')+
    path('M12 151L15 107Q17 92 38 89L66 50Q75 39 90 39H160Q175 39 188 55L222 94 270 101Q296 105 299 126L301 153Q301 166 288 166H23Q12 166 12 151Z',min?white:solid?navy:gold)+
    path('M45 91L79 55H116V91ZM130 55H160Q171 55 179 68L198 91H130Z',trim)+path('M212 119H252L260 135H216Z',navy)+path('M267 116H292V134H276ZM13 112H31V131H13Z',min||solid?white:red)+
    path('M106 106H116M124 103V151M97 153H205')+
    [67,239].map(x=>dot(x,162,30,min?white:navy)+dot(x,162,14,min?white:'#d7e6ee')).join('')+'</g>';
 }
 const scenes={
  energy:car(false)+icon('fuel',385,17,191)+icon('plug',555,80,116),
  charge:car(false)+icon('charge',390,18,192)+icon('plug',560,82,110),
  maintenance:car(true)+icon('maintenance',369,8,214)+icon('oil',536,104,147),
  dues:icon('trip',150,9,218)+icon('shield',344,22,204)+'',
  cost:icon('coins',82,57,163)+icon('chart',235,13,194)+icon('calculator',446,21,194),
  calendar:icon('calendar',164,7,218)+icon('clock',359,56,163),
  reminder:icon('reminder',141,12,216)+icon('trip',364,13,210),
  settings:icon('settings',247,8,224)
 };
 for(const [id,scene] of Object.entries(scenes)){
  const bg=solid?({maintenance:'#aef2d5',energy:'#ffebae',charge:'#d9f4ff',dues:'#dbe5ff',cost:'#ccedff',calendar:'#c6e7ff',reminder:'#ffdddc',settings:'#e7defc'}[id]):min?white:'url(#sky)';
  const sky='<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#81d9ff"/><stop offset="1" stop-color="#defaff"/></linearGradient></defs><rect width="720" height="240" stroke="none" fill="'+bg+'"/>';
  const land=solid?'':'<g stroke="'+(min?navy:'none')+'" stroke-width="3">'+path('M-10 183Q50 81 170 166T430 161Q500 139 560 163Q665 70 735 150V260H-10Z',min?white:'#8add84')+path('M-10 211Q146 142 344 202T735 175V260H-10Z',min?white:'#58c894')+path('M36 57Q38 40 55 41Q73 9 96 36Q119 31 126 57ZM570 61Q578 42 595 46Q611 15 636 43Q660 35 670 61Z',white)+'</g>';
  fs.writeFileSync(dir+'banner-'+id+'.svg',svg('0 0 720 240',sky+land+scene));
 }
}
