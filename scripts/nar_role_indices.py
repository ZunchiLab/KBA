"""Relative past-performance indices for NAR. No cross-venue class conversion."""
from argparse import ArgumentParser
from datetime import date, datetime
from math import exp
from pathlib import Path
from statistics import mean, pstdev
from urllib.parse import parse_qs, urlparse
import json
import re
import unicodedata

from jra_role_indices import ROLES, per_run

VERSION = 'nar-role-relative-v1'
GOING = re.compile(r'(不良|稍重|重|良)\s+(\d+)頭\s+(.+?)\s+(?:右|左|直)(\d+)')


def read_run(past, day):
    url = past.get('run_id') or past.get('source', '')
    link = urlparse(url)
    q = parse_qs(link.query)
    if link.scheme != 'https' or link.hostname != 'www.keiba.go.jp' or not link.path.endswith('/RaceMarkTable'):
        return None
    try:
        run_day = date.fromisoformat(q['k_raceDate'][0].replace('/', '-'))
        identity = (run_day.isoformat(), int(q['k_babaCode'][0]), int(q['k_raceNo'][0]))
    except (ValueError, KeyError):
        return None
    if run_day >= day:
        raise ValueError('当日以降の結果は発走前指数に使えません: '+url)
    overview = unicodedata.normalize('NFKC', past.get('overview', ''))
    header_date = re.search(r'\b(\d\d)\.(\d\d)\.(\d\d)\b', overview)
    match = GOING.search(overview)
    rank = unicodedata.normalize('NFKC', str(past.get('rank', '')))
    if not header_date or header_date.groups() != (run_day.strftime('%y'), run_day.strftime('%m'), run_day.strftime('%d')):
        return None
    if not match or not rank.isdecimal() or not 1 <= int(rank) <= int(match[2]) <= 24 or not 0 < int(match[4]) <= 4000:
        return None
    # Codes below 18 are JRA or overseas. Obihiro ban'ei is a different discipline.
    if identity[1] < 18 or '帯広' in match[3] or '芝' in overview:
        return None
    gap = re.match(r'^([+-]?\d+(?:\.\d+)?)\s', unicodedata.normalize('NFKC', past.get('gap_winner', '')))
    return identity, dict(run_id=url, date=identity[0], course_code=identity[1], venue=match[3],
                          going=match[1], field=int(match[2]), distance=int(match[4]), finish=int(rank),
                          gap=max(0, float(gap[1])) if gap else None, class_text=past.get('name'),
                          age_days=(day-run_day).days)


def apply_document(data, *, computed_at):
    """Enrich an unpublished draft in memory, before its final fixed_at is set."""
    stamp = datetime.fromisoformat(computed_at)
    day = date.fromisoformat(data['date_jst'])
    if data['authority'] != 'nar' or data['document_type'] != 'prediction':
        raise ValueError('地方競馬の予想下書きが必要です')
    if stamp.tzinfo is None or stamp.date() != day:
        raise ValueError('当日のタイムゾーン付き計算時刻が必要です')
    if any(stamp >= datetime.fromisoformat(race['start_at']) for race in data['races']):
        raise ValueError('発走済みの予想へ指数を追加できません')
    for race in data['races']:
        for horse in race['horses']:
            evidence = (horse.get('past_source') or race.get('source') or {})
            checked = evidence.get('retrieved_at')
            inactive = horse['status_at_snapshot'] in ('withdrawn', 'excluded')
            usable = checked and datetime.fromisoformat(checked) <= stamp and race.get('surface') == 'dirt'
            components, seen, omitted = [], set(), []
            if usable and not inactive:
                runs = []
                for past in horse.get('past', []):
                    if past.get('supplemental'):
                        continue
                    result = read_run(past, day)
                    if result is None:
                        omitted.append(dict(run_id=past.get('run_id') or past.get('source'), reason='地方平地の距離・完走・頭数・日付を照合できない'))
                        continue
                    key, run = result
                    if key not in seen and run['age_days'] <= 730:
                        runs.append(run)
                    seen.add(key)
                for run in sorted(runs, key=lambda r:(r['age_days'], r['run_id']))[:8]:
                    weight = exp(-run['age_days']/180) / (1+abs(run['distance']-race['distance_m'])/800)
                    weight *= 1.15 if str(run['course_code']) == str(race.get('baba_code')) else 1
                    weight *= 1.10 if run['going'] == race.get('going') else 1
                    # Use the four role functions with a zero adjustment. Keep the original class as evidence only.
                    values = per_run(run | {'level': 0}, 0)
                    components.append(run | dict(weight=weight, values=values))
            total = sum(c['weight'] for c in components)
            effective = total**2 / sum(c['weight']**2 for c in components) if total else 0
            reliability = effective/(effective+3)*exp(-components[0]['age_days']/365) if total else 0
            reference = bool(components) and not any(abs(c['distance']-race['distance_m']) <= 200 for c in components)
            if reference:
                reliability *= .5
            method = 'not_applicable' if inactive else 'near_distance_reference' if reference else 'same_surface_history' if components else 'not_computed'
            label, reason = {
                'not_applicable': ('取消・除外', '購入候補外'),
                'not_computed': ('資料不足', '発走前に照合できた地方ダートの完走履歴がありません'),
                'near_distance_reference': ('距離違い参考', '±200mの実走がないため、離れた距離の実績を弱めて表示'),
                'same_surface_history': ('地方ダート実績', '地方公式出馬表の完走履歴を日数・距離・同場・馬場状態で加重。級は原文を保持し点数化しない'),
            }[method]
            for c in components:
                c['contribution'] = {k: c['values'][k]*c['weight']/total for k in ROLES}
            indices = dict(version=VERSION, calibrated=False, probability=False, experimental=True,
                           computed_at=computed_at, input_cutoff_at=checked if usable else computed_at,
                           method=method, label=label, reason=reason, confidence='薄' if reliability < .4 else '中',
                           components=components, omitted_runs=omitted, source_refs=[c['run_id'] for c in components],
                           source=evidence if usable else None, runs=len(components), effective_runs=effective,
                           reliability_weight=reliability, comparison_scope='within_race_and_role')
            for role, title in ROLES.items():
                indices[role] = dict(label=title, value=None, raw_value=sum(c['contribution'][role] for c in components) if total else None)
            horse['role_indices'] = indices
        indexes = [h['role_indices'] for h in race['horses']]
        pool = [i for i in indexes if i['method'] == 'same_surface_history'] or [i for i in indexes if i['components']]
        for role in ROLES:
            raw = [i[role]['raw_value'] for i in pool]
            center, spread = (mean(raw), pstdev(raw)) if raw else (None, None)
            for i in indexes:
                val = i[role]['raw_value']
                if val is None:
                    continue
                z = max(-3, min(3, (val-center)/spread)) if spread else 0
                i[role].update(value=round(50+10*z*i['reliability_weight'], 1), reference=dict(center=center, spread=spread, runners=len(raw)))
    data.setdefault('presentation', {}).update(nar_live=True, live_trends=True)


if __name__ == '__main__':
    from update_nar_results import JST, write_atomic, ROOT

    parser = ArgumentParser(description='未公開の地方予想下書きに4役割実績指数を追加')
    parser.add_argument('draft', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    if args.output.exists() or (ROOT/'predictions') in args.output.resolve().parents:
        parser.error('未公開の作業フォルダに新規出力先を指定してください')
    draft = json.loads(args.draft.read_text(encoding='utf-8-sig'))
    apply_document(draft, computed_at=datetime.now(JST).isoformat(timespec='seconds'))
    write_atomic(args.output, draft)
