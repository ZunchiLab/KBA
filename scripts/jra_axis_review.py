"""Pre-deadline audit of the current JRA axis against the frozen simulation model."""
from datetime import datetime, timedelta
from functools import lru_cache
from hashlib import sha256
import json
from math import exp, isfinite, log
from pathlib import Path

from jra_simulation_features import simulation_features
from jra_trend_trial import positive_trend_boost


@lru_cache(maxsize=4)
def _load(path, version, digest):
    try:
        raw = Path(path).read_bytes()
        if sha256(raw).hexdigest() != digest:
            return None
        model = json.loads(raw)
        coefficients = model.get('simple_coefficients', [])
        if (model.get('version') == version and model.get('hybrid_market_weight') == .5
                and len(coefficients) == 8
                and all(isinstance(value, (int, float)) and isfinite(value) for value in coefficients)):
            return model
    except (OSError, ValueError, TypeError):
        return None
    return None


def forecast_model(root, forecast):
    """Use only the model pinned in the forecast that created this meeting."""
    meta = forecast.get('simulation_model') or {}
    if meta.get('model_path') != 'data/models/jra-simulation-pace-v3.json':
        return None
    if (forecast.get('date_jst') or '') < '2026-12-06':
        return None
    return _load(root / meta['model_path'], meta.get('version'), meta.get('sha256'))


def podium_rates(utilities):
    """Exact Plackett–Luce top-2/top-3 rates for the default Gumbel ranking."""
    largest = max(utilities)
    weights = [exp(value - largest) for value in utilities]
    total = sum(weights)
    first = [value / total for value in weights]
    top2, top3 = first[:], first[:]
    for i, first_rate in enumerate(first):
        for j, second_weight in enumerate(weights):
            if i == j:
                continue
            first_two = first_rate * second_weight / (total - weights[i])
            top2[j] += first_two
            top3[j] += first_two
            remaining = total - weights[i] - weights[j]
            for k, third_weight in enumerate(weights):
                if k != i and k != j:
                    top3[k] += first_two * third_weight / remaining
    return top2, top3


def compare_axis(race, morning, active, fresh, snapshot, calculated_at, order, model, evidence=None):
    if model is None or len(active) < 3 or not order or not isinstance(race.get('distance_m'), int):
        return None
    checked = datetime.fromisoformat(snapshot['checked_at'])
    calculated = datetime.fromisoformat(calculated_at)
    deadline = datetime.fromisoformat(race['start_at']) - timedelta(minutes=6)
    if not checked <= calculated <= deadline or calculated - checked > timedelta(minutes=9):
        return None
    prices = [fresh[horse['number']].get('win') for horse in active]
    if not all(isinstance(price, (int, float)) and isfinite(price) and price > 0 for price in prices):
        return None

    coefficients = model['simple_coefficients']
    utilities = []
    for horse, price in zip(active, prices):
        features = simulation_features(horse, race, morning)
        score = sum(coef * value for coef, value in zip(coefficients, features))
        utilities.append((score - log(price)) / 2)
    if not all(isfinite(value) for value in utilities) or max(utilities) - min(utilities) > 25:
        return None

    top2, top3 = podium_rates(utilities)
    indices = {horse['number']: i for i, horse in enumerate(active)}
    axis_index = indices[order[0]]
    challenger_index = max(range(len(active)), key=lambda i: (top3[i], -i))
    gap = top3[challenger_index] - top3[axis_index]

    def describe(index):
        return dict(number=active[index]['number'], morning_rank=active[index]['rank'],
                    top2=round(top2[index], 4), top3=round(top3[index], 4))

    result = dict(model=model['version'], odds_at=snapshot['checked_at'], calculated_at=calculated_at,
                morning_axis=morning[0]['number'], axis=describe(axis_index), challenger=describe(challenger_index),
                gap_top3=round(gap, 4), review=gap >= .05, calibrated=False)

    if not evidence:
        return result
    boosts = [positive_trend_boost(evidence.get(h['number'], {}).get('factors', [])) for h in active]
    if not any(value for value, _ in boosts):
        return result
    applied_top2, applied_top3 = podium_rates([u + boost[0] for u, boost in zip(utilities, boosts)])
    trial_order = sorted(range(len(active)), key=lambda i: (-applied_top3[i], i))
    trial_rows = [
        dict(number=active[i]['number'], top2=round(applied_top2[i], 4), top3=round(applied_top3[i], 4),
             base_top3=round(top3[i], 4), utility_add=boosts[i][0], factors=boosts[i][1])
        for i in trial_order
    ]
    result['trend_trial'] = dict(version='jra-same-day-positive-v1', odds_at=snapshot['checked_at'],
                                 rows=trial_rows, base_leader=active[challenger_index]['number'],
                                 trial_leader=active[trial_order[0]]['number'], calibrated=False)
    return result
