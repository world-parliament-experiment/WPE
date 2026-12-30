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

import json

# ... (keep existing imports and setup)

output = {}

# Read the XML file
url = 'https://www.parl.ca/legisinfo/en/bills/xml'
xml = requests.get(url, verify=False)
soup = BeautifulSoup(xml.content, features='xml')
bills = soup.find_all("Bill")
def text(bill, tag):
    el = bill.find(tag)
    return el.getText().strip() if el is not None else ''

for bill in bills:
    title = text(bill, "ShortTitleEn")
    desc = text(bill, "LongTitleEn")
    session = text(bill, "ParliamentNumber") + "-" + text(bill, "SessionNumber")
    code = text(bill, "NumberCode").lower()

    link = "https://www.parl.ca/legisinfo/en/bill/"+session+"/"+code

    if not title:
        title = desc
    desc = desc + "\n" + link 
    output[title] = desc

print(json.dumps(output))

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