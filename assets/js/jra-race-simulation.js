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
  function simulate(horses,trials,seed) {
    if(![1000,10000].includes(trials))throw Error('Unsupported trial count');
    const rng=random(seed);
    const weights=horses.map(h=>ratings(h).map(v=>Math.exp((v-50)/10)));
    const counts=horses.map(()=>[0,0,0]);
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
  let trials=1000, sort='top3', ascending=false;
  function render(race,feed,fixedAt){
    const cutoff=Math.min(Date.now(),Date.parse(race.start_at)-6*60000);
    const snapshot=(feed?.market?.[String(race.race)]?.snapshots||[]).filter(s=>Date.parse(s.checked_at)<=cutoff).at(-1);
    const withdrawn=new Set((snapshot?.runners||[]).filter(h=>h.status==='取消'||h.status==='除外').map(h=>h.number));
    const horses=race.horses.filter(h=>!['withdrawn','excluded'].includes(h.status_at_snapshot)&&!withdrawn.has(h.number));
    if(horses.length<3)return '<p>出走予定馬が3頭未満のため試行できません。</p>';
    if(!horses.some(h=>['first','second','top2','top3'].some(k=>Number.isFinite(h.simulation?.[k]))))return '<p>比較指数が未取得のため試行できません。</p>';
    const key=JSON.stringify([race.race_uid,fixedAt,trials,horses.map(h=>[h.number,h.simulation])]);
    if(!cache.has(key))cache.set(key,simulate(horses,trials,seedFor(key)));
    const counts=cache.get(key);
    const data=horses.map((h,i)=>{
      const [first,second,third]=counts[i];
      return {...h,first,second,third,top2:first+second,top3:first+second+third};
    });
    data.sort((a,b)=>(ascending?1:-1)*(a[sort]-b[sort])||a.number-b.number);
    const cell=n=>'<td><b>'+(100*n/trials).toFixed(1)+'%</b><small>'+n.toLocaleString('ja-JP')+'回</small><div class="sim-track"><i style="width:'+100*n/trials+'%"></i></div></td>';
    const columns=[['first','1着'],['second','2着'],['third','3着'],['top2','連対'],['top3','3着内']];
    return '<section class="simulation-view"><style>.simulation-view table{table-layout:fixed;width:100%;font-size:.72rem}.simulation-view th button{font:inherit;padding:3px;white-space:nowrap}.simulation-view th:first-child{width:28%}.simulation-view td small{display:block;font-size:.65rem;color:#53675c}.simulation-view td b{white-space:nowrap}.sim-track{height:3px;background:#e1eae4}.sim-track i{display:block;height:100%;background:#278469}.simulation-view .sim-controls{display:flex;gap:8px;margin:8px 0}.sim-controls button{flex:1}.sim-controls button[aria-pressed=true]{background:#17634c;color:white}.simulation-view td:first-child{overflow-wrap:anywhere}</style>'+
      '<h3>レースシミュレーション</h3><p class="live-small">保存予想の4役割指数を使う試験モデル。発走前の取消を反映。実際の確率・期待値は未校正。</p>'+
      '<div class="sim-controls">'+[1000,10000].map(n=>'<button type="button" data-sim-trials="'+n+'" aria-pressed="'+(trials===n)+'">'+n.toLocaleString('ja-JP')+'回</button>').join('')+'</div>'+
      '<p class="live-small">試行 '+trials.toLocaleString('ja-JP')+'回 · '+horses.length+'頭 · 指数固定 '+esc(fixedAt?.slice(11,19))+' JST · 取消確認 '+esc(snapshot?.checked_at?.slice(11,19)||'朝版')+'</p>'+
      '<table><thead><tr><th><button type="button" data-sim-sort="number">馬番・馬名</button></th>'+columns.map(([k,v])=>'<th><button type="button" data-sim-sort="'+k+'">'+v+(sort===k?(ascending?'↑':'↓'):'')+'</button></th>').join('')+'</tr></thead><tbody>'+
      data.map(h=>'<tr><td>'+h.number+' '+esc(h.name)+'<small>'+esc(h.simulation?.method||'資料なし')+'</small></td>'+columns.map(([k])=>cell(h[k])).join('')+'</tr>').join('')+'</tbody></table>'+
      '<details><summary>試行方法・注意点</summary><p>1着は1着指数70%と連対指数30%、2着は2着指数60%と連対指数40%、3着は3着内指数を使います。各段階で exp((指数−50)/10) の重みに従い、すでに選んだ馬を除いて抽選。同じ入力では再現します。欠損指数は50を仮置きし、新馬は関連実績、海外・条件替わりは比較限界があります。試行数を増やすと抽選誤差は小さくなりますが、モデルの正しさは検証が必要です。3着内率は3着までの割合です。</p></details></section>';
  }
  function control(target){
    if(target.dataset.simTrials){trials=Number(target.dataset.simTrials);return true;}
    if(target.dataset.simSort){const next=target.dataset.simSort;ascending=next===sort?!ascending:next==='number';sort=next;return true;}
    return false;
  }
  globalThis.KbaRaceSimulation={simulate,seedFor,render,control};
})();
