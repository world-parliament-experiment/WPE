#!/usr/bin/env python
# To run this, you can install BeautifulSoup
# https://pypi.python.org/pypi/beautifulsoup4

# Or download the file
# http://www.py4e.com/code3/bs4.zip
# and unzip it in the same directory as this file

import urllib.request
import urllib.parse
import urllib.error
from bs4 import BeautifulSoup
import ssl
import sys
import requests
import urllib3
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
import re
#import numpy as np

# Ignore SSL certificate errors
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

output = []

import datetime
today = datetime.datetime.now()
# Committee reports (betänkanden) from the last DAYS days, newest first. The former filter
# "utskforslag=1&sort=debattdag" returns nothing any more.
DAYS = 90
cutoff = (today - datetime.timedelta(days=DAYS)).strftime('%Y-%m-%d')
url = 'https://data.riksdagen.se/dokumentlista/?doktyp=bet&sort=datum&sortorder=desc&utformat=json&sz=200'
try:
    response = requests.get(url, timeout=60)
    response.raise_for_status()
    documents = response.json()['dokumentlista'].get('dokument') or []
except (requests.RequestException, ValueError, KeyError) as e:
    sys.stderr.write(f"Error: {url}: {e}\n")
    sys.exit(1)

for doc in documents:
    date = doc.get('datum') or ''
    if date < cutoff:
        break
    title = (doc.get('titel') or '').strip()
    if not title:
        continue
    link = 'https:' + doc['dokument_url_html'] if doc.get('dokument_url_html') else ''
    desc = f"{doc.get('rm', '')}:{doc.get('beteckning', '')}\n{link}\n{date}"
    output.append(title)
    output.append(desc)

print(output)

#print(topicno)
#print(status)
#print(url)
#print(uzeit) 
#list_of_contents.remove("\n")
#list_of_contents.remove(" ")


#print(list_of_contents)

#print(topiclist)

#f = open('BT_Tagesordnung.txt', 'w', encoding='utf-8', errors='replace')
#f.write("\n".join(str(item) for item in output))
#f.close

#f = open('BT_Tagesordnung.txt', 'a')
#f.write("\n".join(str(item) for item in url))
#f.close