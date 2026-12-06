(() => {
  'use strict';
  const config=JSON.parse(document.getElementById('day-forecast').textContent);
  if(!config.liveTrends)return;
  const feeds=JSON.parse(document.getElementById('day-results').textContent);
  const nar=config.authority==='nar';
  const labels={turf:'芝',dirt:'ダート',hurdle:'障害'};
  const styleLabels=['逃げ','先行','差し','追込','未判定'];
  const kinds={wide:'ワイド',quinella:'馬連',trio:'三連複',trifecta:'三連単',exacta:'馬単'};
  const esc=value=>String(value??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const table=(head,rows)=>'<table><thead><tr>'+head.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+(head.includes('2着内期待比')&&/^\d+(?:\.\d+)?×/.test(String(v))?'<div style="height:4px;background:linear-gradient(to right,#e3e9e5 49%,#666 49%,#666 51%,#e3e9e5 51%)"><div style="height:4px;position:relative;margin-left:'+Math.min(50,parseFloat(v)*50)+'%;width:'+Math.min(50,Math.abs(parseFloat(v)-1)*50)+'%;background:'+(parseFloat(v)>=1?'#288365':'#b68f40')+'"></div></div>':head.includes('2着内率')&&/^\d+%$/.test(String(v))?'<div style="height:3px;background:#e4eae7"><div style="height:3px;background:#318167;width:'+parseInt(v,10)+'%"></div></div>':'')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  const time=stamp=>stamp?stamp.slice(11,19)+' JST':'未確認';
  const deadlineFor=race=>Date.parse(race.start_at)-6*60000;
  const deadlineText=race=>new Date(deadlineFor(race)).toLocaleTimeString('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hour12:false});
  const revisionFor=(race,feed)=>{
    const start=Date.parse(race.start_at);
    const record=feed?.market?.[String(race.race)];
    if(record?.final?.revision)return record.final.revision;
    const limit=Date.now()<start?deadlineFor(race):start;
    return (record?.snapshots||[]).filter(s=>s.revision&&Date.parse(s.revision.calculated_at)<=limit).at(-1)?.revision;
  };
  function finalPrices(tickets,latest){
    return tickets.map(ticket=>{
      const quote=latest?.tickets?.find(t=>t.kind===ticket.kind&&t.numbers.join('-')===ticket.numbers.join('-'));
      return {...ticket,lower:quote?.lower??null,upper:quote?.upper??null};
    });
  }
  const horseName=(race,n)=>n+' '+(race.horses.find(h=>h.number===n)?.name||'');
  function revisionReason(entry){
    if(!entry)return '';
    return entry.factors.filter(f=>f.weight!==0).map(f=>{
      if(f.field==='market')return '単勝 '+f.morning_odds+'→'+f.latest_odds+'倍（相対支持 '+Math.round((f.ratio-1)*100)+'%）';
      const label=f.field==='jockey'?'騎手':f.field==='style'?'脚質':'枠';
      return label+' '+f.group+' '+f.placed+'/'+f.starts+'頭、人気帯比較 '+(f.difference>=0?'+':'')+Math.round(f.difference*100)+'pt';
    }).join('／')||'近接候補の比較または取消による順位変化';
  }
  // Separate saved ranking corrections from descriptive, headcount-adjusted tendencies.
  // Do not recompute historical evidence from results published after the cutoff.
  const trendFields={style:'脚質',jockey:'騎手',frame:'枠',side:'枠（内外）'};
  function trendBadgeText(f){
    return trendFields[f.field]+' '+(f.field==='frame'?f.group+'枠':f.group);
  }
  function positiveTrends(entry){
    return (entry?.factors||[]).filter(f=>Object.hasOwn(trendFields,f.field)&&Number.isFinite(f.weight)&&f.weight>0);
  }
  function referenceTrends(race,feed,revision){
    const cutoff=Math.min(Date.now(),deadlineFor(race),Date.parse(revision.calculated_at));
    const prior=(feed?.races||[]).filter(rr=>rr.status==='confirmed'&&(rr.race??rr.race_no)<race.race&&Date.parse(rr.source?.retrieved_at||rr.source_checked_at)<=cutoff);
    const rows=[], used=[];
    for(const rr of prior){
      const original=config.races.find(r=>r.venue_key===race.venue_key&&r.race===(rr.race??rr.race_no)&&r.surface===race.surface);
      if(!original)continue;
      const started=rr.rows.filter(h=>!['withdrawn','excluded'].includes(h.runner_status)&&!['取消','除外'].includes(h.finish));
      if(!started.length)continue;
      const expected=started.filter(h=>Number.isInteger(h.finish)&&h.finish>=1&&h.finish<=3).length/started.length;
      if(!expected)continue;
      used.push(rr.race??rr.race_no);
      for(const row of started){
        const first=row.corners?.[0];
        const position=Number.isInteger(first)&&first>=1&&first<=started.length?(first-1)/Math.max(1,started.length-1):null;
        rows.push({race:rr.race??rr.race_no,placed:Number.isInteger(row.finish)&&row.finish>=1&&row.finish<=3,expected,
          style:position===null?null:styleLabels[first===1?0:position<=.38?1:position<=.7?2:3],
          frame:row.frame??original.horses?.find(h=>h.number===row.number)?.frame,
          jockey:(row.jockey||'').replace(/\s/g,'')});
      }
    }
    const snapshot=(feed?.market?.[String(race.race)]?.snapshots||[]).find(s=>s.checked_at===revision.source_checked_at&&Date.parse(s.checked_at)<=cutoff);
    return current=>{
      if(used.length<2||!current)return [];
      const currentJockey=snapshot?.runners?.find(h=>h.number===current.number)?.jockey||current.jockey;
      const groups={style:current.style,frame:current.frame,jockey:(currentJockey||'').replace(/\s/g,'')};
      return Object.entries(groups).flatMap(([field,group])=>{
        if(!group)return [];
        const selected=rows.filter(r=>r[field]===group);
        const races=new Set(selected.map(r=>r.race)).size;
        const placed=selected.filter(r=>r.placed).length, expected=selected.reduce((sum,r)=>sum+r.expected,0);
        const ratio=(placed+3)/(expected+3);
        return races>=2&&selected.length>=2&&ratio>=1.08?[{field,group,starts:selected.length,races,placed,expected_placed:expected,ratio,weight:0,reference:true,totalRaces:used.length}]:[];
      });
    };
  }
  function oddsSnapshot(race,feed,now=Date.now()){
    const cutoff=Math.min(now,Date.parse(race.start_at));
    return (feed?.market?.[String(race.race)]?.snapshots||[]).filter(s=>Number.isFinite(Date.parse(s.checked_at))&&Date.parse(s.checked_at)<=cutoff)
      .slice().sort((a,b)=>Date.parse(a.checked_at)-Date.parse(b.checked_at)).at(-1);
  }
  function oddsChange(horse,snapshot){
    const fresh=snapshot?.runners?.find(h=>h.number===horse?.number);
    const before=horse?.win, after=fresh?.win;
    if(fresh?.status!=='出走'||!Number.isFinite(before)||before<=0||!Number.isFinite(after)||after<=0)return null;
    return {before,after,direction:after>before?'up':after<before?'down':'flat',percent:(after/before-1)*100,at:snapshot.checked_at,morningAt:horse.market_at};
  }
  function renderHorseOdds(horse,race,snapshot){
    horse.querySelector('.horse-odds-chip')?.remove();
    const h=race.horses.find(h=>h.number===Number(horse.dataset.number));
    const data=oddsChange(h,snapshot),label=horse.querySelector('.horse-label');
    if(!data||!label)return;
    const arrow={up:'↑',down:'↓',flat:'→'}[data.direction];
    const direction={up:'上昇',down:'下落',flat:'変化なし'}[data.direction];
    const fmt=n=>Number(n).toFixed(1);
    const button=document.createElement('button');button.type='button';button.className='horse-odds-chip odds-'+data.direction;
    button.textContent='単 '+fmt(data.after)+arrow;button.setAttribute('aria-label','単勝オッズ '+fmt(data.before)+'から'+fmt(data.after)+'倍、'+direction+'。詳細を表示');
    button.addEventListener('click',event=>{
      event.preventDefault();event.stopPropagation();
      let dialog=document.getElementById('horse-trend-dialog');
      if(!dialog){dialog=document.createElement('dialog');dialog.id='horse-trend-dialog';dialog.className='horse-trend-dialog';document.body.append(dialog);}
      dialog.innerHTML='<h3>'+esc(horseName(race,h.number))+' ／ 単勝オッズ</h3><dl>'+
        '<dt>朝の保存オッズ</dt><dd>'+fmt(data.before)+'倍<br>'+esc(time(data.morningAt))+'</dd>'+
        '<dt>最新の発走前保存</dt><dd>'+fmt(data.after)+'倍 '+arrow+'<br>'+esc(time(data.at))+'</dd>'+
        '<dt>変化</dt><dd>'+direction+' '+(data.percent>0?'+':'')+data.percent.toFixed(1)+'%</dd></dl>'+
        '<p class="live-small">朝版からの単勝オッズの変化。下落は単勝価格が安くなったことを示します。支持の増減の参考であり、好走の保証や順位の変更ではありません。確定予想は固定します。</p>'+
        '<form method="dialog"><button type="submit">閉じる</button></form>';
      if(!dialog.open)dialog.showModal();
    });
    (label.querySelector('.jockey-name')||label).append(button);
  }
  function renderHorseTrends(horse,entry,revision,race,references=[]){
    horse.querySelector('.horse-trend-badges')?.remove();
    const actual=positiveTrends(entry);
    const factors=[...actual,...references.filter(f=>!actual.some(a=>a.field===f.field||(a.field==='side'&&f.field==='frame')))];
    const label=horse.querySelector('.horse-label');
    if(!label||!factors.length)return;
    const chips=document.createElement('span');
    chips.className='horse-trend-badges';
    for(const f of factors){
      const button=document.createElement('button');
      button.type='button';button.className='horse-trend-chip'+(f.reference?' trend-reference':'');
      button.textContent=(f.reference?'· ':'+ ')+(f.field==='style'?f.group:f.field==='jockey'?'騎手':f.field==='frame'?f.group+'枠':f.group+'枠');
      button.setAttribute('aria-label',trendBadgeText(f)+'の当日傾向の根拠を表示');
      button.addEventListener('click',event=>{
        event.preventDefault();event.stopPropagation();
        let dialog=document.getElementById('horse-trend-dialog');
        if(!dialog){
          dialog=document.createElement('dialog');dialog.id='horse-trend-dialog';
          dialog.className='horse-trend-dialog';
          document.body.append(dialog);
        }
        const diff=Number(f.difference);
        const expected=Number(f.expected_placed);
        const title=horseName(race,entry?.number??Number(horse.dataset.number))+' ／ '+trendBadgeText(f);
        dialog.innerHTML='<h3>'+esc(title)+'</h3><p><b>'+(f.reference?'当日の参考傾向（順位補正には未使用）':'予想の順位補正に使用したプラス材料')+'</b></p>'+
          '<dl><dt>同場・同馬場の対象</dt><dd>'+esc(f.reference?f.totalRaces:revision.same_surface_results?.length)+'R（対象グループ '+esc(f.races)+'R）</dd>'+
          '<dt>3着内</dt><dd>'+esc(f.placed)+' / '+esc(f.starts)+'頭</dd>'+
          '<dt>'+(f.reference?'頭数からの期待頭数':'人気帯からの期待頭数')+'</dt><dd>'+esc(Number.isFinite(expected)?expected.toFixed(2):'未確認')+'頭</dd>'+
          (f.reference?'<dt>頭数調整期待比</dt><dd>'+esc(f.ratio.toFixed(2))+'×（参考）</dd>':'<dt>期待との差</dt><dd>'+esc(Number.isFinite(diff)?(diff*100).toFixed(1):'未確認')+'ポイント</dd><dt>順位比較の補正</dt><dd>+'+esc(f.weight)+'（確率ではありません）</dd>')+
          '<dt>予想データ時刻</dt><dd>'+esc(time(revision.calculated_at))+'</dd></dl>'+
          '<p class="live-small">'+(f.reference?'同場・同馬場の発走前確定結果、全距離の頭数調整（実績+3）/（期待+3）。2R以上かつ1.08倍以上を参考表示。人気・級・距離は未調整。順位や買い目は変更しません。':'同場・同じ芝/ダートの発走前確定結果を人気帯（上位3人気／その他）で比較。距離・級・馬場状態は未調整。少数標本の試験補正で、的中向上は未検証。')+'</p>'+
          '<form method="dialog"><button type="submit">閉じる</button></form>';
        if(!dialog.open)dialog.showModal();
      });
      chips.append(button);
    }
    (label.querySelector('.jockey-name')||label).append(chips);
  }
  if(!nar){
    const css=document.createElement('style');
    css.textContent='.inline-simulation{display:block;color:#466d82;font-size:.65rem;line-height:1.3;font-variant-numeric:tabular-nums}.inline-sim-note{font-size:.68rem;color:#466d82;margin:3px 0}.horse-trend-badges{display:inline-flex;gap:4px;flex-wrap:wrap;vertical-align:baseline;margin-left:4px}.horse-trend-chip{border:0;background:transparent;color:#24744f;border-radius:2px;padding:1px 2px;font-size:.65rem;line-height:1.4;white-space:nowrap;text-align:left;cursor:pointer;font-weight:600}.horse-trend-chip.trend-reference{color:#688b75;font-weight:400}.horse-odds-chip{border:0;background:transparent;font-size:.66rem;font-weight:600;padding:1px 3px;margin-left:4px;white-space:nowrap;cursor:pointer;font-variant-numeric:tabular-nums}.horse-odds-chip.odds-down{color:#24744f}.horse-odds-chip.odds-up{color:#986b39}.horse-odds-chip.odds-flat{color:#758079;font-weight:400}.horse-trend-dialog{width:min(90vw,420px);max-height:80vh;overflow:auto;border:1px solid #b8d9c4;border-radius:12px;padding:16px;color:#20372a;background:#fff}.horse-trend-dialog::backdrop{background:#0006}.horse-trend-dialog dl{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:12px 0}.horse-trend-dialog dt{font-weight:bold}.horse-trend-dialog dd{margin:0}.horse-trend-dialog form button{width:100%;min-height:42px}.horse-trend-dialog h3{margin-top:0}';
    document.head.append(css);
  }
  function renderInlineSimulation(race,body,feed){
    const engine=globalThis.KbaRaceSimulation;
    if(!engine?.autoRun)return;
    const result=engine.autoRun(race,feed,config.fixedAt,config.simulationModel);
    const values=new Map((result?.horses||[]).map((h,i)=>[h.number,engine.finishMetrics(result.counts[i])]));
    const metrics={first:'1着',second:'2着',third:'3着',top2:'連',top3:'圏'};
    const options=body.querySelector('[data-simulation-sort]');
    if(options)options.disabled=!result;
    for(const button of body.querySelectorAll('.field-sort-sim button'))button.disabled=!result;
    for(const horse of body.querySelectorAll('.horse')){
      const counts=values.get(Number(horse.dataset.number));
      for(const key of Object.keys(metrics)){
        const field='sim'+key[0].toUpperCase()+key.slice(1);
        if(counts)horse.dataset[field]=String(counts[key]);
        else delete horse.dataset[field];
      }
      const label=horse.querySelector('.horse-label');if(!label)continue;
      let line=label.querySelector('.inline-simulation');
      if(!counts){line?.remove();continue;}
      if(!line){line=document.createElement('span');line.className='inline-simulation';label.append(line);}
      const pct=n=>(100*n/result.trials).toFixed(1)+'%';
      line.textContent=Object.entries(metrics).map(([key,label])=>label+' '+pct(counts[key])).join(' · ');
      line.title='10,000回のモデル内割合（未校正）／'+result.priceNote+' '+time(result.priceAt)+'。詳細はシミュレーションタブ';
    }
    const toolbar=body.querySelector('.horse-toolbar');
    if(toolbar){
      let note=body.querySelector('.inline-sim-note');
      if(!note){note=document.createElement('p');note.className='inline-sim-note';toolbar.after(note);}
      note.textContent=result?'自動試行 1万回｜連=2着内・圏=3着内｜'+result.priceNote+' '+time(result.priceAt)+(result.statusNote.includes('前回確認')?'｜出走情報も前回確認':result.statusNote.includes('データなし')?'｜出走情報は朝版':'')+'｜未校正':'自動試行：資料不足';
    }
  }
  function trendTrialHTML(race, trial, wasOpen){
    if(!trial?.rows?.length)return '';
    const plus=trial.rows.filter(h=>h.utility_add>0);
    const gains=plus.filter(h=>h.top3>h.base_top3).sort((a,b)=>(b.top3-b.base_top3)-(a.top3-a.base_top3));
    const best=gains[0]||plus[0];
    if(!best)return '';
    const fields={style:'脚質',frame:'枠',side:'内外',jockey:'騎手'};
    const evidence=best.factors.map(f=>fields[f.field]+' '+f.group+'（'+f.placed+'/'+f.starts+'頭）').join('・');
    const pct=n=>(100*n).toFixed(1)+'%';
    const title='当日傾向込み・試験　'+horseName(race,best.number)+' '+pct(best.base_top3)+'→'+pct(best.top3);
    const header=['馬','連対','3着内（通常 → 補正）','補正根拠'];
    const rows=trial.rows.map(h=>[horseName(race,h.number),pct(h.top2),pct(h.base_top3)+' → '+pct(h.top3),
      h.factors.map(f=>fields[f.field]+' '+f.group).join('・')||'—']);
    return '<details class="trend-trial"'+(wasOpen?' open':'')+'><summary>'+esc(title)+'</summary>'+
      '<p class="live-small">'+esc(evidence)+' ／ 単勝確認 '+esc(time(trial.odds_at))+
      '。同場・同じ芝／ダートの先行レースから算出。割合は未校正のモデル内値。</p>'+table(header,rows)+'</details>';
  }
  function renderRevision(race,body,feed){
    const target=body.querySelector('.live-revision');
    if(!target)return;
    renderInlineSimulation(race,body,feed);
    const existingFeed=feed?.market?.[String(race.race)];
    const final=existingFeed?.final;
    const latest=existingFeed?.snapshots?.at(-1);
    const afterStart=Date.parse(race.start_at)<=Date.now();
    const awaitingFinal=!final&&!afterStart&&Date.now()>=deadlineFor(race);
    const phase=final?'予想確定':afterStart?'発走前保存':awaitingFinal?'確定データ取得待ち':'予想更新中';
    const schedule=final?'確定 '+time(final.fixed_at)+(final.late?'（記録遅延）':'')+' / 入力 '+time(final.revision.calculated_at):
      afterStart?'発走済み':awaitingFinal?'締切前の確定情報を確認中。購入保留。':'確定予定 '+deadlineText(race)+'まで（即PAT基準）';
    target.classList.toggle('live-final',Boolean(final));
    const revision=revisionFor(race,feed);
    const odds=oddsSnapshot(race,feed);
    const rankSelect=body.querySelector('.horse-sort');
    for(const horse of body.querySelectorAll('.horse'))renderHorseOdds(horse,race,odds);
    if(!revision){
      if(rankSelect?.value.startsWith('sim'))rankSelect.dispatchEvent(new Event('change'));
      body.querySelectorAll('.horse-trend-badges').forEach(el=>el.remove());
      target.hidden=false;
      target.innerHTML='<div class="live-revision-title"><b>'+phase+'</b><small>朝版</small></div><p class="live-small">'+esc(schedule)+'</p>';
      if(awaitingFinal){
        const card=body.closest('.race');
        card.dataset.bets='false';
        const badge=card.querySelector('.decision-badge');
        if(badge){badge.textContent='確定待ち・見送り';badge.classList.remove('buy');badge.classList.add('skip');}
      }
      return;
    }
    const ordered=revision.order;
    const changed=revision.changes||[];
    const withdrawn=new Set(revision.withdrawn||[]);
    const isMarket=revision.mode==='市場参考';
    const stale=!afterStart&&(!latest?.checked_at||Date.now()-Date.parse(latest.checked_at)>12*60000);
    const errored=Boolean(existingFeed?.error);
    const hold=stale||errored||awaitingFinal||Boolean(final?.late);
    const main=revision.main_review;
    const label=phase+(isMarket?' · 市場参考':revision.mode==='比較保留'?' · 障害参考':'');
    const marked=ordered.filter(n=>revision.marks[String(n)]!=='無印');
    const leaders=(marked.length?marked:ordered.slice(0,4)).map(n=>revision.marks[String(n)]!=='無印'?revision.marks[String(n)]+' '+horseName(race,n):horseName(race,n));
    const orderText=leaders.map(esc).join('　');
    const changeText=changed.length?changed.map(c=>c.number+'番 '+c.from_rank+'→'+c.to_rank+'位').join('・'):'朝から順位変更なし';
    const frozenTickets=main.tickets||[];
    const tickets=final?finalPrices(frozenTickets,latest):frozenTickets;
    const retired=new Set((latest?.runners||[]).filter(h=>h.status!=='出走').map(h=>h.number));
    const afterLockWithdrawals=final?ordered.filter(n=>retired.has(n)):[];
    const priceOK=Boolean(tickets.length&&tickets.every(t=>t.lower!==null&&t.lower>=t.minimum&&!t.numbers.some(n=>retired.has(n))));
    const ready=!hold&&main.decision==='条件達成'&&priceOK;
    const mainText=afterStart?'発走前に保存した判断':hold?'更新未確認・見送り':ready?'表示価格条件達成':'見送り';
    const card=body.closest('.race');
    if(!afterStart){
      card.dataset.bets=String(ready);
      const badge=card.querySelector('.decision-badge');
      if(badge){badge.textContent=(final?'確定':'直前')+(ready?'・価格達成':'・見送り');badge.classList.toggle('buy',ready);badge.classList.toggle('skip',!ready);}
    }
    const ticketText=tickets.length?'<p><b>'+esc(kinds[main.kind]||main.kind)+' '+tickets.map(t=>esc(t.numbers.join('−')+' '+(t.lower===null?'価格未取得':t.lower+(t.upper!==t.lower?'〜'+t.upper:'')+'倍')+'（下限'+t.minimum+'）')).join(' / ')+'</b></p><p class="live-small">'+tickets.length+'点・'+tickets.reduce((n,t)=>n+(t.example_stake_yen||0),0).toLocaleString()+'円例</p>':'';
    const copyText=ready&&!afterStart
      ? config.date+' '+race.venue+race.race+'R '+(kinds[main.kind]||main.kind)+' '+tickets.map(t=>
          t.numbers.join('–')+' '+t.example_stake_yen+'円例（下限'+t.minimum+'倍）'
        ).join(' ／ ')
      : '';
    const copyButton=copyText?'<button type="button" class="copy-live-plan" data-copy-text="'+esc(copyText)+'">この買い目をコピー</button><span class="live-copy-status" role="status"></span>':'';
    const rows=changed.map(c=>[horseName(race,c.number),c.from_rank+'→'+c.to_rank,revisionReason(revision.horse_evidence.find(e=>e.number===c.number))]);
    const reasonDetails=rows.length?'<details><summary>変更理由 '+rows.length+'頭</summary>'+table(['馬','順位','根拠'],rows)+'</details>':'';
    const audit=revision.axis_review;
    const axisCheck=audit?.review?'<p class="live-small">◎の再確認候補 '+esc(horseName(race,audit.challenger.number))+
      '（モデル内3着内 '+(100*audit.challenger.top3).toFixed(1)+'% ／ 現在の軸 '+(100*audit.axis.top3).toFixed(1)+
      '%、未校正） · 単勝確認 '+esc(time(audit.odds_at))+'</p>':'';
    const preservedOpen=target.querySelector('details:not(.trend-trial)')?.open;
    const trendTrial=trendTrialHTML(race,audit?.trend_trial,target.querySelector('.trend-trial')?.open);
    target.hidden=false;
    target.innerHTML='<div class="live-revision-title"><b>'+label+'</b><small>'+time(revision.calculated_at)+'</small></div><p class="live-small">'+esc(schedule)+'</p>'+
      '<h4>'+(final?'確定買い目':'直前の買い目判定')+'　'+esc(mainText)+'</h4>'+ticketText+copyButton+
      '<p class="live-current-order">'+orderText+'</p><p>'+esc(changeText+(withdrawn.size?'／取消・除外 '+[...withdrawn].join('・')+'番':''))+'</p>'+(afterLockWithdrawals.length?'<p><b>確定後の取消・除外：'+esc(afterLockWithdrawals.join('・'))+'番</b></p>':'')+reasonDetails+axisCheck+trendTrial+
      '<p class="live-small">同馬場の確定 '+revision.same_surface_results.length+'R。'+(revision.trend_used?'人気帯と照合した脚質・枠・騎手の傾向も比較。':'材料不足のため馬場傾向の補正は保留。')+' <span style="color:#24744f">+ 補正</span> / <span style="color:#688b75">· 参考</span></p>'+
      '<p class="live-small">'+esc(main.reason)+(final?' 確定後は印と組合せを固定。価格未達・取消は見送り。':' 予想の補正は未校正。')+' 朝の買い目・近走指標は下に保存。</p>';
    if(preservedOpen&&target.querySelector('details:not(.trend-trial)'))target.querySelector('details:not(.trend-trial)').open=true;
    const references=referenceTrends(race,feed,revision);
    for(const horse of body.querySelectorAll('.horse')){
      const n=Number(horse.dataset.number);
      const newRank=ordered.indexOf(n)+1;
      const mark=horse.querySelector('.mark');
      const sub=horse.querySelector('.horse-label small');
      if(!horse.dataset.morningMark)horse.dataset.morningMark=mark.textContent;
      if(sub&&!horse.dataset.morningLabel)horse.dataset.morningLabel=sub.textContent;
      if(newRank>0){
        horse.dataset.rank=String(newRank);horse.dataset.inactive='false';
        mark.textContent=revision.marks[String(n)]||'無印';
        if(sub)sub.textContent=(final?'確定 ':isMarket?'最新市場 ':'最新 ')+newRank+'番手 · 朝'+(race.horses.find(h=>h.number===n)?.rank??'—')+'番手'+(race.horses.find(h=>h.number===n)?.style?' · '+race.horses.find(h=>h.number===n).style:'');
      } else if(withdrawn.has(n)){
        horse.dataset.rank='';horse.dataset.inactive='true';mark.textContent='取消等';
        if(sub)sub.textContent='直前情報で取消・除外';
      }
      horse.classList.toggle('live-rank-changed',changed.some(c=>c.number===n));
      renderHorseTrends(horse,newRank>0?revision.horse_evidence?.find(e=>e.number===n):null,revision,race,newRank>0?references(race.horses.find(h=>h.number===n)):[]);
      const chip=horse.querySelector('.ticket-horse');
      if(chip&&!chip.textContent.startsWith('朝'))chip.textContent='朝 '+chip.textContent;
    }
    if(rankSelect){
      rankSelect.querySelector('option[value=rank]').textContent=final?(isMarket?'確定市場参考順':'確定予想印順'):isMarket?'最新の市場参考順':'最新の予想印順';
      rankSelect.dispatchEvent(new Event('change'));
    }
    for(const section of body.querySelectorAll('.order-panel,.main-plan,.buy-guide')){
      if(!section.dataset.morningPlan){
        const badge=document.createElement('small');
        badge.className='live-morning-label';badge.textContent='朝版';
        section.prepend(badge);section.dataset.morningPlan='true';
      }
    }
    // The current order and decision are shown above; frozen plan controls remain archival.
    body.closest('.race').querySelectorAll('.copy-plan').forEach(btn=>{btn.disabled=true;btn.title='朝版の保存買い目です。直前判定を確認してください。';});
  }
  let activeRace=null,view='prediction',surface='turf';
  function current(){
    return config.races.find(r=>'#'+r.race_uid===location.hash)||config.races.find(r=>!document.getElementById(r.race_uid).hidden);
  }
  let trendMetric='adjusted',distanceMode='near';
  function distanceWeight(target,source,mode){
    if(mode==='all')return 1;
    if(!Number.isFinite(target)||!Number.isFinite(source))return 0;
    return mode==='exact'?Number(target===source):Math.max(0,1-Math.abs(target-source)/1000);
  }
  function trendStats(label,rows) {
    const exposure=rows.reduce((sum,h)=>sum+h.weight,0);
    const counts=[1,2,3].map(k=>{
      const hits=rows.filter(h=>Number.isInteger(h.finish)&&h.finish>=1&&h.finish<=k).reduce((sum,h)=>sum+h.weight,0);
      const expected=rows.reduce((sum,h)=>sum+h.expected[k-1]*h.weight,0);
      const ratio=expected>0?(hits+3)/(expected+3):null;
      return {hits,expected,ratio,rate:exposure?hits/exposure:null};
    });
    return [label,rows.length,...counts.map(c=>trendMetric==='rate'
      ? c.rate===null?'—':(100*c.rate).toFixed(0)+'%'
      : c.ratio===null?'—':c.ratio.toFixed(2)+'× ('+c.hits.toFixed(1)+'/'+c.expected.toFixed(1)+')')];
  }
  function trend(race,feed){
    const liveNar=nar&&config.narLive;
    const latest=feed?.market?.[String(race.race)]?.snapshots?.at(-1);
    const cutoff=Math.min(Date.now(),liveNar?Math.min(Date.parse(race.start_at),Date.parse(latest?.official_start_at||race.start_at)):deadlineFor(race));
    const historical=nar?config.narTrendContext:null;
    const going=liveNar?(latest?.going||race.going):race.going;
    const selected=nar?(liveNar?feed?.trend_races||[]:historical?.venues?.[race.venue_key]||[]).filter(rr=>rr.status==='confirmed'&&rr.race<race.race&&rr.surface===surface&&rr.going===going
      &&(!liveNar||Date.parse(rr.source?.retrieved_at)<=cutoff)):
      (feed?.races||[]).filter(rr=>rr.status==='confirmed'&&(rr.race??rr.race_no)<race.race
      &&Date.parse(rr.source?.retrieved_at||rr.source_checked_at)<=cutoff
      &&config.races.some(r=>r.venue_key===race.venue_key&&r.race===(rr.race??rr.race_no)&&r.surface===surface));
    const rows=[], used=[];
    for(const rr of selected){
      const original=nar?rr:config.races.find(r=>r.venue_key===race.venue_key&&r.race===(rr.race??rr.race_no));
      const weight=distanceWeight(Number(race.distance),Number(original.distance),distanceMode);
      if(weight<=0)continue;
      const started=rr.rows.filter(h=>!['withdrawn','excluded'].includes(h.runner_status)&&!['取消','除外'].includes(h.finish));
      if(!started.length)continue;
      used.push({no:rr.race??rr.race_no,distance:original.distance,weight});
      const expected=[1,2,3].map(k=>started.filter(h=>Number.isInteger(h.finish)&&h.finish>=1&&h.finish<=k).length/started.length);
      for(const row of started){
        const horse=original.horses?.find(h=>h.number===row.number);
        const first=row.corners?.[0];
        const position=Number.isInteger(first)&&first>=1&&first<=started.length?(first-1)/Math.max(1,started.length-1):null;
        const style=position===null?4:first===1?0:position<=.38?1:position<=.7?2:3;
        rows.push({...row,frame:row.frame??horse?.frame,style,pop:Number(row.final_popularity)||null,jockey:(row.jockey||'').replace(/\s/g,''),expected,weight});
      }
    }
    const buttons='<div class="live-surface">'+Object.entries(labels).filter(([k])=>nar?k===race.surface:k!=='hurdle'||race.surface==='hurdle').map(([k,v])=>'<button type="button" data-live-surface="'+k+'" aria-pressed="'+(surface===k)+'">'+v+'</button>').join('')+'</div>';
    const metrics='<div class="live-surface"><button type="button" data-trend-metric="adjusted" aria-pressed="'+(trendMetric==='adjusted')+'">頭数調整</button><button type="button" data-trend-metric="rate" aria-pressed="'+(trendMetric==='rate')+'">実績率</button></div>';
    const modes='<div class="live-surface">'+[['near','今回距離の推定'],['exact','同距離'],['all','全距離']].map(([k,v])=>'<button type="button" data-trend-distance="'+k+'" aria-pressed="'+(distanceMode===k)+'">'+v+'</button>').join('')+'</div>';
    const reference=nar&&used.length?'<p class="live-small">'+(liveNar?'発走時刻より前に取得した公式確定結果。':'予想固定後に追加した参考集計。')+' 出典 '+selected.filter(r=>used.some(u=>u.no===r.race)).map(r=>'<a href="'+esc(r.source.url)+'">'+r.race+'R</a>').join('・')+'</p>':'';
    const note='<p class="live-small">'+esc(race.venue)+' '+labels[surface]+' '+(nar?esc(going)+' ':'')+esc(race.distance)+'m　使用 '+used.length+'R・延べ'+rows.length+'頭 / 確認 '+time(nar&&!liveNar?historical?.checked_at:feed?.updated_at)+'</p><p class="live-small">'+used.map(r=>r.no+'R '+r.distance+'m ×'+r.weight.toFixed(2)).join(' ／ ')+'</p>'+reference;
    if(!used.length)return buttons+modes+metrics+note+'<p>この距離・馬場条件で利用できる確定結果はありません。</p>';
    const head=trendMetric==='rate'?['区分','出走','1着率','2着内率','3着内率']:['区分','出走','1着期待比','2着内期待比','3着内期待比'];
    const trendTable=(data)=>table(head,data);
    const frames=Array.from({length:8},(_,i)=>trendStats((i+1)+'枠',rows.filter(h=>h.frame===i+1)));
    const frameMissing=rows.filter(h=>!h.frame);
    if(frameMissing.length)frames.push(trendStats('枠不明',frameMissing));
    const jockeyKey=name=>nar?(name||'').replace(/[（(].*$/,'').replace(/^[☆▲△◇★△]/,'').replace(/\s/g,''):(name||'').replace(/\s/g,'');
    const jockeys=[...new Set(race.horses.filter(h=>!['withdrawn','excluded'].includes(h.status_at_snapshot)).map(h=>jockeyKey(h.jockey)).filter(Boolean))].map(name=>trendStats(name,rows.filter(h=>jockeyKey(h.jockey)===name))).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ja'));
    return buttons+modes+metrics+note+'<p class="live-small">1.00×＝頭数から期待される水準。括弧内は実績頭数／期待頭数。小標本は (実績＋3)/(期待＋3) で1に寄せる。人気・級・コース形状は未調整。距離推定は仮の重み（距離差200mごとに0.2減、1000m以上は除外）。括弧内も距離加重。'+(used.length<3?' 使用3R未満のため参考。':'')+'</p><h3>脚質別</h3>'+trendTable(styleLabels.map((label,i)=>trendStats(label,rows.filter(h=>h.style===i))))+
      '<details><summary>脚質の分類</summary><p>実際の初回通過順位による分類。発走前に想定する脚質とは異なる場合があります。通過順のない馬は未判定。</p></details>'+
      '<h3>枠の傾向</h3>'+trendTable([trendStats('内 1〜4',rows.filter(h=>h.frame>=1&&h.frame<=4)),trendStats('外 5〜8',rows.filter(h=>h.frame>=5&&h.frame<=8))])+
      '<h3>1〜8枠</h3>'+trendTable(frames)+'<h3>出走騎手別（'+labels[surface]+'）</h3>'+trendTable(jockeys);
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-trend-metric],[data-trend-distance]');
    if(!button)return;
    if(button.dataset.trendMetric)trendMetric=button.dataset.trendMetric;
    if(button.dataset.trendDistance)distanceMode=button.dataset.trendDistance;
    const race=current();
    if(race)button.closest('.live-panel').innerHTML=trend(race,feeds[race.venue_key]);
  });
  function market(race,feed,history=false){
    if(nar&&config.narLive)return narMarket(race,feed,history);
    if(nar){
      const plan=race.bet_plans.find(p=>p.selected_for_example);
      const tickets=(plan?.tickets||[]).map(t=>[t.numbers.join('−'),t.price.raw,t.minimum_odds,t.snapshot_label]);
      const summary='<p class="live-small">予想固定 '+time(config.fixedAt)+' / 発走前に保存した情報</p>';
      if(history){
        const changes=race.horses.filter(h=>['withdrawn','excluded'].includes(h.status_at_snapshot));
        return summary+'<h3>予想と出走変更の記録</h3><p>発走前固定版 v'+esc(String(config.version).replace(/^v/,''))+'。当日の変更履歴は固定時点の記録です。</p>'+
          (changes.length?table(['馬番・馬名','変更'],changes.map(h=>[horseName(race,h.number),h.status_at_snapshot==='withdrawn'?'取消':'除外'])):'<p>固定時点の取消・除外はありません。</p>');
      }
      const rows=race.horses.map(h=>[horseName(race,h.number),h.jockey,h.status_at_snapshot==='withdrawn'?'取消':h.status_at_snapshot==='excluded'?'除外':h.win,h.body]);
      return summary+'<h3>本線の保存オッズ</h3>'+table(['組合せ','保存オッズ','下限','公式表示時刻'],tickets)+
        '<h3>全頭の保存単勝と馬体重</h3>'+table(['馬番・馬名','騎手','単勝','馬体重'],rows);
    }
    const record=feed?.market?.[String(race.race)];
    const final=record?.final;
    const snaps=record?.snapshots||[];
    const latest=snaps.at(-1);
    const closed=Date.parse(race.start_at)<=Date.now();
    const status=latest?(closed?'発走前の保存価格':Date.now()-Date.parse(latest.checked_at)>12*60000?'更新間隔超過・要確認':'最新取得'):'朝版のみ（発走90分前から取得予定）';
    const summary='<p class="live-small">'+esc(status)+' / '+time(latest?.checked_at||config.fixedAt)+(record?.error?' / 取得失敗・前回を保持':'')+'</p>';
    if(history){
      const rows=snaps.map(s=>[time(s.revision?.calculated_at||s.checked_at),s.revision?s.revision.order.slice(0,7).map(n=>(s.revision.marks[String(n)]||'')+n).join(' '):final&&Date.parse(s.checked_at)>=Date.parse(final.fixed_at)?'印確定済み':'再評価前',s.revision?.changes?.length?s.revision.changes.map(c=>c.number+':'+c.from_rank+'→'+c.to_rank).join(' '):'—',s.tickets.map(t=>t.numbers.join('-')+' '+(t.lower??'未取得')).join(' / ')]).reverse();
      return summary+'<h3>朝版と直前予想の履歴</h3><p>朝固定 '+time(config.fixedAt)+'。'+(final?'予想確定 '+time(final.fixed_at)+'。以降は印・構成固定。':'確定予定 '+deadlineText(race)+'まで。')+'</p>'+table(['取得','上位印','順位変化','本線価格'],rows);
    }
    const rows=[...race.horses].sort((a,b)=>(a.rank??999)-(b.rank??999)).map(h=>{
      const fresh=latest?.runners.find(x=>x.number===h.number);
      return [h.number+' '+h.name,h.win,fresh?(fresh.status==='出走'?fresh.win:fresh.status):'—',fresh?.body||'—'];
    });
    const tickets=final?finalPrices(final.revision.main_review.tickets||[],latest):latest?.tickets||[];
    const retired=new Set((latest?.runners||[]).filter(h=>h.status!=='出走').map(h=>h.number));
    const eligible=tickets.length&&tickets.every(t=>t.lower!==null&&t.lower>=t.minimum&&!t.numbers.some(n=>retired.has(n)));
    const ready=eligible&&!record?.error&&latest?.checked_at&&Date.now()-Date.parse(latest.checked_at)<=12*60000&&!final?.late;
    const main='<h3>'+(final?'確定買い目の価格条件':'本線の価格条件')+'</h3>'+(!tickets.length?'<p>最新の組合せ価格は未取得、または本線なし。</p>':table(['組合せ','最新価格','必要下限'],tickets.map(t=>[(kinds[t.kind]||t.kind)+' '+t.numbers.join('-'),t.lower===null?'未取得':t.lower===t.upper?t.lower:t.lower+'〜'+t.upper,t.minimum]))+'<p>'+esc(closed?'発走済み':ready?'全点の表示価格条件を達成（直前確認が必要）':'価格未達・欠損・取消等により見送り')+'</p>');
    const cautions=(latest?.runners||[]).filter(h=>h.status!=='出走'||h.jockey&&race.horses.find(x=>x.number===h.number)?.jockey?.replace(/\s/g,'')!==h.jockey.replace(/\s/g,'')).map(h=>h.number+'番 '+h.status+'・'+h.jockey);
    return summary+main+(cautions.length?'<p>変更確認：'+esc(cautions.join(' / '))+(final?'。印・組合せは確定済み。取消対象は見送り。':'。印・買い目の再評価が必要です。')+'</p>':'')+
      '<h3>全頭の単勝推移</h3>'+table(['馬番・馬名','朝','最新','馬体重'],rows);
  }
  function narCheck(race,feed){
    const record=feed?.market?.[String(race.race)];
    const snaps=record?.snapshots||[];
    const latest=snaps.at(-1);
    const now=Date.now();
    const start=Math.min(Date.parse(race.start_at),Date.parse(latest?.official_start_at||race.start_at));
    const plans=race.bet_plans.filter(p=>p.selected_for_example);
    const tickets=latest?.tickets||[];
    const retired=new Set((latest?.runners||[]).filter(h=>h.status!=='出走').map(h=>h.number));
    const recent=stamp=>Boolean(stamp&&now-Date.parse(stamp)>=0&&now-Date.parse(stamp)<=12*60000);
    const fresh=Boolean(latest&&!record.error&&recent(latest.checked_at)&&recent(latest.official_price_at));
    const changes=(latest?.runners||[]).filter(h=>h.change||h.status!=='出走');
    const conditionChanged=Boolean(latest?.going&&race.going&&latest.going!==race.going);
    const changed=new Set(changes.map(h=>h.number));
    const passing=t=>recent(t.official_price_at)&&t.lower!==null&&t.lower>=t.minimum&&!t.numbers.some(n=>retired.has(n)||changed.has(n));
    const checked=plans.map(p=>{
      const own=tickets.filter(t=>t.plan_id===p.plan_id);
      const count=own.filter(passing).length;
      return {plan:p, count, eligible:p.price_rule==='individual'?count>0:count===p.tickets.length&&count>0};
    });
    const eligible=fresh&&!conditionChanged?checked.find(p=>p.eligible):null;
    const status=now>=start?'発走済み':!plans.length?'本線なし':!fresh?'直前価格の取得待ち・要確認':conditionChanged?'馬場状態変更・要再確認':eligible?eligible.count+'/'+eligible.plan.tickets.length+'点の価格条件を達成':'価格未達・未取得・出走変更を確認';
    return {record,snaps,latest,tickets,changes,ready:Boolean(eligible&&now<start),status};
  }
  function narMarket(race,feed,history){
    const {record,snaps,latest,tickets,changes,status}=narCheck(race,feed);
    const summary='<p class="live-small">取得 '+time(latest?.checked_at)+' / '+esc(latest?.page_time||'公式価格未取得')+(record?.error?' / 一部の取得に失敗':'')+'</p>';
    if(history)return summary+'<h3>発走前の取得履歴</h3>'+table(['取得','出走変更','本線価格'],[...snaps].reverse().map(s=>[time(s.checked_at),s.runners.filter(h=>h.change||h.status!=='出走').map(h=>h.number+' '+(h.change||h.status)).join(' / '),s.tickets.map(t=>t.numbers.join('-')+' '+(t.lower??'未取得')).join(' / ')]));
    const rows=race.horses.map(h=>{
      const fresh=latest?.runners.find(x=>x.number===h.number);
      return [horseName(race,h.number),h.win,fresh?.status==='出走'?fresh.win:fresh?.status,fresh?.jockey||h.jockey,fresh?.body||h.body];
    });
    return summary+'<h3>本線の価格条件</h3><p>'+esc(status)+'</p>'+(tickets.length?table(['組合せ','最新価格','必要下限'],tickets.map(t=>[(kinds[t.kind]||t.kind)+' '+t.numbers.join(t.kind==='exacta'||t.kind==='trifecta'?'→':'−'),t.lower===null?'未取得':t.lower===t.upper?t.lower:t.lower+'〜'+t.upper,t.minimum])):'')+
      (changes.length?'<p>出走変更 '+esc(changes.map(h=>h.number+'番 '+(h.change||h.status)).join(' ／ '))+'</p>':'')+'<h3>全頭の単勝・騎手・馬体重</h3>'+table(['馬番・馬名','固定','最新','騎手','馬体重'],rows);
  }
  function renderNarCheck(race,body,feed){
    const {latest,ready,status}=narCheck(race,feed);
    const target=body.querySelector('.live-revision');
    const card=body.closest('.race');
    const badge=card.querySelector('.decision-badge');
    card.dataset.bets=String(ready);
    if(badge){badge.textContent=status;badge.classList.toggle('buy',ready);badge.classList.toggle('skip',!ready);}
    const compared=(latest?.runners||[]).filter(h=>h.status==='出走'&&h.win>0).map(h=>[h,race.horses.find(r=>r.number===h.number)]).filter(([,r])=>r?.win>0);
    const before=compared.reduce((sum,[,r])=>sum+1/r.win,0);
    const after=compared.reduce((sum,[h])=>sum+1/h.win,0);
    const movers=compared.length>=4?compared.map(([h,r])=>[r,r.win/h.win*before/after-1]).filter(([,diff])=>Math.abs(diff)>=.25).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,3):[];
    const sample=(feed?.trend_races||[]).filter(r=>r.race<race.race&&r.surface===race.surface&&r.going===(latest?.going||race.going)&&r.distance===race.distance&&Date.parse(r.source?.retrieved_at)<=Math.min(Date.now(),Date.parse(race.start_at),Date.parse(latest?.official_start_at||race.start_at)));
    const moves=movers.length?'<p>保存時から相対的な支持が動いた馬 '+esc(movers.map(([h,d])=>h.number+'番 '+(d>0?'+':'')+Math.round(d*100)+'%').join(' ／ '))+'</p>':'';
    target.hidden=false;
    target.innerHTML='<div class="live-revision-title"><b>当日の価格・出走確認</b><small>'+time(latest?.checked_at)+'</small></div><p>'+esc(status)+'</p>'+moves+'<p class="live-small">同じ距離・馬場状態の確定 '+sample.length+'R。枠・脚質の内訳は「馬場・騎手」で確認できます。印・買い目は発走前に保存した版です。</p>';
  }
  function render(){
    const race=current();
    if(!race)return;
    const changed=activeRace!==race.race_uid;
    if(changed){activeRace=race.race_uid;surface=race.surface||'turf';}
    for(const r of config.races){
      const body=document.getElementById(r.race_uid)?.querySelector('.race-body');
      if(!body?.querySelector('.live-nav'))continue;
      const panel=body.querySelector('.live-panel');
      if(!nar)renderRevision(r,body,feeds[r.venue_key]);
      else if(config.narLive)renderNarCheck(r,body,feeds[r.venue_key]);
      const visible=r.race_uid===activeRace&&view!=='prediction';
      body.classList.toggle('live-mode',visible);
      panel.hidden=!visible;
      for(const button of body.querySelectorAll('[data-live-view]'))button.setAttribute('aria-pressed',String(button.dataset.liveView===(r.race_uid===activeRace?view:'prediction')));
      if(visible)panel.innerHTML=view==='simulation'?globalThis.KbaRaceSimulation.render(r,feeds[r.venue_key],config.fixedAt,config.simulationModel):view==='trends'?trend(r,feeds[r.venue_key]):market(r,feeds[r.venue_key],view==='history');
    }
  }
  document.addEventListener('click',async e=>{
    const copy=e.target.closest('.copy-live-plan');
    if(copy){
      const status=copy.nextElementSibling;
      if(Date.parse(copy.closest('.race').dataset.start)<=Date.now()){
        status.textContent=' 発走時刻を経過しました。';return;
      }
      try{await navigator.clipboard.writeText(copy.dataset.copyText);status.textContent=' コピーしました。';}
      catch(_){status.textContent=' コピーできませんでした。表示された買い目をご確認ください。';}
      return;
    }
    const sim=e.target.closest('[data-sim-trials],[data-sim-sort],[data-sim-mode],[data-sim-source],[data-sim-run]');
    if(sim){const r=current();if(globalThis.KbaRaceSimulation?.control(sim,r,r&&feeds[r.venue_key],config.fixedAt,config.simulationModel)){render();return;}}
    const button=e.target.closest('[data-live-view],[data-live-surface]');
    if(button){
      if(button.dataset.liveView)view=button.dataset.liveView;
      if(button.dataset.liveSurface)surface=button.dataset.liveSurface;
      render();
    } else if(e.target.closest('#venue-tabs,.race-jumps,.featured-picks,.quick-picks'))setTimeout(render,0);
  });
  document.getElementById('horse-search').addEventListener('input',render);
  document.getElementById('race-filter').addEventListener('change',render);
  window.addEventListener('hashchange',render);
  window.addEventListener('kba:results',e=>{feeds[e.detail.key]=e.detail.data;render();});
  setInterval(render,30000);
  render();
})();

