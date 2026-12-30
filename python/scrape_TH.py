#!/usr/bin/env python
import json
import sys
import requests
import warnings
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
warnings.filterwarnings("ignore", category=urllib3.exceptions.InsecureRequestWarning)

output = {}
api_url = "https://politigraph.wevis.info/graphql"

# The 30 most recently proposed bills
query = """
{
  bills(limit: 30, sort: [{proposal_date: DESC}]) {
    id
    title
    status
    proposal_date
    lis_ids
  }
}
"""

try:
    response = requests.post(api_url, json={'query': query}, timeout=30, verify=False)
    data = response.json()
except (requests.RequestException, ValueError) as e:
    sys.stderr.write(f"Error: {api_url}: {e}\n")
    sys.exit(1)
if response.status_code != 200 or data.get('errors'):
    sys.stderr.write(f"Error: {api_url}: HTTP {response.status_code} {data.get('errors')}\n")
    sys.exit(1)

for bill in (data.get('data') or {}).get('bills') or []:
    title_raw = (bill.get('title') or '').strip()
    title_clean = title_raw.replace("พ.ศ. ....", "").strip()

    lis_ids = bill.get('lis_ids') or []
    status = bill.get('status', 'N/A')
    proposal_date = bill.get('proposal_date', 'N/A')

    # Official Parliament Section 77 URL
    official_url = f"https://www.parliament.go.th/section77/survey_detail.php?id={lis_ids[0]}" if lis_ids else ""

    display_title = title_clean
    if len(display_title) > 70:
        display_title = display_title[:67] + "..."

    desc = f"{title_raw}\n\n"
    desc += f"Status: {status}\n"
    desc += f"Proposed date: {proposal_date}\n"
    if official_url:
        desc += f"Source: {official_url}"

    if display_title:
        output[display_title] = desc

print(json.dumps(output, ensure_ascii=False))
