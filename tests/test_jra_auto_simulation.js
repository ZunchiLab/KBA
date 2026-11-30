const fs=require('fs'),assert=require('node:assert/strict');
require('../assets/js/jra-race-simulation.js');
const h=fs.readFileSync(require('path').join(__dirname,'../predictions/report_20261130_jra_predictions_v1.html'),'utf8'),cfg=JSON.parse(h.match(/id="day-forecast">(.*?)<\/script>/s)[1]),feed=JSON.parse(fs.readFileSync(require('path').join(__dirname,'../data/results/jra/2026-11-30/v1/tokyo.json'),'utf8'));
const E=global.KbaRaceSimulation,t=performance.now();
for(const r of cfg.races){const a=E.autoRun(r,feed,cfg.fixedAt,cfg.simulationModel);assert.ok(a);assert.equal(a.trials,10000);for(let j=0;j<3;j++)assert.equal(a.counts.reduce((s,h)=>s+h[j],0),10000);assert.strictEqual(E.autoRun(r,feed,cfg.fixedAt,cfg.simulationModel),a);}
const r=cfg.races[11],a=E.autoRun(r,feed,cfg.fixedAt,cfg.simulationModel),morning=E.autoRun(r,feed,cfg.fixedAt,cfg.simulationModel,'morning');assert.notStrictEqual(a,morning);assert.strictEqual(E.autoRun(r,feed,cfg.fixedAt,cfg.simulationModel),a);
assert.ok(!E.render(r,feed,cfg.fixedAt,cfg.simulationModel).includes('data-sim-run'));
console.log('PASS 12R auto, 10k counts, cache and settings; elapsed',Math.round(performance.now()-t),'ms');


