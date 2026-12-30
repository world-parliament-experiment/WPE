#!/usr/bin/env python3
# UN Human Rights Council resolutions (A/HRC/RES/...), newest first, from the UN Digital
# Library's MARC-XML export. ohchr.org itself is behind a Cloudflare challenge now.
import json
import re
import sys
import requests
from bs4 import BeautifulSoup

URL = "https://digitallibrary.un.org/search"
PARAMS = {
    "ln": "en",
    "p": "191__a:A/HRC/RES/*",
    "c": "Resolutions and Decisions",
    "sf": "year",
    "so": "d",
    "rg": 100,  # about the last two or three sessions; the importer skips titles it already has
    "of": "xm",
}
HEADERS = {"User-Agent": "WPE-scraper/1.0 (+https://world-parliament.org)"}


def subfield(record, tag, code):
    for field in record.find_all("datafield", {"tag": tag}):
        sub = field.find("subfield", {"code": code})
        if sub is not None:
            return sub.get_text(strip=True)
    return ""


try:
    response = requests.get(URL, params=PARAMS, headers=HEADERS, timeout=60)
    response.raise_for_status()
except requests.RequestException as e:
    sys.stderr.write(f"Error: {e}\n")
    sys.exit(1)

soup = BeautifulSoup(response.content, features="xml")
if soup.find("collection") is None:
    sys.stderr.write(f"Error: no MARC-XML collection at {response.url}\n")
    sys.exit(1)

output = {}
for record in soup.find_all("record"):
    symbol = subfield(record, "191", "a")
    title = subfield(record, "245", "a").rstrip(" :/").strip()
    # 245$b is "resolution /" or a subtitle followed by it ("a global call for ... : resolution /")
    subtitle = re.sub(r"\s*:?\s*resolution\s*/?\s*$", "", subfield(record, "245", "b")).strip(" :/")
    if subtitle:
        title = f"{title}: {subtitle}"
    if not symbol.startswith("A/HRC/RES/") or not title:
        continue
    record_id = record.find("controlfield", {"tag": "001"})
    link = f"https://digitallibrary.un.org/record/{record_id.get_text(strip=True)}" if record_id else ""
    adopted = subfield(record, "996", "a") or subfield(record, "992", "a")

    full_title = f"{symbol} - {title}"[:255]
    output[full_title] = f"{title}\nAdopted: {adopted}\nSource: {link}"

print(json.dumps(output, ensure_ascii=False))
