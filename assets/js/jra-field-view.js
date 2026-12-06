(() => {
 const cfg=JSON.parse(document.querySelector('#day-forecast').textContent);
 const style=document.createElement('style');
 style.textContent='.field-pick{padding:10px 14px;background:#edf5ec;border-left:4px solid #36704a}.field-pick[data-star=True]{background:#fff1c0;border-color:#9c6a07}.field-pick h3,.field-pick p{margin:4px 0}.field-sort{display:flex;flex-wrap:wrap;gap:4px}.field-sort button{min-height:36px}.field-sort button[aria-pressed=true]{background:#18563e;color:white}.jockey-name{font-size:.82em}.live-panel th button{font:inherit;color:inherit}';
 document.head.append(style);
 for(const race of cfg.races){
  const card=document.getElementById(race.race_uid), box=card?.querySelector('.field-pick');
  if(!card)continue;
  const jumps=document.querySelector('.race-jumps a[data-race-uid="'+race.race_uid+'"]');
  if(jumps&&box?.dataset.star==='True')jumps.append('★');
  for(const h of race.horses){
   const horse=card.querySelector('.horse[data-number="'+h.number+'"]');
   if(!horse)continue;
   horse.dataset.name=h.name;
   horse.dataset.jockey=h.jockey||'';
   const el=horse.querySelector('.horse-label');
   if(el&&!el.querySelector('.jockey-name')){const line=document.createElement('span');line.className='jockey-name';line.textContent=' '+(h.jockey||'騎手未確認');el.append(line)}
  }
  const select=card.querySelector('.horse-sort');
  if(!select)continue;
  const bar=document.createElement('div');bar.className='field-sort';select.after(bar);select.hidden=true;
  const available=new Map([...select.options].map(option=>[option.value,option]));
  const buttons=new Map();
  let clicked;
  function addButton(group,option,label,simulation=false){
   const button=document.createElement('button');
   button.type='button';button.textContent=label;
   if(simulation){
    button.setAttribute('aria-label',option.textContent+'順');
    button.disabled=option.parentElement.disabled;
   }
   group.append(button);buttons.set(option.value,button);
   button.onclick=()=>{
    select.dataset.ascending=String(!simulation&&select.value===option.value&&clicked===option.value&&select.dataset.ascending!=='true');
    clicked=option.value;
    select.value=option.value;select.dispatchEvent(new Event('change'));
   };
  }
  for(const [key,label] of Object.entries({rank:'印順',number:'馬番',first:'1着',second:'2着',top2:'連対',top3:'3着内',market:'人気',jockey:'騎手',name:'馬名'})){
   let option=available.get(key);
   if(!option&&(key==='jockey'||key==='name')){
    option=new Option(label,key);
    select.append(option);
   }
   if(option)addButton(bar,option,label);
  }
  const simulationOptions=select.querySelector('[data-simulation-sort]');
  if(simulationOptions){
   const group=document.createElement('div');group.className='field-sort field-sort-sim';
   group.setAttribute('role','group');group.setAttribute('aria-label','シミュレーション順');
   const label=document.createElement('span');label.textContent='試行順';group.append(label);
   card.querySelector('.horse-toolbar').after(group);
   for(const option of simulationOptions.children)addButton(group,option,option.textContent.replace('試行 ',''),true);
  }
  const sync=()=>{for(const [key,button] of buttons)button.setAttribute('aria-pressed',String(select.value===key));};
  select.addEventListener('change',sync);sync();
 }
 document.addEventListener('click',e=>{
  const th=e.target.closest('.live-panel th');if(!th)return;
  const t=th.closest('table'),i=th.cellIndex,dir=th.dataset.desc==='yes'?1:-1;th.dataset.desc=dir===1?'no':'yes';
  const val=row=>row.cells[i].textContent;
  const rows=[...t.tBodies[0].rows];rows.sort((a,b)=>{const x=parseFloat(val(a)),y=parseFloat(val(b));if(i>0&&Number.isFinite(x)!==Number.isFinite(y))return Number(!Number.isFinite(x))-Number(!Number.isFinite(y));return dir*(Number.isFinite(x)&&Number.isFinite(y)?x-y:val(a).localeCompare(val(b),'ja',{numeric:true}))}).forEach(row=>t.tBodies[0].append(row));
 });
})();

