import json
from collections import defaultdict
from datetime import datetime
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from jra_axis_review import compare_axis, formation_comparison, formation_rivals, podium_rates, forecast_model, two_ticket_alternatives
from jra_live_revision import create_revision


class AxisReviewTest(unittest.TestCase):
    def setUp(self):
        self.model = json.loads((ROOT/'data/models/jra-simulation-pace-v3.json').read_bytes())
        self.horses = [dict(number=n, rank=n, mark=mark, odds=4, past=[])
                       for n, mark in [(1,'◎'),(2,'○'),(3,'▲'),(4,'△')]]
        self.race = dict(race_uid='test', race_no=1, start_at='2026-12-06T10:00:00+09:00',
                         surface='dirt', distance_m=1800, class_text='1勝クラス', horses=self.horses,
                         analysis={'mark_selection': {'marked_numbers': [1,2,3,4]}}, bet_plans=[])
        self.snapshot = dict(checked_at='2026-12-06T09:52:00+09:00', tickets=[],
                             runners=[dict(number=n, status='出走', win=win)
                                      for n, win in [(1, 15), (2, 1.2), (3, 12), (4, 20)]])
        self.fresh = {h['number']:h for h in self.snapshot['runners']}

    def test_exact_uniform_rank_probabilities(self):
        top2, top3 = podium_rates([0,0,0,0])
        for p in top2:
            self.assertAlmostEqual(p,.5)
        for p in top3:
            self.assertAlmostEqual(p,.75)

    def test_record_conflict_without_mutating_published_order(self):
        stamp = '2026-12-06T09:53:00+09:00'
        old = create_revision(self.race, {'races':[]}, [self.race], self.snapshot, stamp)
        new = create_revision(self.race, {'races':[]}, [self.race], self.snapshot, stamp, self.model)
        self.assertEqual({k:v for k,v in new.items() if k!='axis_review'},old)
        signal = compare_axis(self.race,self.horses,self.horses,self.fresh,self.snapshot,stamp,[1,2,3,4],self.model)
        self.assertTrue(signal['review'])
        self.assertEqual(signal['challenger']['number'],2)
        self.assertGreaterEqual(signal['gap_top3'],.05)
        self.assertFalse(signal['calibrated'])

    def test_trial_applies_positive_context_within_limit_and_excludes_duplicate_draw(self):
        from jra_trend_trial import MAX_TREND_UTILITY, positive_trend_boost
        strong = dict(field='frame', group=4, difference=.30, weight=.3, starts=8, placed=5)
        same_draw = dict(strong, field='side', group='内', difference=.23)
        weak = dict(strong, field='style', group='差し', difference=.10)
        market = dict(strong, field='market')
        value, factors = positive_trend_boost([strong,same_draw,weak,market])
        self.assertEqual(value,.09)
        self.assertEqual(factors,[strong])
        evidence = {2:{'factors':[strong,same_draw,dict(strong,field='jockey',group='騎手') ]}}
        args = (self.race,self.horses,self.horses,self.fresh,self.snapshot,
                '2026-12-06T09:53:00+09:00',[1,2,3,4],self.model)
        base = compare_axis(*args)
        new = compare_axis(*args,evidence=evidence)
        trial = new.pop('trend_trial')
        self.assertEqual(new,base)
        reinforced = next(h for h in trial['rows'] if h['number']==2)
        self.assertEqual(reinforced['utility_add'],MAX_TREND_UTILITY)
        self.assertGreater(reinforced['top3'],reinforced['base_top3'])
        self.assertIsNone(compare_axis(*args[:5],'2026-12-06T09:55:00+09:00',*args[6:],evidence=evidence))

    def test_cutoff_and_missing_odds_exclude_comparison(self):
        for stamp in ('2026-12-06T09:55:00+09:00','2026-12-06T09:51:00+09:00'):
            self.assertIsNone(compare_axis(self.race,self.horses,self.horses,self.fresh,self.snapshot,stamp,[1],self.model))
        self.fresh[2]['win']=None
        self.assertIsNone(compare_axis(self.race,self.horses,self.horses,self.fresh,self.snapshot,'2026-12-06T09:53:00+09:00',[1],self.model))

    def test_model_requires_exact_original_hash_and_new_meeting(self):
        from hashlib import sha256
        file = 'data/models/jra-simulation-pace-v3.json'
        date = '2026-12-06'
        meta = dict(model_path=file, version=self.model['version'], sha256=sha256((ROOT/file).read_bytes()).hexdigest())
        self.assertEqual(forecast_model(ROOT,dict(date_jst=date,simulation_model=meta))['version'], self.model['version'])
        self.assertIsNone(forecast_model(ROOT,dict(date_jst='2026-12-05',simulation_model=meta)))
        self.assertIsNone(forecast_model(ROOT,dict(date_jst=date,simulation_model={**meta,'sha256':'wrong'})))

    def test_formation_union_and_unverified_quote(self):
        def prices(pair, stamp):
            return dict(kind='wide',numbers=pair,lower=4,source=dict(retrieved_at=stamp))

        early='2026-12-06T09:52:00+09:00'
        late='2026-12-06T09:55:00+09:00'
        plan=dict(kind='wide',tickets=[dict(numbers=pair,minimum_odds=2.4,example_stake_yen=100)
                                      for pair in [(1,2),(1,3)]])
        alternatives=two_ticket_alternatives(plan,[1,2,3,4])
        self.assertEqual(len(alternatives),4)
        snapshot=dict(tickets=[prices((1,2),early),prices((1,3),early)],
                      comparison_quotes=[prices((1,4),early),prices((2,3),late)])
        outcomes=defaultdict(float)
        podium_rates([0,0,0,0],outcomes)
        result=formation_comparison(plan,alternatives,snapshot,{n:n-1 for n in range(1,5)},outcomes,datetime.fromisoformat(early))

        # An outcome with both tickets paid is counted once for plan coverage.
        self.assertEqual(result['baseline']['share'],.75)
        self.assertEqual(result['best_priced']['share'],.75)
        for candidate in result['candidates']:
            if (2,3) in candidate['pairs']:
                self.assertFalse(candidate['price_ok'])
                self.assertIsNone(candidate['prices'][1]['lower'])
        self.assertEqual(result['decision'],'比較用')

    def test_same_course_form_is_checked_outside_morning_top_five(self):
        race = dict(self.race,venue='中京')
        run = dict(iso_date='2025-12-07',venue='中京',surface='ダ',distance=1800,
                   resolved_class='GⅠ',finish=3,run_id='same-course')
        field = self.horses+[dict(number=5,past=[]),dict(number=6,past=[run]),
                             dict(number=7,past=[dict(run,venue='阪神')]),
                             dict(number=8,past=[dict(run,iso_date='2026-12-06')])]
        order, refs = formation_rivals(race,field,{'kind':'wide'})
        self.assertEqual(order,[1,2,3,4,5,6])
        self.assertEqual([r['run_id'] for r in refs],['same-course'])
        self.assertEqual(formation_rivals(race,field,{'kind':'quinella'})[0],[1,2,3,4,5])
