from copy import deepcopy
from datetime import datetime
from html import escape
from pathlib import Path
import json
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
from check_nar_forecast import audit
from nar_live import collect_market, parse_prices, parse_runners
from nar_role_indices import ROLES, apply_document
from render_day_prediction import render
from update_nar_results import Document


def page(html):
    return Document(html).root


class NARLive(unittest.TestCase):
    def setUp(self):
        original = (ROOT/'predictions/report_20261129_nar_predictions_v1.json').read_text(encoding='utf-8')
        self.data = json.loads(original)
        self.race = self.data['races'][0]
        self.forecast = dict(self.data, venue=self.race['venue'], baba_code=self.race['baba_code'])

    def test_rebuild_roles_without_frozen_ranks_and_render(self):
        frozen = deepcopy(self.data)
        apply_document(self.data, computed_at=self.data['fixed_at'])
        self.assertEqual(audit(self.data), [])
        values = []
        for before, after in zip(frozen['races'], self.data['races']):
            self.assertEqual(before['bet_plans'], after['bet_plans'])
            for old, new in zip(before['horses'], after['horses']):
                self.assertEqual(old, {k:v for k,v in new.items() if k != 'role_indices'})
                role = new['role_indices']
                if role['components']:
                    values.append(role['first']['value'])
                    self.assertLess(abs(sum(c['contribution']['first'] for c in role['components'])-role['first']['raw_value']), .001)
                else:
                    self.assertTrue(all(role[k]['value'] is None for k in ROLES))
        self.assertGreater(len(set(values)), 30)
        html = render(self.data, 'replay.json')
        self.assertIn('data-top3=', html)
        self.assertIn('"narLive":true', html)
        self.assertIn('checked>4指標を表示', html)
        self.race['horses'][0]['role_indices']['first']['value'] = 99
        self.assertTrue(audit(self.data))

    def test_cannot_use_same_day_results_or_compute_after_start(self):
        h = self.race['horses'][0]
        h['past'][0]['run_id'] = h['past'][0]['run_id'].replace('2026%2F11%2F15', '2026%2F11%2F29')
        with self.assertRaises(ValueError):
            apply_document(self.data, computed_at=self.data['fixed_at'])
        with self.assertRaises(ValueError):
            apply_document(self.data, computed_at='2026-11-29T20:55:00+09:00')

    def test_ordered_odds_and_runner_rowspan(self):
        root = page('<table class="odd_ranking_table"><tr><td>2-1-3</td><td>14.5</td></tr></table>')
        self.assertEqual(parse_prices(root, 'trifecta'), {(2, 1, 3):(14.5, 14.5)})
        self.assertEqual(parse_prices(root, 'trio'), {(1, 2, 3):(14.5, 14.5)})
        first = self.race['horses'][0]
        root = page('<table class="odd_popular_table_02"><tr>'+''.join(f'<td>{escape(str(x))}</td>' for x in (first['number'], first['name'], '取消', '', '', '牡3', '', '', '', '', '', '取消'))+'</tr></table>')
        self.assertEqual(parse_runners(root, dict(self.race, horses=[first]))[0]['status'], '取消')

    def test_failed_and_after_start_market_keep_previous(self):
        old = dict(snapshots=[dict(checked_at='2026-11-29T19:35:00+09:00')], attempted_at='2026-11-29T19:35:00+09:00')

        def fail(*_):
            raise OSError('取得失敗')

        attempt = collect_market(self.race, self.forecast, datetime.fromisoformat(self.data['fixed_at']), old, fail)
        self.assertIn('取得失敗', attempt['error'])
        self.assertEqual(attempt['snapshots'], old['snapshots'])
        self.assertEqual(collect_market(self.race, self.forecast, datetime.fromisoformat(self.race['start_at']), old, fail), old)


if __name__ == '__main__':
    unittest.main()
