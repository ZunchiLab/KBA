/* Experimental, reproducible race simulation. Fitted model; probabilities not calibrated. */
(() => {
  const runs = new Map();
  const value = (h, key) => Number.isFinite(h.simulation?.[key]) ? h.simulation[key] : 50;
  const ratings = h => [
    .7*value(h,'first')+.3*value(h,'top2'),
    .6*value(h,'second')+.4*value(h,'top2'),
    value(h,'top3')
  ];
  function seedFor(text) {
    let hash=2166136261;
    for(const char of text)hash=Math.imul(hash^char.charCodeAt(0),16777619);
    return hash>>>0;
  }
  function random(seed) {
    return () => {
      seed=(seed+0x6D2B79F5)>>>0;
      let t=seed;
      t=Math.imul(t^(t>>>15),t|1);
      t^=t+Math.imul(t^(t>>>7),t|61);
      return ((t^(t>>>14))>>>0)/4294967296;
    };
  }
  function validModel(horses,model){
    return !!model&&Array.isArray(model.simple_coefficients)&&model.simple_coefficients.length===8
      &&Array.isArray(model.coefficients)&&model.coefficients.length===14
      &&[...model.simple_coefficients,...model.coefficients,model.scenario_sd].every(Number.isFinite)
      &&horses.every(h=>Array.isArray(h.simulation?.features)&&h.simulation.features.length===14&&h.simulation.features.every(Number.isFinite));
  }
  const hasMarket=horses=>horses.every(h=>Number.isFinite(h.win)&&h.win>0);
  const usesPrice=mode=>mode==='hybrid'||mode==='market-heavy';
  const heavyEligible=race=>race.start_at.slice(0,10)>='2026-12-06'&&
    ['turf','dirt'].includes(race.surface)&&Boolean(race.classText)&&race.classText!=='新馬';
  function simulate(horses,trials,seed,model=null,mode='legacy') {
    if(![1000,10000].includes(trials))throw Error('Unsupported trial count');
    const rng=random(seed);
    const weights=horses.map(h=>ratings(h).map(v=>Math.exp((v-50)/10)));
    const counts=horses.map(()=>[0,0,0]);
    if(mode!=='legacy'&&validModel(horses,model)){
      const coef=mode==='pace'?model.coefficients:model.simple_coefficients;
      const marketWeight=mode==='market-heavy'?.9:model.hybrid_market_weight;
      const useMarket=usesPrice(mode)&&hasMarket(horses)&&model.hybrid_market_weight===.5;
      const utilities=horses.map(h=>{const u=coef.reduce((sum,b,i)=>sum+b*h.simulation.features[i],0);return useMarket?(1-marketWeight)*u-marketWeight*Math.log(h.win):u;});
      const uniform=()=>Math.max(Number.EPSILON,rng());
      for(let run=0;run<trials;run++){
        const scenario=mode==='pace'?model.scenario_sd*Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*rng()):0;
        const ranked=horses.map((h,i)=>({i,u:utilities[i]+scenario*(h.simulation.features[9]-h.simulation.features[8])-Math.log(-Math.log(uniform()))})).sort((a,b)=>b.u-a.u);
        for(let place=0;place<Math.min(3,ranked.length);place++)counts[ranked[place].i][place]++;
      }
      return counts;
    }
    for(let run=0;run<trials;run++){
      const available=horses.map((_,i)=>i);
      for(let place=0;place<Math.min(3,horses.length);place++){
        let draw=rng()*available.reduce((sum,i)=>sum+weights[i][place],0);
        let selected=available.length-1;
        for(let j=0;j<available.length;j++){
          draw-=weights[available[j]][place];
          if(draw<0){selected=j;break;}
        }
        const [i]=available.splice(selected,1);
        counts[i][place]++;
      }
    }
    return counts;
  }
  const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let trials=10000,sort='top3',ascending=false,mode='hybrid',source='live';
  function inputs(race,feed,fixedAt,model,sourceMode,requestedMode,now=Date.now()){
    const cutoff=Math.min(now,Date.parse(race.start_at)-6*60000);
    const snapshots=(feed?.market?.[String(race.race)]?.snapshots||[])
      .filter(s=>Number.isFinite(Date.parse(s.checked_at))&&Date.parse(s.checked_at)<=cutoff)
      .slice().sort((a,b)=>Date.parse(b.checked_at)-Date.parse(a.checked_at));
    const valid=s=>{
      const rows=Array.isArray(s.runners)?s.runners:[], byNumber=new Map(rows.map(h=>[h.number,h]));
      return rows.length===race.horses.length&&byNumber.size===race.horses.length&&race.horses.every(h=>['出走','取消','除外'].includes(byNumber.get(h.number)?.status));
    };
    const snapshot=snapshots.find(valid);
    const liveByNumber=new Map((snapshot?.runners||[]).map(h=>[h.number,h]));
    const morningPriceAt=race.horses.map(h=>h.market_at).filter(Boolean).sort().at(-1)||fixedAt;
    const useLive=sourceMode==='live'&&!!snapshot;
    const withdrawn=new Set(useLive?[...liveByNumber.values()].filter(h=>h.status==='取消'||h.status==='除外').map(h=>h.number):[]);
    let horses=race.horses.filter(h=>!['withdrawn','excluded'].includes(h.status_at_snapshot)&&!withdrawn.has(h.number));
    // Do not reuse prices from a different active field; an earlier complete quote must match the latest verified statuses.
    const priceSnapshot=useLive&&snapshots.find(s=>{
      if(!valid(s))return false;
      const byNumber=new Map(s.runners.map(h=>[h.number,h]));
      return race.horses.every(h=>byNumber.get(h.number).status===liveByNumber.get(h.number).status)&&horses.every(h=>Number.isFinite(byNumber.get(h.number)?.win)&&byNumber.get(h.number).win>0);
    });
    const liveMarket=!!priceSnapshot;
    if(liveMarket){const byNumber=new Map(priceSnapshot.runners.map(h=>[h.number,h]));horses=horses.map(h=>({...h,win:byNumber.get(h.number).win}));}
    const modelAvailable=validModel(horses,model);
    const marketAvailable=modelAvailable&&model.hybrid_market_weight===0.5&&hasMarket(horses);
    const marketHeavyAvailable=marketAvailable&&heavyEligible(race);
    const selectedMode=requestedMode==='market-heavy'&&!marketHeavyAvailable?'hybrid':requestedMode;
    const actualMode=modelAvailable?(usesPrice(selectedMode)&&!marketAvailable?'learned':selectedMode):'legacy';
    const priceNote=liveMarket?(priceSnapshot!==snapshot?'前回確認単勝':'直近単勝'):sourceMode==='live'?'朝単勝へ代用':'朝単勝';
    return {horses,modelAvailable,marketAvailable,marketHeavyAvailable,actualMode,priceNote,
      priceAt:liveMarket?priceSnapshot.checked_at:morningPriceAt,runnerAt:useLive?snapshot.checked_at:fixedAt,
      latestAt:snapshot?.checked_at??null,
      statusNote:sourceMode==='morning'?'朝版登録馬で比較':useLive?(snapshot!==snapshots[0]?'直近データ不完全・前回確認の出走情報':'直近取消・除外反映'):'直近の全頭照合済みデータなし・朝版登録馬',
      latestNote:liveMarket?(priceSnapshot!==snapshot?'前回の全頭照合済み価格':'最新の保存価格'):sourceMode==='live'?'直近の全頭価格が未確認':'朝版'};
  }
  function autoRun(race,feed,fixedAt,model,sourceMode='live',requestedMode='hybrid',count=10000){
    const info=inputs(race,feed,fixedAt,model,sourceMode,requestedMode);
    const key=JSON.stringify([race.race_uid,fixedAt,sourceMode,requestedMode,count,model?.version,info.actualMode,info.priceAt,info.runnerAt,info.statusNote,info.priceNote,info.horses.map(h=>[h.number,h.win])]);
    const slot=JSON.stringify([race.race_uid,sourceMode,requestedMode,count]);
    if(runs.get(slot)?.key===key)return runs.get(slot);
    if(info.horses.length<3||!info.horses.some(h=>['first','second','top2','top3'].some(k=>Number.isFinite(h.simulation?.[k])))){runs.delete(slot);return null;}
    // Share the same random draws so a comparison shows the effect of the input weights.
    const seedMode=info.actualMode==='market-heavy'?'hybrid':info.actualMode;
    const seed=seedFor(JSON.stringify([race.race_uid,fixedAt,seedMode,model?.version,info.horses.map(h=>h.number)]));
    const counts=simulate(info.horses,count,seed,model,info.actualMode);
    const result={...info,key,counts,trials:count,source:sourceMode,requestedMode,ranAt:new Date().toISOString()};
    runs.set(slot,result);
    return result;
  }
  function finishMetrics([first,second,third]){
    return {first,second,third,top2:first+second,top3:first+second+third};
  }
  function render(race,feed,fixedAt,model=null){
    const current=inputs(race,feed,fixedAt,model,source,mode);
    const saved=autoRun(race,feed,fixedAt,model,source,mode,trials);
    const fmt=stamp=>stamp?new Date(stamp).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',hour12:false}):'未取得';
    const modeNames={hybrid:'複合モデル','market-heavy':'オッズ重視・試験',learned:'独自学習',pace:'展開試験',legacy:'旧方式'};
    const controls=(current.modelAvailable?'<div class="sim-controls">'+(current.marketAvailable?[['hybrid','複合モデル']]:[]).concat(current.marketHeavyAvailable?[['market-heavy','オッズ重視・試験']]:[],[['learned','独自学習'],['pace','展開試験'],['legacy','旧方式']]).map(([k,v])=>'<button type="button" data-sim-mode="'+k+'" aria-pressed="'+(current.actualMode===k)+'">'+v+'</button>').join('')+'</div>':'')+
      '<div class="sim-controls">'+[['live','直近データ'],['morning','朝版比較']].map(([k,v])=>'<button type="button" data-sim-source="'+k+'" aria-pressed="'+(source===k)+'">'+v+'</button>').join('')+'</div>'+
      '<div class="sim-controls">'+[1000,10000].map(n=>'<button type="button" data-sim-trials="'+n+'" aria-pressed="'+(trials===n)+'">'+n.toLocaleString('ja-JP')+'回</button>').join('')+'</div>'+
      '<p class="live-small">自動更新入力：'+esc(current.priceNote)+' '+fmt(current.priceAt)+' JST ／ '+esc(current.statusNote)+'。価格は複合・オッズ重視モードで使用。</p>';
    let output='<p>自動計算結果がありません。</p>';
    if(current.horses.length<3||!current.horses.some(h=>['first','second','top2','top3'].some(k=>Number.isFinite(h.simulation?.[k]))))output='<p>有効な出走馬・比較指数が不足しているため試行できません。</p>';
    if(saved){
      const data=saved.horses.map((h,i)=>({...h,...finishMetrics(saved.counts[i])}));
      data.sort((a,b)=>(ascending?1:-1)*(a[sort]-b[sort])||a.number-b.number);
      const cell=n=>'<td><b>'+(100*n/saved.trials).toFixed(1)+'%</b><small>'+n.toLocaleString('ja-JP')+'回</small><div class="sim-track"><i style="width:'+100*n/saved.trials+'%"></i></div></td>';
      const columns=[['first','1着'],['second','2着'],['third','3着'],['top2','連対'],['top3','3着内']];
      const changed=saved.priceAt!==current.priceAt||saved.runnerAt!==current.runnerAt||saved.source!==source||saved.requestedMode!==mode||saved.trials!==trials;
      output='<section class="sim-result"><p><b>実行結果 '+saved.trials.toLocaleString('ja-JP')+'回 · '+esc(modeNames[saved.actualMode])+'</b></p><p class="live-small">実行 '+fmt(saved.ranAt)+' JST ／ '+saved.horses.length+'頭<br>指数固定 '+fmt(fixedAt)+' JST ／ '+esc(saved.priceNote)+' '+fmt(saved.priceAt)+' JST<br>出走情報 '+fmt(saved.runnerAt)+' JST</p>'+(changed?'<p class="sim-stale">新しい入力または設定があります。結果を更新するには再実行してください。</p>':'')+
        '<table><thead><tr><th><button type="button" data-sim-sort="number">馬番・馬名</button></th>'+columns.map(([k,v])=>'<th><button type="button" data-sim-sort="'+k+'">'+v+(sort===k?(ascending?'↑':'↓'):'')+'</button></th>').join('')+'</tr></thead><tbody>'+
        data.map(h=>'<tr><td>'+h.number+' '+esc(h.name)+'<small>'+esc(h.simulation?.method||'資料なし')+(usesPrice(saved.actualMode)?' · 単'+esc(h.win)+'倍':'')+'</small></td>'+columns.map(([k])=>cell(h[k])).join('')+'</tr>').join('')+'</tbody></table></section>';
    }
    return '<section class="simulation-view"><style>.simulation-view table{table-layout:fixed;width:100%;font-size:.72rem}.simulation-view th button{font:inherit;padding:3px;white-space:nowrap}.simulation-view th:first-child{width:28%}.simulation-view td small{display:block;font-size:.65rem;color:#53675c}.simulation-view td b{white-space:nowrap}.sim-track{height:3px;background:#e1eae4}.sim-track i{display:block;height:100%;background:#278469}.simulation-view .sim-controls{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.simulation-view .sim-controls button{flex:1 1 auto;padding:6px}.simulation-view .sim-controls button[aria-pressed=true],.sim-run{background:#17634c;color:white}.sim-run{width:100%;min-height:44px;font-weight:bold;border-radius:8px}.simulation-view td:first-child{overflow-wrap:anywhere}.sim-stale{background:#fff1c6;padding:8px;border-radius:6px}</style>'+
      '<h3>レースシミュレーション</h3><p class="live-small">取得済みの入力で実行。指数・印は朝版固定。直近の馬場・騎手傾向や馬体重を確率へ直接反映する効果は未検証。入力更新時に自動再計算。予想確定期限後の情報は使いません。</p>'+controls+output+
      '<details><summary>試行方法・注意点</summary><p>学習モデルは過去の役割指数、順位、距離・休養・資料量を使用。複合モデルは独自評価と単勝オッズを等重みで合成。オッズ重視・試験は平地既走戦の比較用で、モデル内の単勝オッズの重みを90%に設定。直近データでは未発走時点の価格と取消を使用し、発走6分前より後の取得は使用対象外。最新データが不完全なら前回の全頭照合済み情報を使用。同じ出走状態の全頭価格がなければ朝版価格を代用。試行結果は実際の確率・期待値の校正済み値ではありません。直近オッズへの適用は今後の検証対象です。</p></details></section>';
  }
  function control(target,race,feed,fixedAt,model){
    if(target.dataset.simRun){return true;}
    if(target.dataset.simSource){source=target.dataset.simSource;return true;}
    if(target.dataset.simMode){mode=target.dataset.simMode;return true;}
    if(target.dataset.simTrials){trials=Number(target.dataset.simTrials);return true;}
    if(target.dataset.simSort){const next=target.dataset.simSort;ascending=next===sort?!ascending:next==='number';sort=next;return true;}
    return false;
  }
  globalThis.KbaRaceSimulation={simulate,seedFor,render,control,validModel,inputs,autoRun,finishMetrics};
})();

