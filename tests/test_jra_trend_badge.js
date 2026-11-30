const fs=require('fs'),assert=require('node:assert/strict'),vm=require('vm');
const src=fs.readFileSync(require('path').join(__dirname,'../assets/js/jra-live-trends.js'),'utf8');
const code=src.slice(src.indexOf('  const trendFields='),src.indexOf('  if(!nar){',src.indexOf('  const trendFields=')));
const elements={};
function el(tag){return {tag,children:[],append(c){this.children.push(c);if(c.id)elements[c.id]=c;},setAttribute(){},addEventListener(k,f){this[k]=f;},showModal(){this.open=true;},remove(){this.removed=true;}};}
const body=el('body'), label=el('span'), horse={querySelector(s){return s==='.horse-label'?label:label.children.find(c=>!c.removed);}};
const document={body,createElement:el,getElementById:id=>elements[id]};
const ctx={document,esc:String,horseName:()=> '12 テスト馬',time:s=>s};
vm.createContext(ctx);vm.runInContext(code+';globalThis.draw=renderHorseTrends;',ctx);
const entry={number:12,factors:[{field:'frame',group:7,starts:8,races:4,placed:4,expected_placed:1.6,difference:.3,weight:.3},{field:'style',group:'先行',weight:0},{field:'jockey',group:'騎手',weight:-.3},{field:'market',weight:.85}]};
ctx.draw(horse,entry,{same_surface_results:[1,2,3,4],calculated_at:'14:00:00'},{});
assert.equal(label.children[0].children.length,1);assert.equal(label.children[0].children[0].textContent,'＋枠 7枠');
label.children[0].children[0].click({preventDefault(){},stopPropagation(){}});
assert.ok(elements['horse-trend-dialog'].open);assert.match(elements['horse-trend-dialog'].innerHTML,/4 \/ 8頭/);assert.match(elements['horse-trend-dialog'].innerHTML,/30.0ポイント/);
ctx.draw(horse,null,{},{});assert.ok(label.children[0].removed);
console.log('PASS positive saved factor only; details; no duplicate/stale badge');

