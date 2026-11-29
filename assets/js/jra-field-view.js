(() => {
 const cfg=JSON.parse(document.querySelector('#day-forecast').textContent);
 const style=document.createElement('style');
 style.textContent='.field-pick{padding:10px 14px;background:#edf5ec;border-left:4px solid #36704a}.field-pick[data-star=True]{background:#fff1c0;border-color:#9c6a07}.field-pick h3,.field-pick p{margin:4px 0}.field-sort{display:flex;flex-wrap:wrap;gap:4px}.field-sort button{min-height:36px}.field-sort button[aria-pressed=true]{background:#18563e;color:white}.jockey-name{font-size:.82em}.live-panel th button{font:inherit;color:inherit}';
 document.head.append(style);
 for(const race of cfg.races){
  const card=document.getElementById(race.race_uid), box=card?.querySelector('.field-pick');
  if(!box)continue;
  const jumps=document.querySelector('.race-jumps a[data-race-uid="'+race.race_uid+'"]');
  if(jumps&&box.dataset.star==='True')jumps.append('★');
  for(const h of race.horses){
   const el=card.querySelector('.horse[data-number="'+h.number+'"] .horse-label');
   if(el&&!el.querySelector('.jockey-name')){const line=document.createElement('span');line.className='jockey-name';line.textContent=' '+(h.jockey||'騎手未確認');el.append(line)}
  }
  const select=card.querySelector('.horse-sort');
  if(!select)continue;
  const bar=document.createElement('div');bar.className='field-sort';select.after(bar);select.hidden=true;
  const available=new Set([...select.options].map(option=>option.value));
  for(const [key,label] of Object.entries({rank:'印順',number:'馬番',first:'1着',second:'2着',top2:'連対',top3:'3着内',market:'人気',jockey:'騎手',name:'馬名'})){
   if(!available.has(key)&&key!=='jockey'&&key!=='name')continue;
   const b=document.createElement('button');b.textContent=label;bar.append(b);
   b.onclick=()=>{const reverse=b.dataset.asc==='true';for(const x of bar.children){x.dataset.asc='false';x.setAttribute('aria-pressed','false')}b.setAttribute('aria-pressed','true');b.dataset.asc=String(!reverse);
    const list=card.querySelector('.all-horses');
    if(key==='jockey'||key==='name'){const lookup=new Map(race.horses.map(h=>[h.number,h[key]]));[...list.children].sort((a,b)=>String(lookup.get(+a.dataset.number)||'').localeCompare(String(lookup.get(+b.dataset.number)||''),'ja')).forEach(x=>list.append(x))}
    else{select.value=key;select.dispatchEvent(new Event('change'))}
    const rows=[...list.children];
    const active=rows.filter(x=>x.dataset.inactive!=='true');
    const inactive=rows.filter(x=>x.dataset.inactive==='true');
    if(reverse)active.reverse();
    for(const row of [...active,...inactive])list.append(row);
   };
  }
 }
 document.addEventListener('click',e=>{
  const th=e.target.closest('.live-panel th');if(!th)return;
  const t=th.closest('table'),i=th.cellIndex,dir=th.dataset.desc==='yes'?1:-1;th.dataset.desc=dir===1?'no':'yes';
  const val=row=>row.cells[i].textContent;
  const rows=[...t.tBodies[0].rows];rows.sort((a,b)=>{const x=parseFloat(val(a)),y=parseFloat(val(b));if(i>0&&Number.isFinite(x)!==Number.isFinite(y))return Number(!Number.isFinite(x))-Number(!Number.isFinite(y));return dir*(Number.isFinite(x)&&Number.isFinite(y)?x-y:val(a).localeCompare(val(b),'ja',{numeric:true}))}).forEach(row=>t.tBodies[0].append(row));
 });
})();

