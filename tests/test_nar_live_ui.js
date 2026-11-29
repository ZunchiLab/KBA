const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const at = time => '2026-11-29T'+time+':00+09:00';
let now = Date.parse(at('20:00'));
class Clock extends Date { static now() { return now; } }
const first = {numbers:[1,2], minimum_odds:3};
const second = {numbers:[1,3], minimum_odds:3};
const plan = {plan_id:'main', selected_for_example:true, tickets:[first,second], price_rule:'individual'};
const horses = [1,2,3,4].map(number=>({number, name:'馬'+number, win:5, jockey:'騎手', frame:number}));
const race = {race:11, race_uid:'r11', venue_key:'kochi', venue:'高知', start_at:at('20:20'), surface:'dirt', going:'重', distance:1600, horses, bet_plans:[plan]};
const config = {liveTrends:true, narLive:true, authority:'nar', races:[race]};
const element = () => ({classList:{toggle(){}}, setAttribute(){}, addEventListener(){}});
const badge = element();
const revision = element();
const panel = element();
const card = {...element(), dataset:{}, querySelector(s){return s==='.race-body'?body:badge;}};
const body = {...element(), closest(){return card;}, querySelector(s){return s==='.live-revision'?revision:s==='.live-panel'?panel:{};}, querySelectorAll(){return [];}};
const ids = {'day-forecast':{textContent:JSON.stringify(config)},'day-results':{textContent:'{}'}, r11:card};
const events = {};
const clicks = [];
const document = {getElementById:k=>ids[k]||element(),addEventListener(k,fn){if(k==='click')clicks.push(fn);}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/js/jra-live-trends.js'),'utf8'),{
  document, window:{addEventListener(k,fn){events[k]=fn;}}, location:{hash:'#r11'}, Date:Clock, setInterval(){},
});
assert.equal(card.dataset.bets,'false');
const rows = horses.map(h=>({...h,finish:h.number,corners:[h.number]}));
const trend = (race,atTime) => ({race,status:'confirmed',surface:'dirt',going:'重',distance:1600,rows,source:{retrieved_at:at(atTime),url:'https://www.keiba.go.jp/'}});
const snapshot = {checked_at:at('19:58'),official_price_at:at('19:57'),official_start_at:at('20:20'),going:'重',
  runners:horses.map(h=>({...h,status:'出走'})),tickets:[first,second].map((t,i)=>({plan_id:'main',kind:'wide',numbers:t.numbers,lower:i?2:4,upper:i?2:4,minimum:3,official_price_at:at('19:56')}))};
const feed = {market:{11:{snapshots:[snapshot]}}, trend_races:[trend(8,'19:45'),trend(9,'20:21'),trend(12,'19:45')]};
const draw = () => events['kba:results']({detail:{key:'kochi',data:feed}});
draw();
assert.match(badge.textContent,/1\/2点/);
assert.match(revision.innerHTML,/確定 1R/);
clicks.forEach(fn=>fn({target:{closest:s=>s.includes('data-live-view')?{dataset:{liveView:'trends'}}:null}}));
assert.match(panel.innerHTML,/使用 1R/);
snapshot.runners[1].status='取消';
draw();
assert.equal(card.dataset.bets,'false');
snapshot.runners[1].status='出走';
now=Date.parse(at('20:15'));
draw();
assert.match(badge.textContent,/要確認/);
now=Date.parse(at('20:20'));
draw();
assert.equal(badge.textContent,'発走済み');
console.log('PASS early results, individual ticket conditions, withdrawals, stale odds and race cutoff');
