import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from jra_axis_review import compare_axis, podium_rates, forecast_model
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
