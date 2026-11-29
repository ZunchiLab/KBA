"""Pre-race simulation inputs, kept consistent with the November 30 study."""
import math


def simulation_features(horse, race, active):
    role = horse.get('role_indices', {})
    keys = ('first', 'second', 'top2', 'top3')
    values = [(role.get(k) or {}).get('value') for k in keys]
    near = [run for run in horse.get('past', [])
            if run.get('surface') == {'turf':'芝', 'dirt':'ダ', 'hurdle':'障'}.get(race['surface'])
            and isinstance(run.get('distance'), (int, float))
            and abs(run['distance'] - race['distance_m']) <= 200
            and isinstance(run.get('finish'), int)]
    front = int(horse.get('style') in ('逃げ','先行'))
    close = int(horse.get('style') in ('差し','追込'))
    pressure = sum(h.get('style') in ('逃げ','先行') for h in active)/len(active) - .4
    distance = (race['distance_m']-1600)/800
    return [(float(v if v is not None else 50)-50)/10 for v in values] + [
        1-2*(horse['rank']-1)/max(1,len(active)-1), min(len(near),3)/3,
        min(horse.get('rest_days') or 0,180)/180, int(any(v is None for v in values)),
        front, close, pressure*front, pressure*close, distance*front, distance*close]
