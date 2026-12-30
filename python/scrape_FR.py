#!/usr/bin/env python
import json
import requests
import urllib3
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
import datetime
import ssl
from bs4 import BeautifulSoup

# Ignore SSL certificate errors
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

output = {}

today = datetime.datetime.now()
three_months_ago = today - datetime.timedelta(days=90)

# Assemblée Nationale RSS feed for parliamentary documents
url = "http://www2.assemblee-nationale.fr/feeds/detail/documents-parlementaires"

header = {
    "User-Agent": "Mozilla/5.0"
}

import sys

try:
    response = requests.get(url, headers=header, timeout=15, verify=False)
except requests.RequestException as e:
    sys.stderr.write(f"Error: {url}: {e}\n")
    sys.exit(1)

soup = BeautifulSoup(response.content, features="xml")
if response.status_code != 200 or soup.find("channel") is None:
    # e.g. the site's "Site en cours de maintenance" page instead of the RSS feed
    sys.stderr.write(f"Error: no RSS feed at {url} (HTTP {response.status_code})\n")
    sys.exit(1)

for item in soup.find_all("item"):
    pub_date_str = item.find("pubDate").text if item.find("pubDate") else ""
    if not pub_date_str:
        continue

    try:
        # Format: Tue, 03 Mar 2026 00:00:00 +0000
        # We only need the date part
        date_clean = " ".join(pub_date_str.split()[1:4])
        item_date = datetime.datetime.strptime(date_clean, "%d %b %Y")
    except ValueError:
        continue

    if item_date >= three_months_ago:
        title_raw = item.find("title").text if item.find("title") else ""
        if not title_raw:
            continue

        # France format is often: "N° 2548 - Proposition de loi de M. ..."
        # We can use the whole title as it is quite descriptive
        title = title_raw.strip()

        # Truncate if too long
        if len(title) > 250:
            title = title[:247] + "..."

        link = item.find("link").text if item.find("link") else ""
        desc = f"{title}\nSource: {link}"

        output[title] = desc

print(json.dumps(output))
