#!/usr/bin/env python3
"""Aggregate BotInfo timetable metrics on the server, no user identifiers emitted."""
import datetime as dt
import gzip
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path("/var/lib/botinfo-schedule")
LOGROOT = Path("/var/log/nginx")
TZ = dt.timezone(dt.timedelta(hours=5))
STAMP = re.compile(rb"\[(\d\d/[A-Za-z]{3}/\d{4}:\d\d:\d\d:\d\d [+-]\d{4})\]")
REQUEST = re.compile(rb'\] "GET /api/schedule/week(?:\?[^ ]*)? HTTP/[^" ]+" 200(?: |$)')
HASH = re.compile(r"[a-f0-9]{32}")
SQL = """START TRANSACTION READ ONLY;
SELECT COUNT(*) FROM (
 SELECT user_id FROM timetable.user_groups WHERE group_oid > 0
 UNION SELECT user_id FROM timetable.user_saved_groups WHERE group_oid > 0
 UNION SELECT user_id FROM timetable.user_lecturers WHERE lecturer_oid > 0
 UNION SELECT user_id FROM timetable.user_saved_lecturers WHERE lecturer_oid > 0
 UNION SELECT user_id FROM timetable.user_auditoriums WHERE auditorium_oid > 0
) saved;
COMMIT;"""

def nginx_counts(days):
    earliest = None
    latest = None
    counts = dict.fromkeys(days, 0)
    for path in LOGROOT.glob("access.log*"):
        if not re.fullmatch(r"access\.log(?:\.\d+(?:\.gz)?)?", path.name):
            continue
        op = gzip.open if path.suffix == ".gz" else open
        try:
            last = None
            with op(path, "rb") as f:
                for line in f:
                    if last is None or REQUEST.search(line):
                        match = STAMP.search(line)
                        if not match:
                            continue
                        day = dt.datetime.strptime(match[1].decode("ascii"), "%d/%b/%Y:%H:%M:%S %z").astimezone(TZ).date()
                        if last is None and (earliest is None or day < earliest):
                            earliest = day
                        last = day
                        if REQUEST.search(line) and day in counts:
                            counts[day] += 1
            if last is not None and (latest is None or last > latest):
                latest = last
        except FileNotFoundError:
            continue  # log rotated while we were reading
    return {d: counts[d] if earliest and latest and earliest <= d <= latest else None for d in days}

def active(days):
    try:
        start = dt.datetime.fromisoformat((ROOT/"started-at").read_text().strip()).astimezone(TZ).date()
    except (OSError, ValueError):
        return None, dict.fromkeys(days)
    result = {}
    for d in days:
        if d < start:
            result[d] = None
            continue
        f = ROOT/"usage"/(d.isoformat()+".log")
        try:
            result[d] = {x for x in f.read_text().splitlines() if HASH.fullmatch(x)}
        except FileNotFoundError:
            result[d] = set()
    return start, result

def main():
    now=dt.datetime.now(TZ)
    days=[now.date()-dt.timedelta(days=i) for i in range(29,-1,-1)]
    requests=nginx_counts(days)
    start, users=active(days)
    ac={}
    for span in (7,30):
        valid=[x for x in (users[d] for d in days[-span:]) if x is not None]
        ac[str(span)]={"days":len(valid),"users":len(set().union(*valid)) if valid else None}
    saved=int(subprocess.check_output(["mysql","--batch","--skip-column-names","-e",SQL],text=True,timeout=10).strip())
    weekly=[requests[d] for d in days[-7:] if requests[d] is not None]
    data={"updatedAt":now.isoformat(),"trackingFrom":start.isoformat() if start else None,
          "savedUsers":saved,"active":ac,"requests7":sum(weekly) if weekly else None,
          "series":[{"date":d.isoformat(),"requests":requests[d],"active":len(users[d]) if users[d] is not None else None} for d in days]}
    fd,tmp=tempfile.mkstemp(prefix=".stats-",dir=ROOT,text=True)
    try:
        with os.fdopen(fd,"w") as f: json.dump(data,f,separators=(",",":"))
        os.replace(tmp,ROOT/"stats.json")
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
    cutoff=(now.date()-dt.timedelta(days=45)).isoformat()
    for path in (ROOT/"usage").glob("????-??-??.log"):
        if path.stem < cutoff: path.unlink(missing_ok=True)
if __name__=="__main__": main()
