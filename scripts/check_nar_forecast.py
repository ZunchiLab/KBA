"""Check future NAR publication records; this does not predict outcomes."""
from argparse import ArgumentParser
from copy import deepcopy
from datetime import datetime
import json, math
from nar_display import ordinal_score
from nar_role_indices import VERSION, apply_document


def audit_roles(data):
    by_time = {}
    fixed = datetime.fromisoformat(data['fixed_at'])
    for race in data['races']:
        stamp = race['horses'][0].get('role_indices', {}).get('computed_at') if race['horses'] else None
        if not stamp:
            yield race['race_uid']+': 4役割指数と計算時刻が必要です。'
            continue
        try:
            if datetime.fromisoformat(stamp)>fixed:
                raise ValueError('固定時刻より後に計算されています')
        except (TypeError, ValueError) as error:
            yield race['race_uid']+': '+str(error)
            continue
        by_time.setdefault(stamp, []).append(race)
    for stamp, races in by_time.items():
        expected = deepcopy(dict(data, races=races))
        try:
            apply_document(expected, computed_at=stamp)
        except (TypeError, ValueError, KeyError) as error:
            yield '4役割指数の入力を再現できません: '+str(error)
            continue
        for actual_race, expected_race in zip(races, expected['races']):
            for actual, calculated in zip(actual_race['horses'], expected_race['horses']):
                if actual.get('role_indices') != calculated['role_indices']:
                    yield f'{actual_race["race_uid"]}/{actual["number"]}: {VERSION} の4値・根拠走・時刻を再現できません。'

def audit(data):
    findings=[]
    if data.get('authority')!='nar' or data.get('document_type')!='prediction':
        return ['地方競馬の予想JSONが必要です。']
    if data.get('date_jst','')<'2026-10-19':
        return findings  # Preserve historical forecasts under their original contract.
    if data.get('presentation',{}).get('layout')!='compact-v1':
        findings.append('次回の地方HTMLはJRA共通のcompact-v1を指定してください。')
    if data.get('date_jst','') >= '2026-11-30' or data.get('presentation',{}).get('nar_live'):
        if not data.get('presentation',{}).get('nar_live') or not data.get('presentation',{}).get('live_trends'):
            findings.append('地方の当日オッズ・馬場傾向の表示を有効にしてください。')
        findings.extend(audit_roles(data))
    for race in data.get('races',[]):
        uid=race['race_uid']
        if datetime.fromisoformat(data['fixed_at'])>=datetime.fromisoformat(race['start_at']):
            findings.append(uid+': 発走前に固定されていません。')
        for h in race['horses']:
            if h.get('status_at_snapshot') in ('withdrawn','excluded'):continue
            prefix=uid+'/'+str(h['number'])+': '
            score=h.get('score')
            if score is None:
                if h.get('score_method')!='not_computed' or not h.get('score_definition'):
                    findings.append(prefix+'指数未算出はscore:null、score_method:not_computedと理由を保存してください。')
                continue
            if ordinal_score(h):
                findings.append(prefix+'順位を等間隔へ変換した数値を能力指数として公開できません。')
            if not isinstance(score,(int,float)) or isinstance(score,bool) or not math.isfinite(score):
                findings.append(prefix+'数値指数が不正です。');continue
            evidence=h.get('score_evidence',{})
            if not h.get('score_method') or not h.get('score_definition'):
                findings.append(prefix+'指数の計算方法と定義が必要です。')
            if not evidence.get('formula') or not evidence.get('components'):
                findings.append(prefix+'順位とは別に、計算式と根拠走別の入力・寄与を保存してください。')
            for item in evidence.get('components',[]):
                if not item.get('run_id') or item['run_id'] not in h.get('evidence_refs',[]):
                    findings.append(prefix+'指数入力の根拠走が照合できません。')
                if not item.get('inputs') or not isinstance(item.get('contribution'),(int,float)):
                    findings.append(prefix+'指数入力値と計算への寄与が不足しています。')
    return findings

if __name__=='__main__':
    parser=ArgumentParser();parser.add_argument('json_file');parser.add_argument('--strict',action='store_true')
    args=parser.parse_args()
    with open(args.json_file,encoding='utf-8-sig') as handle:findings=audit(json.load(handle))
    for finding in findings:print(finding)
    print('地方公開前記録の指摘:',len(findings),'件。予測力・期待値の検証ではありません。')
    raise SystemExit(1 if args.strict and findings else 0)
