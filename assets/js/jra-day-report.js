(() => {
  'use strict';
  const config = JSON.parse(document.getElementById('day-forecast').textContent);
  const authority=config.authority||'jra';
  const stored = JSON.parse(document.getElementById('day-results').textContent);
  const tabs = [...document.querySelectorAll('[role=tab]')];
  const panels = [...document.querySelectorAll('.venue-panel')];
  const cards = [...document.querySelectorAll('.race')];
  const status = document.getElementById('result-status');
  const button = document.getElementById('refresh-results');
  const labels = {confirmed:'全着順・払戻掲載',partial:'速報・着順／払戻の確認待ち',not_started:'保存時は発走前',pending:'確定待ち',error:'取得保留',cancelled:'競走取り止め'};
  const payoutKinds = {win:'単勝',place:'複勝',bracket_quinella:'枠連',quinella:'馬連',wide:'ワイド',exacta:'馬単',trio:'三連複',trifecta:'三連単'};
  let active = config.venues[0].venue_key;
  const compactRaces = {};
  const viewStates = {};
  let forecastPromise;
  let lastRefreshStarted = 0;
  let lastRefreshMessage = '';
  const storageKey = 'kba-day-plan:'+authority+':' + config.date + ':' + config.version + (config.storageNamespace?':'+config.storageNamespace:'');
  const escapeWhitespace = text => String(text).replace(/\s/g, '');
  function chooseVenue(key, updateURL=true) {
    if (!config.venues.some(v => v.venue_key===key)) key=config.venues[0].venue_key;
    const previous=active;
    if(updateURL) viewStates[previous]={search:document.getElementById('horse-search').value,filter:document.getElementById('race-filter').value,scroll:window.scrollY};
    active=key;
    if(previous!==key){document.getElementById('horse-search').value=viewStates[key]?.search||'';document.getElementById('race-filter').value=viewStates[key]?.filter||'all';}
    tabs.forEach(t => { const on=t.dataset.venue===key;t.setAttribute('aria-selected',String(on));t.tabIndex=on?0:-1; });
    panels.forEach(p => p.hidden=p.id!=='venue-'+key);
    document.querySelectorAll('.sticky .race-jumps').forEach(jumps=>jumps.hidden=jumps.dataset.venue!==key);
    if(updateURL) { const u=new URL(location.href);u.searchParams.set('venue',key);if(hashVenue()&&hashVenue()!==key)u.hash='';history.replaceState(null,'',u); }
    filter();
    if(updateURL&&previous!==key&&viewStates[key]) window.scrollTo({top:viewStates[key].scroll,behavior:'instant'});
  }
  function hashVenue() { return config.races.find(r => '#'+r.race_uid===location.hash)?.venue_key; }
  tabs.forEach((tab,i) => {
    tab.addEventListener('click',()=>chooseVenue(tab.dataset.venue));
    tab.addEventListener('keydown',event=>{
      const j=event.key==='Home'?0:event.key==='End'?tabs.length-1:event.key==='ArrowRight'?(i+1)%tabs.length:event.key==='ArrowLeft'?(i-1+tabs.length)%tabs.length:null;
      if(j!==null){event.preventDefault();chooseVenue(tabs[j].dataset.venue);tabs[j].focus();}
    });
  });
  function filter() {
    const q=document.getElementById('horse-search').value.trim().toLowerCase();
    const mode=document.getElementById('race-filter').value;
    const now=Date.now();let visible=0;
    if(config.buyFirst)document.querySelectorAll('.featured-picks').forEach(section=>{
      const links=[...section.querySelectorAll('[data-featured-start]')];
      links.forEach(link=>link.hidden=Date.parse(link.dataset.featuredStart)<=now);
      section.hidden=links.every(link=>link.hidden);
    });
    const matched=[];
    cards.forEach(card=>{
      const closed=Date.parse(card.dataset.start)<=now;
      card.querySelector('.clock-state').textContent=closed?'発走時刻を経過':'';
      if(config.buyFirst&&card.classList.contains('buy-first')) {
        card.classList.toggle('race-closed',closed);
        if(closed)card.querySelector('.decision-badge').textContent='発走済み';
      }
      card.hidden=Boolean(q&&!card.dataset.search.toLowerCase().includes(q))||(mode==='buy'&&(card.dataset.bets!=='true'||(config.buyFirst&&closed)))||(mode==='future'&&closed);
      if(card.dataset.venue===active&&!card.hidden)visible++;
      if(card.dataset.venue===active&&!card.hidden)matched.push(card);
    });
    if(config.compact){
      const requested=config.races.find(r=>'#'+r.race_uid===location.hash&&r.venue_key===active)?.race_uid;
      if(requested&&matched.some(c=>c.id===requested))compactRaces[active]=requested;
      if(!matched.some(c=>c.id===compactRaces[active]))compactRaces[active]=matched[0]?.id;
      cards.filter(c=>c.dataset.venue===active).forEach(c=>c.hidden=c.hidden||c.id!==compactRaces[active]);
      document.querySelectorAll('.race-jumps a[data-race-uid]').forEach(a=>{
        const on=a.dataset.raceUid===compactRaces[active];
        a.setAttribute('aria-current',String(on));
        const found=matched.some(c=>c.id===a.dataset.raceUid);
        if(a.closest('[data-venue]').dataset.venue===active)a.setAttribute('aria-disabled',String(!found));
      });
      // Replace a stale hash after filtering without adding a history entry.
      if(compactRaces[active]&&location.hash!=='#'+compactRaces[active]){
        const u=new URL(location.href);u.hash=compactRaces[active];history.replaceState(null,'',u);
      }
    }
    document.getElementById('empty-state').hidden=visible>0;
  }
  document.getElementById('horse-search').addEventListener('input',filter);
  document.getElementById('race-filter').addEventListener('change',filter);
  window.addEventListener('hashchange',()=>{if(hashVenue())chooseVenue(hashVenue());});
  if(config.compact)document.querySelectorAll(`a[href^="#${authority}-"]`).forEach(a=>a.addEventListener('click',event=>{
    if(a.getAttribute('aria-disabled')==='true'){event.preventDefault();return;}
    const r=config.races.find(r=>'#'+r.race_uid===a.getAttribute('href'));
    if(r){compactRaces[r.venue_key]=r.race_uid;}
  }));
  if(config.buyFirst){
    const params=new URL(location.href).searchParams;
    const future=config.races.filter(r=>Date.parse(r.start_at)>Date.now()).sort((a,b)=>Date.parse(a.start_at)-Date.parse(b.start_at));
    for(const race of future)compactRaces[race.venue_key] ||= race.race_uid;
    chooseVenue(hashVenue()||params.get('venue')||future[0]?.venue_key,false);
  } else chooseVenue(hashVenue()||new URL(location.href).searchParams.get('venue'),false);
  setInterval(filter,30000);
  try {
    const chosen=JSON.parse(localStorage.getItem(storageKey)||'{}');
    document.querySelectorAll('.plan-choice input').forEach(radio=>{if(chosen[radio.name]===radio.value)radio.checked=true;});
  } catch (_) { /* Storage can be disabled; the static plan still works. */ }
  function updateBudget() {
    let total=0;const choices={};
    document.querySelectorAll('.plan-choice input:checked').forEach(r=>{total+=Number(r.dataset.cost);choices[r.name]=r.value;});
    const el=document.getElementById('plan-total');
    el.textContent=config.compact?`仮プラン ${total.toLocaleString()}円 / 上限例 ${config.budget.day_limit_yen.toLocaleString()}円 · 未購入`:`仮プラン全点合計 ${total.toLocaleString()}円 / 上限例 ${config.budget.day_limit_yen.toLocaleString()}円（購入未記録）`;
    el.classList.toggle('over-budget',total>config.budget.day_limit_yen);
    try {localStorage.setItem(storageKey,JSON.stringify(choices));} catch (_) {}
  }
  document.querySelectorAll('.plan-choice input').forEach(r=>r.addEventListener('change',updateBudget));updateBudget();
  document.querySelectorAll('.sort-horses').forEach(btn=>btn.addEventListener('click',()=>{
    const card=btn.closest('.race');const race=config.races.find(r=>r.race_uid===card.id);
    const byNumber=btn.dataset.order!=='number';const list=card.querySelector('.all-horses');
    const rank=n=>race.horses.find(h=>h.number===n).rank||999;
    [...list.children].sort((a,b)=>byNumber?Number(a.dataset.number)-Number(b.dataset.number):rank(Number(a.dataset.number))-rank(Number(b.dataset.number))).forEach(h=>list.append(h));
    btn.dataset.order=byNumber?'number':'rank';btn.textContent=config.compact?(byNumber?'総合順':'馬番順'):(byNumber?'総合順位順に切替':'馬番順に切替');
  }));
  document.querySelectorAll('.horse-sort').forEach(select=>select.addEventListener('change',()=>{
    const card=select.closest('.race');const list=card.querySelector('.all-horses');const key=select.value;
    if(config.buyFirst&&['first','second','top2','top3'].includes(key))card.querySelector('.show-indices').checked=true;
    const reverse=select.dataset.ascending==='true'?-1:1;
    const textOrder=key==='name'||key==='jockey';
    const number=e=>Number(e.dataset.number);
    const value=e=>{const raw=e.dataset[key];return raw===undefined||raw===''?null:textOrder?raw:Number(raw);};
    [...list.children].sort((a,b)=>{
      const inactive=Number(a.dataset.inactive==='true')-Number(b.dataset.inactive==='true');if(inactive)return inactive;
      if(key==='number')return reverse*(number(a)-number(b));
      const av=value(a),bv=value(b);if(av===null||bv===null){if(av!==bv)return av===null?1:-1;}
      else if(av!==bv)return reverse*(textOrder?av.localeCompare(bv,'ja'):['rank','market'].includes(key)?av-bv:bv-av);
      const ar=Number(a.dataset.rank)||999,br=Number(b.dataset.rank)||999;return ar-br||number(a)-number(b);
    }).forEach(h=>list.append(h));
  }));
  function toast(message) { const e=document.createElement('div');e.className='toast';e.role='status';e.textContent=message;document.body.append(e);setTimeout(()=>e.remove(),4000); }
  document.querySelectorAll('.copy-plan').forEach(btn=>btn.addEventListener('click',async()=>{
    const race=config.races.find(r=>r.bet_plans.some(p=>p.plan_id===btn.dataset.planId));
    if(Date.parse(race.start_at)<=Date.now()){toast('発走時刻を過ぎたため、新規購入用コピーを停止しています。');return;}
    const p=race.bet_plans.find(p=>p.plan_id===btn.dataset.planId);
    const text=`${config.date} ${race.venue}${race.race}R ${p.type} ${p.role==='main'?'本線':'別案（本線と入替え）'}\n`+p.tickets.map(t=>`${t.numbers.join(p.ordered?'→':'−')} 各${t.example_stake_yen}円 最低${t.minimum_odds}倍 / 保存時${t.decision_at_snapshot}`).join('\n')+`\n全${p.points}点 最大${p.maximum_example_yen}円。直前価格・取消・状態が未確認なら見送り。実購入未記録。`;
    try {await navigator.clipboard.writeText(text);toast('買い目と価格条件をコピーしました。');} catch (_) {toast('コピーできませんでした。買い目表を参照してください。');}
  }));
  async function getJSON(url) {
    const c=new AbortController();const timer=setTimeout(()=>c.abort(),15000);
    try{const response=await fetch(url,{cache:'no-store',signal:c.signal});if(!response.ok)throw new Error('HTTP '+response.status);return await response.json();}finally{clearTimeout(timer);}
  }
  async function forecastHash() {
    // Result snapshots were matched against this digest by the server renderer.
    // Keep the legacy JSON verification when no validated digest was embedded.
    if(/^[a-f0-9]{64}$/.test(config.forecastSha256||''))return config.forecastSha256;
    if(!forecastPromise) forecastPromise=(async()=>{
      const c=new AbortController();const timer=setTimeout(()=>c.abort(),15000);
      try {
        const response=await fetch(config.jsonFile,{cache:'no-store',signal:c.signal});if(!response.ok)throw new Error('固定予想の取得失敗');
        const text=(await response.text()).replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');const d=JSON.parse(text);
        if(d.authority!==authority||d.date_jst!==config.date||d.forecast_version!==config.version)throw new Error('固定予想の区分・版不一致');
        const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
        return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
      } finally {clearTimeout(timer);}
    })().catch(e=>{forecastPromise=null;throw e;});
    return forecastPromise;
  }
  function adaptJRA(data) {
    if(data.schema_version!=='kba.results/1'||data.authority!=='jra'||!data.forecast_ref)throw new Error('JRA共通結果形式が不正');
    const venue=config.venues.find(v=>v.venue_key===data.venue_key);
    return {authority:'jra',date_jst:data.date_jst,venue_key:data.venue_key,baba_code:data.baba_code??venue?.baba_code,forecast_version:data.forecast_ref.version,forecast_sha256:data.forecast_ref.sha256,market:data.market||{},updated_at:data.updated_at,last_poll_at:data.last_poll_at,refresh_interval_minutes:2,complete:data.races.every(r=>['confirmed','cancelled'].includes(r.status)),races:data.races.map(r=>({race:r.race_no,start_at:r.start_at,status:r.status,source:r.source,refresh_error:r.refresh_error,payouts_status:r.payouts_status||{},rows:r.rows.map(h=>({number:h.number,name:h.name,finish:Number.isInteger(h.finish)?h.finish:h.official_status_text||'未確定',runner_status:h.runner_status,jockey:h.jockey,frame:h.frame,corners:h.corners,final_popularity:h.final_popularity})),refunds:r.payouts.map(p=>({kind:payoutKinds[p.kind]||p.kind,numbers:p.numbers,number_type:p.number_type,combination:p.numbers.join(['exacta','trifecta'].includes(p.kind)?'→':'−'),yen_per_100:p.yen_per_100}))}))};
  }
  function adaptResults(data) {
    if(authority!=='nar')return adaptJRA(data);
    if(data.schema_version!==1||!Array.isArray(data.races))throw new Error('地方結果形式が不正');
    const aliases={'枠連複':'枠連','馬連複':'馬連','馬連単':'馬単','枠連単':'枠単'};
    return {...data,authority:'nar',races:data.races.map(r=>({...r,refunds:(r.refunds||[]).map(p=>({...p,kind:aliases[p.kind]||p.kind,number_type:p.kind.startsWith('枠')?'bracket':'horse'}))}))};
  }
  function validate(data,key,digest) {
    const venue=config.venues.find(v=>v.venue_key===key);
    if(data.authority!==authority||data.date_jst!==config.date||data.venue_key!==key||data.baba_code!==venue.baba_code||data.forecast_version!==config.version||(digest&&data.forecast_sha256!==digest))throw new Error('結果の対象・予想版が不一致');
    if(!Number.isFinite(Date.parse(data.updated_at))||!Array.isArray(data.races))throw new Error('結果の保存時刻・構造が不正');
    const expected=config.races.filter(r=>r.venue_key===key);const nums=new Set();
    for(const rr of data.races){
      const race=expected.find(r=>r.race===rr.race);if(!race||nums.has(rr.race))throw new Error('レース番号不一致');nums.add(rr.race);
      if(!labels[rr.status]||!Array.isArray(rr.rows)||rr.status==='confirmed'&&rr.rows.length!==race.horses.length)throw new Error('結果の状態・全頭着順が不正');
      const runners=new Set();
      for(const row of rr.rows){const horse=race.horses.find(h=>h.number===row.number);if(!horse||runners.has(row.number)||escapeWhitespace(row.name)!==escapeWhitespace(horse.name))throw new Error('馬番・馬名不一致');runners.add(row.number);}
    }
    if(nums.size!==expected.length)throw new Error('対象レースの不足');
  }
  function merge(data,key) {
    const prev=stored[key];
    if(prev&&Date.parse(prev.updated_at)>Date.parse(data.updated_at))return prev;
    if(config.liveTrends&&prev?.market){
      data.market ||= {};
      for(const [no,item] of Object.entries(prev.market)){
        if(item.final){
          data.market[no] ||= item;
          data.market[no].final=item.final;
        }
      }
    }
    if(prev) for(let i=0;i<data.races.length;i++) {
      const r=data.races[i];const old=prev.races.find(p=>p.race===r.race);
      if(old&&(['confirmed','cancelled'].includes(old.status)&&!['confirmed','cancelled'].includes(r.status)||old.rows.length>r.rows.length&&r.status!=='confirmed')) data.races[i]={...old,refresh_error:'新しい取得では確定情報が揃わず、既知の結果を保持'};
    }
    data.complete=data.races.every(r=>['confirmed','cancelled'].includes(r.status));
    stored[key]=data;draw(key);return data;
  }
  function drawPayouts(container,rr) {
    const open=container.children[0]?.open;
    container.replaceChildren();
    if(!rr.rows.length&&!rr.refunds?.length)return;
    const kinds={...payoutKinds};if((rr.refunds||[]).some(p=>p.kind==='枠単'))kinds.bracket_exacta='枠単';
    const details=document.createElement('details');details.className='official-payouts';details.open=typeof open==='boolean'?open:true;
    const summary=document.createElement('summary');summary.textContent=`結果・払戻（全${Object.keys(kinds).length}式別／100円）`;details.append(summary);
    const finish=[1,2,3].map(rank=>{const nums=rr.rows.filter(r=>r.finish===rank).map(r=>r.number);return nums.length?`${rank}着 ${nums.join('・')}`:'';}).filter(Boolean);
    if(finish.length){const p=document.createElement('p');p.className='official-top-finish';p.textContent=finish.join(' / ');details.append(p);}
    const table=document.createElement('table');table.className='payout-table';const head=document.createElement('thead');const row=document.createElement('tr');
    for(const text of ['式別','的中番号・払戻金']){const th=document.createElement('th');th.scope='col';th.textContent=text;row.append(th);}head.append(row);table.append(head);
    const body=document.createElement('tbody');
    for(const [kind,label] of Object.entries(kinds)){
      const row=document.createElement('tr');row.dataset.kind=kind;const th=document.createElement('th');th.scope='row';th.textContent=['bracket_quinella','bracket_exacta'].includes(kind)?label+'（枠番）':label;
      const td=document.createElement('td');const entries=(rr.refunds||[]).filter(p=>p.kind===label);
      for(const payout of entries){const line=document.createElement('div');line.className='payout-line';const nums=document.createElement('span');nums.textContent=payout.numbers.join(['exacta','trifecta','bracket_exacta'].includes(kind)?'→':'−');const money=document.createElement('b');money.textContent=payout.yen_per_100.toLocaleString()+'円';line.append(nums,money);td.append(line);}
      if(!entries.length){const span=document.createElement('span');span.className='payout-pending';span.textContent=rr.payouts_status?.[kind]==='not_offered'?'発売なし':'未掲載・確認待ち';td.append(span);}
      row.append(th,td);body.append(row);
    }
    table.append(body);details.append(table);
    if(rr.source?.retrieved_at){const p=document.createElement('p');p.className='payout-checked';p.textContent='公式確認 '+rr.source.retrieved_at.slice(11,19)+' JST · 各100円あたり';details.append(p);}
    container.append(details);
  }
  function draw(key) {
    const data=stored[key];if(!data)return; if(config.liveTrends)window.dispatchEvent(new CustomEvent("kba:results",{detail:{key,data}}));
    for(const rr of data.races){
      const race=config.races.find(r=>r.venue_key===key&&r.race===rr.race);const card=document.getElementById(race.race_uid);
      const note=card.querySelector('.race-result-status');note.replaceChildren();
      note.append((labels[rr.status]||'未確定')+' · 保存 '+data.updated_at.slice(5,16).replace('T',' ')+' JST');
      if(rr.source){const a=document.createElement('a');a.href=rr.source.url;a.textContent=' / 公式確認 '+rr.source.retrieved_at.slice(11,19)+' JST';note.append(a);}
      else if(rr.status==='error')note.append(' / 公式取得に失敗。着順をまだ保存できていません。');
      if(rr.refresh_error)note.append(' / 既知の結果を保持');
      for(const h of race.horses){const row=rr.rows.find(r=>r.number===h.number);const el=card.querySelector(`.horse[data-number="${h.number}"] .horse-finish`);
        el.textContent=row?(Number.isInteger(row.finish)?row.finish+'着':String(row.finish)):h.status_at_snapshot==='withdrawn'?'取消':rr.status==='cancelled'?'競走取止':config.compact?'—':rr.status==='not_started'?'保存時は発走前':'未確定';
        el.classList.toggle('podium',Boolean(row&&Number.isInteger(row.finish)&&row.finish<=3));
      }
      drawPayouts(card.querySelector('.payouts'),rr);
      for(const plan of race.bet_plans){const el=card.querySelector(`[data-plan-result="${plan.plan_id}"]`);
        if(rr.status!=='confirmed'){el.textContent=config.compact?'結果待ち · 実購入未記録':'掲載案の結果：確定待ち／実購入未記録';continue;}
        const eligible=plan.tickets.filter(t=>t.price_condition_at_snapshot===true);
        if(plan.price_rule!=='individual'&&plan.all_points_price_condition_at_snapshot!==undefined&&eligible.length!==plan.tickets.length){el.textContent='保存価格条件では構成全点を見送り（1点以上が未達・未取得）／実購入未記録';continue;}
        if(!eligible.length){el.textContent='保存価格条件では全点見送り／実購入未記録';continue;}
        if(rr.rows.some(row=>!Number.isInteger(row.finish)&&eligible.some(t=>t.numbers.includes(row.number)))){el.textContent='対象買い目に取消・除外等を含むため返還の照合待ち。収支判定は保留／実購入未記録';continue;}
        const prices=rr.refunds.filter(p=>p.kind===plan.type);
        if(!prices.length){el.textContent='該当券種の払戻未確認。判定保留';continue;}
        let paid=0,cost=0,hits=0;
        for(const ticket of eligible){cost+=ticket.example_stake_yen;const same=x=>(plan.ordered?[...x]:[...x].sort((a,b)=>a-b)).join('-');const p=prices.find(p=>same(p.numbers)===same(ticket.numbers));if(p){hits++;paid+=p.yen_per_100*ticket.example_stake_yen/100;}}
        el.textContent=`保存価格条件だけでの参考照合：${hits}/${eligible.length}点的中、${cost}円→${paid}円。直前条件未確認・実購入収支ではありません。`;
      }
    }
  }
  for(const key of Object.keys(stored)){try{validate(stored[key],key,null);draw(key);}catch(_){delete stored[key];}}
  function showRefreshStatus() {
    if(button.disabled)return;
    const warnings=[];
    for(const v of config.venues){
      const data=stored[v.venue_key];
      const due=data?.races.some(r=>Date.parse(r.start_at)<=Date.now()&&!['confirmed','cancelled'].includes(r.status));
      const limit=Math.max(3,3*(Number(data?.refresh_interval_minutes)||2));
      if(data&&!data.complete&&due&&Date.now()-Date.parse(data.updated_at)>limit*60000)
        warnings.push(`${v.label}は保存更新から${limit}分超。収集・公開が停止している可能性があります。`);
    }
    status.textContent=lastRefreshMessage+(warnings.length?' / '+warnings.join(' / '):'');
    status.classList.toggle('update-warning',warnings.length>0);
    if(config.compact&&warnings.length)document.querySelector('#results-panel details').open=true;
  }
  async function refresh(automatic=false) {
    if(button.disabled||automatic&&document.hidden||automatic&&config.venues.every(v=>stored[v.venue_key]?.complete))return;
    lastRefreshStarted=Date.now();
    button.disabled=true;status.textContent='最新コミットと会場別結果を確認中…';
    try {
      const digest=await forecastHash();let base,origin;
      try {const head=await getJSON('https://api.github.com/repos/ZunchiLab/KBA/commits/main?ts='+Date.now());if(!/^[a-f0-9]{40}$/.test(head.sha))throw new Error('Invalid SHA');base=`https://raw.githubusercontent.com/ZunchiLab/KBA/${head.sha}/`;origin='GitHub最新コミット';}
      catch (_){base='https://raw.githubusercontent.com/ZunchiLab/KBA/main/';origin='GitHub mainの保存データ（最新コミット確認不可）';}
      const outcomes=await Promise.allSettled(config.venues.map(async v=>{
        const versionPath=config.version==='v1'?'':config.version+'/';
        const path=authority==='nar'?`data/results/nar/${config.date}/${versionPath}${v.venue_key}.json`:`data/results/jra/${config.date}/${config.version}/${v.venue_key}.json`;
        let incoming,fallback=false;
        try {incoming=await getJSON(base+path+'?ts='+Date.now());}
        catch(error){
          incoming=await getJSON(new URL('../',location.href).href+path+'?ts='+Date.now());
          fallback=true;
        }
        incoming=adaptResults(incoming);validate(incoming,v.venue_key,digest);
        const data=merge(incoming,v.venue_key);
        const confirmed=data.races.filter(r=>r.status==='confirmed').length;
        const errors=data.races.filter(r=>r.status==='error').length;
        return v.label+': '+confirmed+'R確定 / 保存 '+data.updated_at.slice(11,19)+' JST'+(errors?' / 公式取得失敗 '+errors+'R':'')+(data.complete?' 全対象確定':'')+(fallback?' / 最新データ配信に失敗・公開サイトの保存結果を表示':'');
      }));
      const ok=outcomes.filter(x=>x.status==='fulfilled').map(x=>x.value);const failed=outcomes.filter(x=>x.status==='rejected').length;
      lastRefreshMessage=origin+' / '+ok.join(' / ')+(failed?` / ${failed}会場の取得に失敗。既知の印・結果を保持しています。`:'')+' / 画面確認 '+new Date().toLocaleTimeString('ja-JP',{timeZone:'Asia/Tokyo',hour12:false})+' JST';
    } catch(e){lastRefreshMessage='結果の取得・照合に失敗しました。既知の印・結果は保持しています。 '+e.message;}
    finally{button.disabled=false;showRefreshStatus();}
  }
  button.addEventListener('click',()=>refresh());
  // Mobile browsers suspend timers while hidden. Refresh immediately on return,
  // rather than leaving the last successful message visible for another interval.
  const resume=()=>{showRefreshStatus();if(!document.hidden&&Date.now()-lastRefreshStarted>5000)refresh(true);};
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('pageshow',resume);
  window.addEventListener('focus',resume);
  lastRefreshMessage=status.textContent;
  showRefreshStatus();setInterval(showRefreshStatus,30000);
  refresh(true);setInterval(()=>refresh(true),120000);
})();
