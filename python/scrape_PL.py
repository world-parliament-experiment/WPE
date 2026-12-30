#!/usr/bin/env python
import json
import requests
import datetime
import ssl
import sys
import urllib3

# Suppress InsecureRequestWarning
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

# Ignore SSL certificate errors for stdlib if needed
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

output = {}

today = datetime.datetime.now()
three_months_ago = today - datetime.timedelta(days=90)

header = {
    "accept": "application/json",
    "User-Agent": "Mozilla/5.0"
}

# Current Sejm term (10 since Nov 2023); the next election starts a new term.
term = 10
try:
    terms = requests.get("https://api.sejm.gov.pl/sejm/term", headers=header, timeout=15, verify=False).json()
    term = next((t['num'] for t in terms if t.get('current')), term)
except Exception:
    pass

# The API ignores sorting and lists bills oldest first, so fetch them all and filter by date.
url = f"https://api.sejm.gov.pl/sejm/term{term}/bills"
params = {
    "limit": 5000  # API maximum; a whole term has about 1,500 bills
}

response = requests.get(url, params=params, headers=header, timeout=60, verify=False)
if response.status_code == 200:
    data = response.json()
    # The list is usually chronological by receipt, but we check just in case
    for item in data:
        date_str = item.get('dateOfReceipt', '')
        if not date_str:
            continue
            
        try:
            item_date = datetime.datetime.strptime(date_str, "%Y-%m-%d")
            if item_date >= three_months_ago:
                title = item.get('title', '').strip()
                if not title:
                    continue
                
                # Bill number and status
                bill_nr = item.get('number', '')
                status = item.get('status', '')
                
                # Detailed description
                summary = item.get('description', '')
                
                # Official link to the bill's legislative process
                # Using the bill number or print number
                print_num = item.get('print', '')
                if print_num:
                    link = f"https://www.sejm.gov.pl/Sejm{term}.nsf/PrzebiegProc.xsp?nr={print_num}"
                else:
                    # Fallback to search if print not available yet
                    link = f"https://api.sejm.gov.pl/sejm/term{term}/bills/{item.get('number')}"

                desc = ""
                if summary:
                    desc = f"{summary}\n\n"
                
                desc += f"Status: {status}\nSource: {link}"
                
                # Prefix title with bill reference for clarity
                full_title = f"{bill_nr}: {title}"
                if len(full_title) > 250:
                    full_title = full_title[:247] + "..."
                    
                output[full_title] = desc
        except Exception:
            continue
else:
    sys.stderr.write(f"Error: API returned status code {response.status_code}\n")
    sys.exit(1)

print(json.dumps(output))
