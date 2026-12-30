#!/usr/bin/env python3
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
import datetime

# Ignore SSL certificate errors
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

today = datetime.datetime.now()
output = []

# Previous and current year, so early in January the last resolutions are still covered.
for year in (today.year - 1, today.year):
    req = urllib.request.Request(
        url='https://main.un.org/securitycouncil/en/content/resolutions-adopted-security-council-'+str(year),
        headers={
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
        }
    )
    try:
        html = urllib.request.urlopen(req, context=ctx).read()
    except urllib.error.HTTPError as e:
        if e.getcode() == 404: # page for this year does not exist (yet)
            continue
        raise # if other than 404, raise the error

    soup = BeautifulSoup(html, 'html.parser')

    section = soup.find("table")
    if section is None:
        continue
    trs = section.findAll('tr')

    for tr in trs:
        tds = tr.findAll('td')
        title = []
        contents = []
        for id, td in enumerate(tds):          
                if td.find('a') is not None and id == 0: 
                    contents.append(td.getText().strip())
                    contents.append(td.find('a').get('href'))
                else:
                    contents.append(td.getText().split("\n")[0])
        contents.reverse()

        if len(contents) == 4:
            title = contents[0].replace(u'\xa0', u' ')
            title = title.replace("'", " ")
            title = contents[3] + " - " + title
            desc = contents[0] + " \n" + contents[2] + " \n" + contents[1]
            desc = desc.replace("'", " ")

            output.append(title)
            output.append(desc)

#print(refs)
#list_of_contents.reverse()

#headings = list_of_contents[0::4]
#URL = list_of_contents[2::4]

print(output)
#print(headings)
#print(URL)

#f = open('UNSC.txt', 'w', encoding='utf-8', errors='replace')
#f.write("\n".join(str(item) for item in list_of_contents))
#f.close
