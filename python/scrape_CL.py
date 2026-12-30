#!/usr/bin/env python3
# Chile: government bills (mensajes) submitted in the last DAYS days, from the Chamber of
# Deputies' open data web service. The former source (camara.cl "leyes promulgadas") is behind
# a Cloudflare captcha, and Ley Chile (BCN) requires an API key.
import datetime
import json
import sys
import requests
from bs4 import BeautifulSoup

DAYS = 90
API = "https://opendata.camara.cl/camaradiputados/WServices/WSLegislativo.asmx/retornarMensajesXAnno"
HEADERS = {"User-Agent": "WPE-scraper/1.0 (+https://world-parliament.org)"}

today = datetime.datetime.now()
cutoff = (today - datetime.timedelta(days=DAYS)).strftime("%Y-%m-%d")

bills = []
try:
    # The previous year too, so that early in January the last weeks of December are covered.
    for year in sorted({today.year, int(cutoff[:4])}):
        response = requests.get(API, params={"prmAnno": year}, headers=HEADERS, timeout=60)
        response.raise_for_status()
        bills += BeautifulSoup(response.content, features="xml").find_all("ProyectoLey")
except requests.RequestException as e:
    sys.stderr.write(f"Error: {e}\n")
    sys.exit(1)


def text(bill, tag):
    element = bill.find(tag)
    return element.get_text(strip=True) if element is not None else ""


output = {}
for bill in bills:
    date = text(bill, "FechaIngreso")[:10]
    title = text(bill, "Nombre")
    if date < cutoff or not title:
        continue
    boletin = text(bill, "NumeroBoletin")
    link = f"https://www.camara.cl/legislacion/ProyectosDeLey/ficha.aspx?prmID={text(bill, 'Id')}&prmBOLETIN={boletin}"
    origin = text(bill, "CamaraOrigen")
    output[title[:250]] = f"{title}\nBoletín {boletin}, ingreso {date}, {origin}\n{link}"

print(json.dumps(output, ensure_ascii=False))
