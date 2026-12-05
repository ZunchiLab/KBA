"""Small, positive-only addition for the live trend trial."""
from math import isfinite

MAX_TREND_UTILITY = .12
SOURCE_WEIGHTS = {'style': .4, 'frame': .3, 'side': .3, 'jockey': .3}


def positive_trend_boost(factors):
    """Use the same popularity-adjusted evidence the live rankings already use."""
    retained = {}
    for factor in factors:
        field = factor.get('field')
        if field not in SOURCE_WEIGHTS:
            continue
        difference = factor.get('difference')
        weight = factor.get('weight')
        if (not isinstance(difference, (int, float)) or not isfinite(difference)
                or difference < .18 or not isinstance(weight, (int, float)) or weight <= 0):
            continue
        # An eight-frame and an inner/outer comparison can share the same runners.
        category = 'draw' if field in ('frame', 'side') else field
        previous = retained.get(category)
        if previous is None or difference > previous['difference']:
            retained[category] = factor
    if not retained:
        return 0.0, []
    # Fixed, small coefficient for the prospective trial, not fitted to this day.
    contribution = sum(min(f['difference'],.35) * SOURCE_WEIGHTS[f['field']] for f in retained.values())
    return round(min(MAX_TREND_UTILITY, contribution), 4), list(retained.values())
