#!/usr/bin/env python
# Danish Folketing: bills (lovforslag) of the current session, from the official
# open data API (https://oda.ft.dk). The www.ft.dk pages themselves are behind a
# Cloudflare challenge and cannot be scraped any more.

import datetime
import json
import sys
import requests

API = "https://oda.ft.dk/api"
HEADERS = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}
BILL = 3  # Sagstype "Lovforslag"


def get(path, params):
    params = {**params, "$format": "json"}
    response = requests.get(f"{API}/{path}", params=params, headers=HEADERS, timeout=60)
    response.raise_for_status()
    return response.json()


def current_session():
    """The session (samling) running today, e.g. {'id': 168, 'kode': '20261', ...}.
    After a general election a session is split into a 1st and 2nd samling (20251, 20252)."""
    now = datetime.datetime.now().isoformat()
    periods = get("Periode", {"$filter": "type eq 'samling'", "$orderby": "id desc", "$top": 5})["value"]
    for p in periods:
        if p["startdato"] <= now <= (p["slutdato"] or "9999"):
            return p
    return periods[0]


try:
    session = current_session()
    bills = []
    skip = 0
    while True:
        page = get("Sag", {
            "$filter": f"typeid eq {BILL} and periodeid eq {session['id']}",
            "$orderby": "id",
            "$top": 100,
            "$skip": skip,
        })["value"]
        bills += page
        if len(page) < 100:
            break
        skip += 100
except requests.RequestException as e:
    sys.stderr.write(f"Error: {e}\n")
    sys.exit(1)

output = {}
for bill in bills:
    number = (bill.get("nummer") or "").strip()
    short = (bill.get("titelkort") or bill.get("titel") or "").strip()
    if not number or not short:
        continue
    slug = number.lower().replace(" ", "")
    link = f"https://www.ft.dk/samling/{session['kode']}/lovforslag/{slug}/index.htm"
    output[f"{number}: {short}"] = f"{(bill.get('titel') or short).strip()}\n{link}"

print(json.dumps(output, ensure_ascii=False))
