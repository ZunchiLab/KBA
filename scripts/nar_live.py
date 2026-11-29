"""Official NAR prices and earlier confirmed races, separate from the fixed forecast."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from hashlib import sha256
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen
import re
import unicodedata

from update_nar_results import Document, JST, fields, text

BASE = 'https://www.keiba.go.jp/KeibaWeb/TodayRaceInfo/'
ACTIONS = {'wide': 'OddsWide', 'quinella': 'OddsUmLenFuku', 'trio': 'Odds3LenFuku',
           'trifecta': 'Odds3LenTan', 'exacta': 'OddsUmLenTan'}


def compact(s):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', s))


def fetch(forecast, action, number=None):
    params = dict(k_raceDate=forecast['date_jst'].replace('-', '/'), k_babaCode=forecast['baba_code'])
    if number is not None:
        params['k_raceNo'] = number
    url = BASE+action+'?'+urlencode(params)
    with urlopen(Request(url, headers={'User-Agent': 'Mozilla/5.0 (KBA official NAR data)'}), timeout=8) as response:
        raw = response.read()
    source = dict(url=url, retrieved_at=datetime.now(JST).isoformat(timespec='seconds'), sha256=sha256(raw).hexdigest())
    return Document(raw.decode('utf-8-sig')).root, source


def scheduled_at(day, text):
    return datetime.fromisoformat(day+'T'+text+':00+09:00')


def published_at(root, forecast, source, deadline):
    match = re.search(r'(\d{2}:\d{2})現在', compact(text(root, 'odd_title')))
    if not match:
        return None
    stamp = scheduled_at(forecast['date_jst'], match[1])
    return stamp.isoformat() if stamp <= datetime.fromisoformat(source['retrieved_at']) and stamp < deadline else None


def race_heading(root, forecast, number):
    y, m, d = map(int, forecast['date_jst'].split('-'))
    day = f'{y}年{m}月{d}日'
    for node in root.nodes():
        if node.tag != 'h4':
            continue
        title = compact(node.text())
        if day in title and compact(forecast['venue']) in title and f'第{number}競走' in title:
            return re.search(r'(\d{2}:\d{2})発走', title)
    raise ValueError('公式ページの日付・会場・レース番号が不一致')


def parse_schedule(root, forecast):
    schedule = {}
    for row in root.nodes():
        cells = row.direct('td') if row.tag == 'tr' else []
        if len(cells) < 5 or not re.fullmatch(r'\d{2}:\d{2}', cells[1].text()):
            continue
        link = next((a.attrs.get('href', '') for a in cells[4].nodes() if a.tag == 'a'), '')
        u = urlparse(link)
        q = parse_qs(u.query)
        if (u.path.endswith('/DebaTable') and q.get('k_raceDate') == [forecast['date_jst'].replace('-', '/')]
                and q.get('k_babaCode') == [str(forecast['baba_code'])] and q.get('k_raceNo', [''])[0].isdigit()):
            schedule[q['k_raceNo'][0]] = scheduled_at(forecast['date_jst'], cells[1].text()).isoformat()
    if not schedule:
        raise ValueError('公式レース一覧の発走時刻を照合できません')
    return schedule


def parse_runners(root, race):
    table = root.find('odd_popular_table_02')
    if not table:
        raise ValueError('公式単勝表がありません')
    known = {h['number']: compact(h['name']) for h in race['horses']}
    runners = {}
    for row in table.nodes():
        nodes = row.direct('td') if row.tag == 'tr' else []
        cells = [c.text() for c in nodes]
        if not cells or not cells[0].isdigit():
            continue
        # Read columns relative to the horse number; some tables merge the frame cell.
        offset = 1 if 'odd_post' in nodes[0].attrs.get('class', '') or len(cells)>2 and cells[1].isdigit() else 0
        if len(cells)<offset+12 or not cells[offset].isdigit():
            raise ValueError('公式単勝表の列不一致')
        number = int(cells[offset])
        if number in runners or known.get(number) != compact(cells[offset+1]):
            raise ValueError('公式単勝の馬番・馬名不一致')
        change = cells[offset+11]+' '+cells[offset+2]
        status = next((s for s in ('取消', '除外') if s in change), '出走')
        odds = cells[offset+2]
        jockey = re.sub(r'^[◇☆▲△★◆]','', re.split(r'[（(]', cells[offset+8])[0])
        runners[number] = dict(number=number, win=float(odds) if re.fullmatch(r'\d+(?:\.\d+)?', odds) and float(odds)>0 else None,
                               status=status, jockey=jockey, body=cells[offset+6], change=cells[offset+11])
    if set(runners) != set(known):
        raise ValueError('公式単勝表の全頭照合に失敗')
    return list(runners.values())


def parse_prices(root, kind):
    out = {}
    for table in root.nodes():
        if 'odd_ranking_table' not in table.attrs.get('class', '').split():
            continue
        for row in table.nodes():
            cells = [c.text() for c in row.direct('td')] if row.tag == 'tr' else []
            if len(cells) < 2:
                continue
            combo = tuple(map(int, re.findall(r'\d+', cells[0])))
            if kind not in ('trifecta', 'exacta'):
                combo = tuple(sorted(combo))
            values = [float(x) for x in re.findall(r'\d+(?:\.\d+)?', cells[1])]
            if combo and values and min(values)>0:
                out[combo] = min(values), max(values)
    return out


def collect_market(race, forecast, now, item, fetch_page):
    start = datetime.fromisoformat(race['start_at'])
    remaining = (start-now).total_seconds()
    if not 0 < remaining <= 90*60:
        return item
    previous = item.get('attempted_at')
    if previous and now-datetime.fromisoformat(previous) < timedelta(minutes=5):
        return item
    item = dict(item, attempted_at=now.isoformat(timespec='seconds'))
    try:
        root, source = fetch_page(forecast, 'OddsTanFuku', race['race'])
        official = race_heading(root, forecast, race['race'])
        official_start = scheduled_at(forecast['date_jst'], official[1]) if official else start
        deadline = min(start, official_start)
        runners = parse_runners(root, race)
        prices = []
        errors = []
        for plan in race['bet_plans']:
            if not plan['selected_for_example']:
                continue
            kind = plan['kind']
            offers, price_source, price_time, official_at = {}, None, None, None
            if kind in ACTIONS:
                try:
                    price_root, price_source = fetch_page(forecast, ACTIONS[kind], race['race'])
                    race_heading(price_root, forecast, race['race'])
                    if datetime.fromisoformat(price_source['retrieved_at']) >= deadline:
                        raise ValueError('取得時は発走時刻以降')
                    offers = parse_prices(price_root, kind)
                    price_time = text(price_root, 'odd_title')
                    official_at = published_at(price_root, forecast, price_source, deadline)
                except Exception as error:
                    errors.append(f'{kind}: {error}')
            for t in plan['tickets']:
                numbers = tuple(t['numbers'])
                key = numbers if kind in ('exacta', 'trifecta') else tuple(sorted(numbers))
                lower, upper = offers.get(key, (None, None))
                prices.append(dict(kind=kind, numbers=numbers, lower=lower, upper=upper,
                                   minimum=t['minimum_odds'], source=price_source, page_time=price_time,
                                   official_price_at=official_at, plan_id=plan['plan_id']))
        checked_at = max([source['retrieved_at']]+[t['source']['retrieved_at'] for t in prices if t['source'] and t['lower'] is not None])
        if datetime.fromisoformat(checked_at) >= deadline:
            raise ValueError('取得時は発走時刻以降')
        snap = dict(checked_at=checked_at, page_time=text(root, 'odd_title'), official_start_at=official_start.isoformat(),
                    official_price_at=published_at(root, forecast, source, deadline),
                    going=going_and_distance(root)[0], runners=runners, tickets=prices, source=source)
        item.update(snapshots=(item.get('snapshots', [])+[snap])[-24:], error=' / '.join(errors) or None)
    except Exception as error:
        item['error'] = str(error)
    return item


def going_and_distance(root):
    info = compact(text(root, 'raceTitle'))
    match = re.search(r'(ダート|芝)(\d+)m.*?馬場:(不良|稍重|重|良)', info)
    return (match[3], int(match[2]), 'dirt' if match[1]=='ダート' else 'turf') if match else (None, None, None)


def collect_trend(forecast, number, fetch_page):
    root, source = fetch_page(forecast, 'RaceMarkTable', number)
    race_heading(root, forecast, number)
    going, distance, surface = going_and_distance(root)
    grade, refunds = root.find('gradeTable'), root.find('newRefundTable')
    if not grade or not refunds or not distance or not all(x in refunds.text() for x in ('単勝', '三連単')):
        return None
    corners = {}
    section = root.find('cornerPassTable')
    if section:
        for row in section.nodes():
            cells = row.direct('td') if row.tag == 'tr' else []
            if len(cells)==2 and re.fullmatch(r'1(?:コーナー|角)', compact(cells[0].text())):
                corners = {int(n):i for i,n in enumerate(re.findall(r'\d+', cells[1].text()), 1)}
                break
    rows = []
    for row in grade.nodes():
        f = fields(row) if row.tag == 'tr' else {}
        if not f.get('c','').isdigit():
            continue
        n = int(f['c'])
        finish = f.get('a', '')
        rows.append(dict(number=n, finish=int(finish) if finish.isdigit() else finish,
                         frame=int(f['b']) if f.get('b','').isdigit() else None,
                         jockey=f.get('h',''), corners=[corners[n]] if n in corners else [],
                         final_popularity=f.get('o')))
    if not any(h['finish']==1 for h in rows) or len({h['number'] for h in rows}) != len(rows):
        return None
    return dict(race=number, status='confirmed', going=going, surface=surface, distance=distance, rows=rows, source=source)


def update_live(forecast, previous, now, fetch_page=fetch):
    market = dict(previous.get('market', {}))
    trends = {r['race']: r for r in previous.get('trend_races', [])}
    future = [r for r in forecast['races'] if datetime.fromisoformat(r['start_at'])>now]
    if not future:
        return dict(market=market, trend_races=list(trends.values()), live_schedule=previous.get('live_schedule', {}))
    schedule = dict(previous.get('live_schedule', {}))
    attempt = schedule.get('attempted_at')
    if not attempt or now-datetime.fromisoformat(attempt) >= timedelta(minutes=10):
        schedule['attempted_at'] = now.isoformat(timespec='seconds')
        try:
            root, source = fetch_page(forecast, 'RaceList')
            schedule.update(starts=parse_schedule(root, forecast), source=source, error=None)
        except Exception as error:
            schedule['error'] = str(error)
    missing = []
    last = max(r['race'] for r in future)
    for n, start in schedule.get('starts', {}).items():
        if int(n)<last and int(n) not in trends and now>=datetime.fromisoformat(start):
            missing.append(int(n))

    def earlier(n):
        try:
            return collect_trend(forecast, n, fetch_page)
        except Exception:
            return None  # Known earlier results survive, and unconfirmed ones will retry.

    with ThreadPoolExecutor(max_workers=4) as pool:
        odds = [(str(r['race']), pool.submit(collect_market, r, forecast, now, market.get(str(r['race']), {}), fetch_page)) for r in future]
        results = [pool.submit(earlier, n) for n in missing]
        for n, task in odds:
            item = task.result()
            if item:
                market[n] = item
        for task in results:
            race = task.result()
            if race:
                trends[race['race']] = race
    return dict(market=market, trend_races=[trends[n] for n in sorted(trends)], live_schedule=schedule)
