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
#import numpy as np

# Ignore SSL certificate errors
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

refs = []
output = []

import datetime
today = datetime.datetime.now()
# Only votes from the last DAYS days; older ones were imported by earlier runs.
DAYS = 90
cutoff = today - datetime.timedelta(days=DAYS)
# Any vote id known to exist; the newest id is searched upwards from here.
ANCHOR = 950
MONTHS = {'Januar': 1, 'Februar': 2, 'März': 3, 'April': 4, 'Mai': 5, 'Juni': 6, 'Juli': 7,
          'August': 8, 'September': 9, 'Oktober': 10, 'November': 11, 'Dezember': 12}

def fetch(id):
    """The vote's article element, or None if the id does not exist (the page then has no article)."""
    req = urllib.request.Request('https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id='+str(id))
    req.add_header('User-agent', 'Mozilla/5.0 (Linux i686)')
    try:
        html = urllib.request.urlopen(req, context=ctx, timeout=60).read()
    except (urllib.error.URLError, TimeoutError):
        return None
    soup = BeautifulSoup(html, 'html.parser')
    return soup.find("article", {'class': 'bt-artikel col-xs-12 bt-standard-content'})

def vote_date(text):
    """'18. Dezember 2026' -> datetime, or None."""
    try:
        day, month, year = text.replace('.', ' ').split()
        return datetime.datetime(int(year), MONTHS[month], int(day))
    except (ValueError, KeyError):
        return None

# Find the newest vote id: double the step while ids exist, then bisect.
lo, step = ANCHOR, 16
while fetch(lo + step) is not None:
    lo += step
    step *= 2
hi = lo + step
while hi - lo > 1:
    mid = (lo + hi) // 2
    if fetch(mid) is not None:
        lo = mid
    else:
        hi = mid
# Ids can have small gaps; make sure there is nothing just above.
newest = lo
for id in range(lo + 1, lo + 6):
    if fetch(id) is not None:
        newest = id

# Walk backwards until the votes are older than the cutoff.
start = newest
misses = 0
while start > 0 and misses < 5:
    section = fetch(start)
    start -= 1
    if section is None:
        misses += 1
        continue
    misses = 0

    topic = section.getText().strip()
    topic = topic.split("\n")
    topic = [t.strip() for t in topic if t.strip() != ""]
    date = vote_date(topic[0])
    if date is not None and date < cutoff:
        break
    title = topic[1].replace(u'\xa0', u' ')
    desc = topic[2] + " \n" + topic[0]

    for links in section.findAll('a'):
        href = links.get('href')
        desc = desc + "\n" + href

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