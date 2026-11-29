/* Experimental, reproducible race simulation. No fitted probability model. */
(() => {
  const cache = new Map();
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
  function simulate(horses,trials,seed,model=null,mode='legacy') {
    if(![1000,10000].includes(trials))throw Error('Unsupported trial count');
    const rng=random(seed);
    const weights=horses.map(h=>ratings(h).map(v=>Math.exp((v-50)/10)));
    const counts=horses.map(()=>[0,0,0]);
    if(mode!=='legacy'&&validModel(horses,model)){
      const coef=mode==='pace'?model.coefficients:model.simple_coefficients;
      const marketWeight=model.hybrid_market_weight;
      const useMarket=mode==='hybrid'&&hasMarket(horses)&&marketWeight===0.5;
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
  let trials=10000, sort='top3', ascending=false,mode='hybrid';
  function render(race,feed,fixedAt,model=null){
    const cutoff=Math.min(Date.now(),Date.parse(race.start_at)-6*60000);
    const snapshot=(feed?.market?.[String(race.race)]?.snapshots||[]).filter(s=>Date.parse(s.checked_at)<=cutoff).slice().sort((a,b)=>Date.parse(a.checked_at)-Date.parse(b.checked_at)).at(-1);
    const withdrawn=new Set((snapshot?.runners||[]).filter(h=>h.status==='取消'||h.status==='除外').map(h=>h.number));
    const horses=race.horses.filter(h=>!['withdrawn','excluded'].includes(h.status_at_snapshot)&&!withdrawn.has(h.number));
    if(horses.length<3)return '<p>出走予定馬が3頭未満のため試行できません。</p>';
    if(!horses.some(h=>['first','second','top2','top3'].some(k=>Number.isFinite(h.simulation?.[k]))))return '<p>比較指数が未取得のため試行できません。</p>';
    const modelAvailable=validModel(horses,model);
    const marketAvailable=modelAvailable&&model.hybrid_market_weight===0.5&&hasMarket(horses);
    const actualMode=modelAvailable?(mode==='hybrid'&&!marketAvailable?'learned':mode):'legacy';
    const seedInput=JSON.stringify([race.race_uid,fixedAt,actualMode,model?.version,horses.map(h=>[h.number,h.simulation,actualMode==='hybrid'?h.win:null])]);
    const key=seedInput+'|'+trials;
    if(!cache.has(key))cache.set(key,simulate(horses,trials,seedFor(seedInput),model,actualMode));
    const counts=cache.get(key);
    const data=horses.map((h,i)=>{
      const [first,second,third]=counts[i];
      return {...h,first,second,third,top2:first+second,top3:first+second+third};
    });
    data.sort((a,b)=>(ascending?1:-1)*(a[sort]-b[sort])||a.number-b.number);
    const cell=n=>'<td><b>'+(100*n/trials).toFixed(1)+'%</b><small>'+n.toLocaleString('ja-JP')+'回</small><div class="sim-track"><i style="width:'+100*n/trials+'%"></i></div></td>';
    const columns=[['first','1着'],['second','2着'],['third','3着'],['top2','連対'],['top3','3着内']];
    return '<section class="simulation-view"><style>.simulation-view table{table-layout:fixed;width:100%;font-size:.72rem}.simulation-view th button{font:inherit;padding:3px;white-space:nowrap}.simulation-view th:first-child{width:28%}.simulation-view td small{display:block;font-size:.65rem;color:#53675c}.simulation-view td b{white-space:nowrap}.sim-track{height:3px;background:#e1eae4}.sim-track i{display:block;height:100%;background:#278469} .simulation-view .sim-controls{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0} .sim-controls button{flex:1 1 auto;padding:6px;}.sim-controls button[aria-pressed=true]{background:#17634c;color:white}.simulation-view td:first-child{overflow-wrap:anywhere}</style>'+
      '<h3>レースシミュレーション</h3><p class="live-small">'+(actualMode==='legacy'?'保存予想の4役割指数を使う試験モデル。':(actualMode==='hybrid'?'独自学習と保存単勝オッズを等重みで比較する複合参考。':'過去'+model.training_races+'Rの学習モデル。時系列検証'+model.evaluation_race_uids.length+'R。'))+' 発走前の取消を反映。確率の校正・期待値は未検証。</p>'+
      (modelAvailable?'<div class="sim-controls">'+(marketAvailable?[['hybrid','複合モデル']]:[]).concat([['learned','独自学習'],['pace','展開試験'],['legacy','旧方式']]).map(([k,v])=>'<button type="button" data-sim-mode="'+k+'" aria-pressed="'+(actualMode===k)+'">'+v+'</button>').join('')+'</div>':'')+
      '<div class="sim-controls">'+[1000,10000].map(n=>'<button type="button" data-sim-trials="'+n+'" aria-pressed="'+(trials===n)+'">'+n.toLocaleString('ja-JP')+'回</button>').join('')+'</div>'+
      '<p class="live-small">試行 '+trials.toLocaleString('ja-JP')+'回 · '+horses.length+'頭 · 指数固定 '+esc(fixedAt?.slice(11,19))+' JST · 取消確認 '+esc(snapshot?.checked_at?.slice(11,19)||'朝版')+'</p>'+
      '<table><thead><tr><th><button type="button" data-sim-sort="number">馬番・馬名</button></th>'+columns.map(([k,v])=>'<th><button type="button" data-sim-sort="'+k+'">'+v+(sort===k?(ascending?'↑':'↓'):'')+'</button></th>').join('')+'</tr></thead><tbody>'+
      data.map(h=>'<tr><td>'+h.number+' '+esc(h.name)+'<small>'+esc(h.simulation?.method||'資料なし')+'</small></td>'+columns.map(([k])=>cell(h[k])).join('')+'</tr>').join('')+'</tbody></table>'+
      '<details><summary>試行方法・注意点</summary><p>'+(actualMode!=='legacy'?'全頭に一つの潜在評価を割り当て、乱数を加えて全頭順位を生成。複合モデルは独自学習の潜在評価と朝単勝の逆数の対数を等重みで加えます。5開催102Rの時系列検証で連対最上位の捕捉45→58R、3着内Brier誤差0.13979→0.13007。市場基準は0.12653。次開催で再検証します。学習モデルは役割指数・元順位・近条件走数・休養・欠損を用い、展開あり試験は脚質、先行候補比率、距離、共通ペース変動を追加します。11/28・29の出走馬一致45Rでの3着内Brier誤差は旧方式0.1551、学習0.1473、展開あり0.1478。低いほど良い。展開ありの追加効果は未確認。':'1着は1着指数70%と連対指数30%、2着は2着指数60%と連対指数40%、3着は3着内指数を使います。各段階で exp((指数−50)/10) の重みに従い、すでに選んだ馬を除いて抽選。')+'同じ入力では再現します。欠損指数は50を仮置きし、新馬は関連実績、海外・条件替わりは比較限界があります。試行数を増やすと抽選誤差は小さくなりますが、モデルの正しさは検証が必要です。3着内率は3着までの割合です。</p></details></section>';
  }
  function control(target){
    if(target.dataset.simMode){mode=target.dataset.simMode;return true;}
    if(target.dataset.simTrials){trials=Number(target.dataset.simTrials);return true;}
    if(target.dataset.simSort){const next=target.dataset.simSort;ascending=next===sort?!ascending:next==='number';sort=next;return true;}
    return false;
  }
  globalThis.KbaRaceSimulation={simulate,seedFor,render,control,validModel};
})();


