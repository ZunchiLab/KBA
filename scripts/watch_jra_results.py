"""Bounded JRA results collection. Discover every CNAME from official menus."""
from pathlib import Path
from datetime import datetime,timezone,timedelta
from hashlib import sha256
from argparse import ArgumentParser,SUPPRESS
from contextlib import contextmanager
import json,re,urllib.request,urllib.parse,subprocess,time,os,sys,tempfile
from bs4 import BeautifulSoup
from render_jra_prediction import render_day_snapshot
from jra_payouts import PAYOUT_KINDS
ROOT=Path(__file__).resolve().parents[1];JST=timezone(timedelta(hours=9))
VENUES={'03':('fukushima','福島'),'04':('niigata','新潟'),'05':('tokyo','東京'),
        '06':('nakayama','中山'),'07':('chukyo','中京'),'08':('kyoto','京都'),'09':('hanshin','阪神')}
VENUE_CODES='(?:'+'|'.join(VENUES)+')'
KINDS={'win':'win','place':'place','wide':'wide','umaren':'quinella','umatan':'exacta','trio':'trio','tierce':'trifecta','trifecta':'trifecta','wakuren':'bracket_quinella'}
def now():return datetime.now(JST).isoformat(timespec='seconds')
def atomic(path,d):
    path.parent.mkdir(parents=True,exist_ok=True);p=path.with_name(path.name+'.tmp');p.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n');p.replace(path)
def raw_fetch(endpoint,token,date,venue):
    url='https://jra.jp/JRADB/'+endpoint;body=urllib.parse.urlencode({'cname':token}).encode()
    b=urllib.request.urlopen(urllib.request.Request(url,data=body,headers={'User-Agent':'Mozilla/5.0'}),timeout=20).read();s=b.decode('cp932')
    if 'パラメータエラー' in s:raise ValueError('Official parameter error')
    digest=sha256(b).hexdigest();p=ROOT/'data/results/sources/jra'/date/venue/(digest+'.raw.html');p.parent.mkdir(parents=True,exist_ok=True)
    if not p.exists():p.write_bytes(b)
    source=dict(provider='JRA',url=url,method='POST',request_fields={'cname':token},retrieved_at=now(),raw_sha256=digest,raw_file=p.relative_to(ROOT).as_posix(),encoding='cp932')
    return s,source
def tokens(s):
    out=[];soup=BeautifulSoup(s,'html.parser')
    for a in soup.select('a'):
        m=re.search(r"doAction\('/JRADB/accessS.html',\s*'([^']+)'",a.get('onclick',''))
        if m:out.append(m[1])
        href=a.get('href','');m=re.search(r'accessS.html\?CNAME=([^&]+)',href)
        if m:out.append(urllib.parse.unquote(m[1]))
    return list(dict.fromkeys(out))
def parse(s,forecast,source):
    soup=BeautifulSoup(s,'html.parser');hd=soup.select_one('.race_header')
    wanted=datetime.fromisoformat(forecast['start_at']).strftime('%Y年%-m月%-d日') if os.name!='nt' else f'{forecast["start_at"][:4]}年{int(forecast["start_at"][5:7])}月{int(forecast["start_at"][8:10])}日'
    if not hd or wanted not in hd.get_text(' ',strip=True):raise ValueError('Result date mismatch')
    number=hd.select_one('.race_number img');m=re.search(r'(\d+)レース',number.get('alt','') if number else '')
    if not m or int(m[1])!=forecast['race_no']:raise ValueError('Result race number mismatch')
    venue=next((label for key,label in VENUES.values() if key==forecast.get('venue_key')),None)
    if venue and venue not in hd.get_text():raise ValueError('Result venue mismatch')
    title=hd.select_one('.race_name')
    if not title or re.sub(r'\s+','',title.get_text())!=re.sub(r'\s+','',forecast['name']):raise ValueError('Result race title mismatch')
    rows=[]
    f_time_heading=soup.select_one('th.f_time')
    is_average_1f=bool(f_time_heading and '平均1F' in f_time_heading.get_text())
    for tr in soup.select('table tr'):
        num=tr.select_one('td.num');place=tr.select_one('td.place');horse=tr.select_one('td.horse')
        if not num or not place or not horse:continue
        nr=int(num.get_text(strip=True));rank=place.get_text(strip=True);name=re.sub(r'\s+','',horse.get_text())
        def txt(cls):x=tr.select_one('td.'+cls);return x.get_text(' ',strip=True) if x else None
        state='finished' if rank.isdigit() else 'withdrawn' if '取消' in rank else 'excluded' if '除外' in rank else 'did_not_finish' if '中止' in rank else 'disqualified' if '失格' in rank else 'unknown'
        row=dict(number=nr,name=name,finish=int(rank) if rank.isdigit() else None,runner_status=state,official_status_text=rank,time=txt('time'),margin=txt('margin'),last_3f=None if is_average_1f else txt('f_time'),final_popularity=txt('pop'),final_win_odds=None,**({'average_1f':txt('f_time')} if is_average_1f else {}))
        if forecast.get('surface') in ('turf','dirt','hurdle'):
            frame=tr.select_one('td.waku img');frame_match=re.search(r'枠([1-8])',frame.get('alt','') if frame else '')
            rider=tr.select_one('td.jockey a')
            row.update(frame=int(frame_match[1]) if frame_match else None,jockey=rider.get_text(' ',strip=True) if rider else None,
                       corners=[int(li.get_text(strip=True)) for li in tr.select('td.corner li') if li.get_text(strip=True).isdigit()])
        rows.append(row)
    known={h['number']:re.sub(r'\s+','',h['name']) for h in forecast['horses']};seen=set()
    for row in rows:
        if row['number'] not in known or row['name']!=known[row['number']] or row['number'] in seen:raise ValueError('Result horse identity mismatch')
        seen.add(row['number'])
    payouts=[];refund=soup.select_one('.refund_unit')
    if refund:
        for li in refund.select('li'):
            kind=next((KINDS[c] for c in li.get('class',[]) if c in KINDS),None)
            if not kind:continue
            for line in li.select('.line'):
                num=line.select_one('.num');yen=line.select_one('.yen')
                if not num or not yen:continue
                amount=re.sub(r'\D','',yen.get_text());numbers=[int(x) for x in re.findall(r'\d+',num.get_text())]
                if not amount or not numbers:continue
                if kind not in ['exacta','trifecta']:numbers.sort()
                payouts.append(dict(kind=kind,number_type='bracket' if kind=='bracket_quinella' else 'horse',numbers=numbers,yen_per_100=int(amount),popularity=None))
    present={p['kind'] for p in payouts};statuses={kind:'confirmed' if kind in present else 'pending' for kind in PAYOUT_KINDS}
    # A blank box is not proof that a bet was not sold. Use an explicit official
    # notice or a separately verified sale-start field size, never post-cancel count.
    for li in soup.select('.refund_unit li'):
        kind=next((KINDS[c] for c in li.get('class',[]) if c in KINDS),None)
        if kind and kind not in present and any(t in li.get_text() for t in ['発売なし','発売せず','発売しません','発売されません']):statuses[kind]='not_offered'
    at_sale=forecast.get('field_size_at_sale_start')
    if at_sale is not None and at_sale<=8 and 'bracket_quinella' not in present:statuses['bracket_quinella']='not_offered'
    required=set(PAYOUT_KINDS)-{'bracket_quinella'}
    if len(known)>8 or (at_sale is not None and at_sale>=9):required.add('bracket_quinella')
    complete=seen==set(known);paid=all(statuses[k] in ['confirmed','not_offered'] for k in required)
    return dict(race_uid=forecast['race_uid'],race_no=forecast['race_no'],start_at=forecast['start_at'],status='confirmed' if complete and paid else 'partial' if rows else 'pending',official_confirmed=bool(complete and paid),source=source,source_checked_at=source['retrieved_at'],rows_complete=complete,rows=rows,payouts=payouts,payouts_status=statuses,refunds=[],refund_status='unconfirmed' if any(r['runner_status'] in ['withdrawn','excluded'] for r in rows) else 'no_runner_refund_indication',refresh_error=None)
def initial(r):return dict(race_uid=r['race_uid'],race_no=r['race_no'],start_at=r['start_at'],status='not_started',official_confirmed=False,source=None,source_checked_at=None,rows_complete=False,rows=[],payouts=[],payouts_status={},refunds=[],refund_status='unconfirmed',refresh_error=None)
def update(config,recheck=False):
    forecast=ROOT/config['forecast'];text=forecast.read_text(encoding='utf-8-sig').replace('\r\n','\n');d=json.loads(text);digest=sha256(text.encode()).hexdigest();assert d['authority']=='jra' and d['date_jst']==config['date']
    stamp=now();datasets={};changed=[];wanted=[]
    schedule=d['races']+[r for r in d.get('excluded_races',[]) if r.get('card_only')]
    for v in d['venues']:
        key=v['venue_key'];rs=sorted((r for r in schedule if r['venue_key']==key),key=lambda r:r['race_no']);path=ROOT/'data/results/jra'/d['date_jst']/d['forecast_version']/(key+'.json')
        data=json.loads(path.read_text(encoding='utf-8')) if path.exists() else dict(schema_version='kba.results/1',authority='jra',date_jst=d['date_jst'],venue_key=key,forecast_ref=dict(file=config['forecast'],version=d['forecast_version'],sha256=digest,hash_method='utf8-no-bom-lf-sha256'),updated_at=stamp,last_poll_at=None,published_at=None,races=[initial(r) for r in rs])
        if data['forecast_ref']['sha256']!=digest:raise ValueError('Frozen forecast changed')
        for rr in data['races']:
            if rr['status']=='not_started' and datetime.fromisoformat(rr['start_at'])<=datetime.now(JST):rr['status']='pending'
            if datetime.fromisoformat(rr['start_at'])<=datetime.now(JST) and (recheck or rr['status'] not in ['confirmed','cancelled']):wanted.append((key,rr['race_no']))
        datasets[key]=(path,data)
    menu=None;menu_error=None
    if wanted:
        try:menu,_=raw_fetch('accessS.html',config['result_menu_cname'],d['date_jst'],'menu')
        except Exception as e:menu_error=str(e)
    urls={}
    if menu:
        date=d['date_jst'].replace('-','')
        for token in tokens(menu):
            m=re.search(r'^pw01srl\d{2}('+VENUE_CODES+r')\d{8}'+date+r'/',token)
            if not m:continue
            key=VENUES[m[1]][0]
            if not any(k==key for k,n in wanted):continue
            try:
                page,_=raw_fetch('accessS.html',token,d['date_jst'],key+'_menu')
                for t in tokens(page):
                    mm=re.search(r'^pw01sde\d{2}('+VENUE_CODES+r')\d{8}(\d{2})'+date+r'/',t)
                    if mm:urls[(VENUES[mm[1]][0],int(mm[2]))]=t
            except Exception as e:menu_error=str(e)
    for key,no in wanted:
        path,data=datasets[key];i=next(i for i,r in enumerate(data['races']) if r['race_no']==no);old=data['races'][i]
        if (key,no) not in urls:
            if menu_error:old['refresh_error']=dict(at=stamp,reason=menu_error)
            continue
        try:
            s,src=raw_fetch('accessS.html',urls[key,no],d['date_jst'],key);r=next(r for r in schedule if r['venue_key']==key and r['race_no']==no);fresh=parse(s,r,src)
            if old['official_confirmed'] and not fresh['official_confirmed']:old['refresh_error']=dict(at=stamp,reason='New response incomplete; confirmed result retained')
            else:data['races'][i]=fresh
        except Exception as e:old['refresh_error']=dict(at=stamp,reason=str(e))
    if d.get('presentation',{}).get('live_trends'):
        from jra_axis_review import forecast_model
        from jra_live_market import update_market
        model=forecast_model(ROOT,d)
        for key,(path,data) in datasets.items():
            update_market(data,[r for r in d['races'] if r['venue_key']==key],raw_fetch,stamp,d['date_jst'],simulation_model=model)
    for key,(path,data) in datasets.items():
        before=json.loads(path.read_text(encoding='utf-8')) if path.exists() else None
        data['last_poll_at']=stamp
        if not before or before['races']!=data['races'] or before.get('market')!=data.get('market'):data['updated_at']=stamp;atomic(path,data);changed.append(path.relative_to(ROOT).as_posix())
    if changed:render_day_snapshot(config['forecast'])
    return all(all(r['status'] in ['confirmed','cancelled'] for r in data['races']) for _,data in datasets.values()),changed
def git(*args,check=True):
    p=subprocess.run(['git',*args],cwd=ROOT,timeout=45,text=True,capture_output=True)
    if check and p.returncode:raise RuntimeError('git '+args[0]+': '+p.stderr.strip()[:400])
    return p
def publish(config):
    allowed=['data/results/jra/'+config['date'],'data/results/sources/jra/'+config['date'],str(Path(config['forecast']).with_suffix('.html')).replace('\\','/')]
    for name in ['rebase-merge','rebase-apply','MERGE_HEAD']:
        value=git('rev-parse','--git-path',name).stdout.strip()
        if (ROOT/value).exists():raise RuntimeError('Existing merge/rebase; publication held')
    staged=git('diff','--cached','--name-only').stdout.splitlines()
    if any(not any(p==a or p.startswith(a+'/') for a in allowed) for p in staged):raise RuntimeError('Unrelated staged changes; publication held')
    existing=[p for p in allowed if (ROOT/p).exists()]
    git('add','--',*existing)
    if git('diff','--cached','--quiet',check=False).returncode==1:git('commit','-m','Update official JRA results '+config['date'])
    # Retry already queued commits as well as fresh differences.
    for i in range(3):
        try:git('pull','--rebase','origin','main');git('push','origin','HEAD:main');return
        except Exception:
            # Abort only the rebase attempted here, preserving our queued commit.
            if any((ROOT/git('rev-parse','--git-path',n).stdout.strip()).exists() for n in ['rebase-merge','rebase-apply']):git('rebase','--abort')
            if i==2:raise
            time.sleep(3+i*5)
def meeting_active(config,at=None):
    at=at or datetime.now(JST)
    until=datetime.fromisoformat(config['active_until'])
    if until.tzinfo is None or until.astimezone(JST).date().isoformat()!=config['date']:
        raise ValueError('Meeting deadline must match the configured JST date')
    return at.astimezone(JST).date().isoformat()==config['date'] and at<until

def load_config(args):
    return json.loads((ROOT/args.config).read_text(encoding='utf-8'))

def state_path(args,config):
    return ROOT/(getattr(args,'state_file',None) or config['state_file'])

def run(args):
    config=load_config(args);state=state_path(args,config);until=datetime.fromisoformat(config['active_until'])
    budget=getattr(args,'max_runtime_minutes',None)
    stop_run=time.monotonic()+budget*60 if budget else float('inf')
    while meeting_active(config) and time.monotonic()<stop_run:
        try:
            complete,changed=update(config,args.recheck)
            if args.publish:publish(config)
            atomic(state,dict(at=now(),state='complete' if complete else 'waiting_or_collecting',pid=os.getpid(),last_cycle_ok=True,changed=changed,stop_at=config['active_until']))
            print(now(),'complete',complete,'changed',len(changed),flush=True)
            if complete or args.once:return
            time.sleep(max(0,min(120,(until-datetime.now(JST)).total_seconds(),stop_run-time.monotonic())))
        except Exception as e:
            atomic(state,dict(at=now(),state='retrying',pid=os.getpid(),error=str(e),stop_at=config['active_until']));print(now(),str(e),flush=True)
            if args.once:raise
            time.sleep(max(0,min(15,stop_run-time.monotonic())))
    atomic(state,dict(at=now(),state='handoff_due' if meeting_active(config) else 'stopped_outside_meeting',pid=os.getpid(),stop_at=config['active_until']))

def saved_complete(config):
    text=(ROOT/config['forecast']).read_text(encoding='utf-8-sig').replace('\r\n','\n')
    d=json.loads(text);digest=sha256(text.encode()).hexdigest()
    for v in d['venues']:
        path=ROOT/'data/results/jra'/config['date']/d['forecast_version']/(v['venue_key']+'.json')
        if not path.exists():return False
        data=json.loads(path.read_text(encoding='utf-8'))
        expected={r['race_no'] for r in d['races'] if r['venue_key']==v['venue_key']}
        if data['forecast_ref']['sha256']!=digest or data['forecast_ref']['version']!=d['forecast_version']:
            return False
        if {r['race_no'] for r in data['races']}!=expected or not all(r['status'] in ['confirmed','cancelled'] for r in data['races']):
            return False
    return True

def supervise(args):
    """Keep a failed local child running only within the configured meeting."""
    while True:
        config=load_config(args)
        if not meeting_active(config):return
        command=[sys.executable,'-u','-X','utf8',str(Path(__file__).resolve()),'--config',args.config,'--worker']
        for flag in ['publish','recheck']:
            if getattr(args,flag):command.append('--'+flag)
        if args.state_file:command+=['--state-file',args.state_file]
        remaining=(datetime.fromisoformat(config['active_until'])-datetime.now(JST)).total_seconds()
        try:
            child=subprocess.run(command,cwd=ROOT,timeout=max(1,remaining)+30)
            # A clean exit is only final when collection has actually completed.
            if child.returncode==0 and saved_complete(config):return
            reason='Worker exited with code '+str(child.returncode)
        except (subprocess.TimeoutExpired,OSError) as error:
            reason=str(error)
        config=load_config(args)
        if not meeting_active(config):return
        atomic(state_path(args,config),dict(at=now(),state='restarting',supervisor_pid=os.getpid(),reason=reason,stop_at=config['active_until']))
        print(now(),reason,'restarting within meeting window',flush=True)
        time.sleep(min(15,max(0,(datetime.fromisoformat(config['active_until'])-datetime.now(JST)).total_seconds())))
@contextmanager
def lock():
    # Local collection only. Byte-range lock is automatically released on process exit.
    p=ROOT/'.git/kba-jra-results.lock';f=p.open('a+b');f.seek(0);f.write(b'1');f.flush();f.seek(0)
    try:
        if os.name=='nt':
            import msvcrt;msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl;fcntl.flock(f.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield
    finally:f.close()
def main():
    ap=ArgumentParser();ap.add_argument('--config',default='data/results/jra-targets.json');mode=ap.add_mutually_exclusive_group();mode.add_argument('--once',action='store_true');mode.add_argument('--supervise',action='store_true');ap.add_argument('--publish',action='store_true');ap.add_argument('--recheck',action='store_true');ap.add_argument('--state-file');ap.add_argument('--max-runtime-minutes',type=int,help='Stop between cycles before hosted runner timeout');ap.add_argument('--worker',action='store_true',help=SUPPRESS);args=ap.parse_args()
    if args.max_runtime_minutes is not None and args.max_runtime_minutes<=0:ap.error('--max-runtime-minutes must be positive')
    if args.worker:run(args)
    else:
        with lock():
            if args.supervise:supervise(args)
            else:run(args)

if __name__=='__main__':main()
