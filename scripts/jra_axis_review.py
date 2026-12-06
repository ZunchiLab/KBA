"""Pre-deadline audit of the current JRA axis against the frozen simulation model."""
from datetime import datetime, timedelta
from collections import defaultdict
from functools import lru_cache
from hashlib import sha256
import json
from math import exp, isfinite, log
from pathlib import Path

from jra_simulation_features import simulation_features
from jra_role_indices import level, SURFACES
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


def podium_rates(utilities, outcomes=None):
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
            if outcomes is not None:
                outcomes[tuple(sorted((i,j)))] += first_two
            remaining = total - weights[i] - weights[j]
            for k, third_weight in enumerate(weights):
                if k != i and k != j:
                    share = first_two * third_weight / remaining
                    top3[k] += share
                    if outcomes is not None:
                        outcomes[tuple(sorted((i,j,k)))] += share
    return top2, top3


def formation_rivals(race, morning, plan):
    """Retain near-rank rivals and separately record repeatable course evidence."""
    order = [h['number'] for h in morning]
    if not plan or plan.get('kind') not in ('quinella','wide'):
        return order[:5], []
    grade = level(race.get('grade') or race.get('class_text'))
    if grade is None:
        return order[:5], []
    day = datetime.fromisoformat(race['start_at']).date()
    cutoff = day-timedelta(days=400)
    placed = 2 if plan['kind']=='quinella' else 3
    records = []
    for horse in morning:
        for run in horse.get('past',[]):
            stamp = run.get('iso_date')
            run_level = level(run.get('resolved_class') or run.get('class_raw'))
            if (run.get('venue')!=race.get('venue') or SURFACES.get(run.get('surface'))!=race.get('surface')
                    or run.get('distance')!=race.get('distance_m') or run_level is None or run_level<grade
                    or run.get('finish') not in range(1,placed+1) or not stamp or not cutoff.isoformat()<=stamp<day.isoformat()):
                continue
            records.append(dict(number=horse['number'],run_id=run.get('run_id'),date=stamp,finish=run['finish']))
    return list(dict.fromkeys(order[:5]+[r['number'] for r in records])), records


def two_ticket_alternatives(plan, order):
    """Try a single replacement, keeping total stake and the other ticket fixed."""
    if not plan or plan.get('kind') not in ('quinella','wide') or len(plan.get('tickets',[])) != 2:
        return []
    first, second = plan['tickets']
    a, b = [tuple(sorted(t['numbers'])) for t in (first, second)]
    axis = set(a)&set(b)
    stake = first.get('example_stake_yen')
    if len(a)!=2 or len(b)!=2 or len(axis)!=1 or not isinstance(stake,int) or stake<=0 or stake!=second.get('example_stake_yen'):
        return []
    anchor = next(iter(axis))
    rivals = tuple(sorted((set(a)|set(b))-axis))
    candidates = [rivals]+[tuple(sorted((anchor,n))) for n in order if n not in set(a)|set(b)]
    return [(kept, replacement) for kept in (a,b) for replacement in candidates]


def formation_comparison(plan, alternatives, snapshot, indices, outcomes, calculated):
    kind = plan['kind']
    limits = [t.get('minimum_odds') for t in plan['tickets']]
    if not all(isinstance(value,(int,float)) and isfinite(value) and value>0 for value in limits):
        return None
    floor = max(limits)
    baseline = tuple(tuple(sorted(t['numbers'])) for t in plan['tickets'])
    if not {n for pair in baseline for n in pair} <= indices.keys():
        return None
    quotes = {}
    for q in snapshot['tickets']+snapshot.get('comparison_quotes',[]):
        stamp = (q.get('source') or {}).get('retrieved_at')
        if q['kind']==kind and stamp and datetime.fromisoformat(stamp)<=calculated:
            quotes[tuple(q['numbers'])] = q

    def compare(pairs):
        if not {n for pair in pairs for n in pair} <= indices.keys():
            return None
        targets = [frozenset(indices[n] for n in pair) for pair in pairs]
        count = 2 if kind=='quinella' else 3
        share = sum(rate for order,rate in outcomes.items()
                    if len(order)==count and any(t.issubset(order) for t in targets))
        prices = [quotes.get(p,{}) for p in pairs]
        return dict(pairs=pairs, share=round(share,4), prices=[
            dict(lower=q.get('lower'),checked_at=q.get('source',{}).get('retrieved_at')) for q in prices
        ], price_ok=all(q.get('lower') is not None and q['lower']>=floor for q in prices))

    original = compare(baseline)
    candidates = [r for spots in alternatives if (r:=compare(spots)) is not None]
    if not candidates:
        return None
    candidates.sort(key=lambda r: (-r['share'],r['pairs']))
    return dict(kind=kind, baseline=original, best=candidates[0],
                best_priced=next((r for r in candidates if r['price_ok']),None),
                candidates=candidates, odds_floor=floor, stake_yen=plan['tickets'][0]['example_stake_yen'],
                calibrated=False, decision='比較用')


def compare_axis(race, morning, active, fresh, snapshot, calculated_at, order, model, evidence=None, plan=None):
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

    contenders, course_runs = formation_rivals(race, morning, plan)
    alternatives = two_ticket_alternatives(plan, contenders)
    outcomes = defaultdict(float) if alternatives else None
    top2, top3 = podium_rates(utilities, outcomes)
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
    if outcomes is not None:
        comparison = formation_comparison(plan, alternatives, snapshot, indices, outcomes, calculated)
        if comparison is not None:
            comparison['course_evidence'] = course_runs
            result['formation_comparison'] = comparison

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
