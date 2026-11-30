const fs=require('fs'),assert=require('node:assert/strict'),vm=require('vm');
const src=fs.readFileSync(require('path').join(__dirname,'../assets/js/jra-live-trends.js'),'utf8');
const code=src.slice(src.indexOf('  const trendFields='),src.indexOf('  if(!nar){',src.indexOf('  const trendFields=')));
const elements={};
function el(tag){return {tag,children:[],querySelector(){return null;},append(c){this.children.push(c);if(c.id)elements[c.id]=c;},setAttribute(){},addEventListener(k,f){this[k]=f;},showModal(){this.open=true;},remove(){this.removed=true;}};}
const body=el('body'), label=el('span'), horse={querySelector(s){return s==='.horse-label'?label:label.children.find(c=>!c.removed);}};
const document={body,createElement:el,getElementById:id=>elements[id]};
const ctx={document,esc:String,horseName:()=> '12 テスト馬',time:s=>s};
vm.createContext(ctx);vm.runInContext(code+';globalThis.draw=renderHorseTrends;globalThis.odds=oddsChange;globalThis.snap=oddsSnapshot;',ctx);
const entry={number:12,factors:[{field:'frame',group:7,starts:8,races:4,placed:4,expected_placed:1.6,difference:.3,weight:.3},{field:'style',group:'先行',weight:0},{field:'jockey',group:'騎手',weight:-.3},{field:'market',weight:.85}]};
ctx.draw(horse,entry,{same_surface_results:[1,2,3,4],calculated_at:'14:00:00'},{});
assert.equal(label.children[0].children.length,1);assert.equal(label.children[0].children[0].textContent,'+ 7枠');
label.children[0].children[0].click({preventDefault(){},stopPropagation(){}});
assert.ok(elements['horse-trend-dialog'].open);assert.match(elements['horse-trend-dialog'].innerHTML,/4 \/ 8頭/);assert.match(elements['horse-trend-dialog'].innerHTML,/30.0ポイント/);
ctx.draw(horse,entry,{same_surface_results:[1,2,3],calculated_at:'14:00:00'},{},[{field:'style',group:'先行',reference:true,starts:5,races:2,placed:3,expected_placed:1,ratio:1.5,totalRaces:3,weight:0}]);
const refs=label.children.at(-1).children; assert.equal(refs.length,2);assert.equal(refs[1].textContent,'· 先行');refs[1].click({preventDefault(){},stopPropagation(){}});assert.match(elements['horse-trend-dialog'].innerHTML,/順位補正には未使用/);assert.match(elements['horse-trend-dialog'].innerHTML,/1.50×/);
ctx.draw(horse,null,{},{});assert.ok(label.children[0].removed);
console.log('PASS positive saved factor only; details; no duplicate/stale badge');


const first={number:1,win:10,market_at:'2026-11-30T09:00:00+09:00'};
const mk=(at,win,status='出走')=>({checked_at:at,runners:[{number:1,win,status}]});
const r={race:1,start_at:'2026-11-30T10:00:00+09:00'};
const snapshots=[mk('2026-11-30T09:55:00+09:00',8),mk('2026-11-30T10:01:00+09:00',20),mk('2026-11-30T09:50:00+09:00',12)];
const selected=ctx.snap(r,{market:{1:{snapshots}}},Date.parse('2026-11-30T10:10:00+09:00'));
assert.equal(selected.runners[0].win,8);assert.equal(ctx.odds(first,selected).direction,'down');
assert.equal(ctx.odds(first,snapshots[2]).direction,'up');
assert.equal(ctx.odds(first,mk('2026-11-30T09:50:00+09:00',10)).direction,'flat');
assert.equal(ctx.odds(first,mk('2026-11-30T09:50:00+09:00',10,'取消')),null);
assert.equal(ctx.odds(first,mk('2026-11-30T09:50:00+09:00',null)),null);
assert.equal(ctx.odds({...first,win:null},selected),null);
console.log('PASS odds direction, timestamp cutoff, invalid data and withdrawals');
