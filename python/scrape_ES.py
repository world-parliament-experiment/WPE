#!/usr/bin/env python
import json
import re
import sys
import requests
import datetime
import ssl
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

# Ignore SSL certificate errors
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

output = {}

today = datetime.datetime.now()
three_months_ago = today - datetime.timedelta(days=90)

# congreso.es (Akamai) blocks scripts that pretend to be a browser, but lets an honest bot User-Agent through.
header = {
    "User-Agent": "WPE-scraper/1.0 (+https://world-parliament.org)"
}

# Sources and their corresponding CINI filters for Spanish Congress
# 121.CINI. = Proyectos de Ley (Government bills)
# (proposicion+adj2+ley).tipo. = Proposiciones de Ley (Member bills)
# 181.CINI. = Preguntas con respuesta oral
# 184.CINI. = Preguntas con respuesta escrita
sources = [
    {
        "url": "https://www.congreso.es/es/proyectos-de-ley",
        "cini": "121.CINI."
    },
    {
        "url": "https://www.congreso.es/es/proposiciones-de-ley",
        "cini": "(proposicion+adj2+ley).tipo."
    },
    {
        "url": "https://www.congreso.es/es/busqueda-de-iniciativas",
        "cini": "181.CINI."
    },
    {
        "url": "https://www.congreso.es/es/busqueda-de-iniciativas",
        "cini": "184.CINI."
    }
]

def current_legislature():
    """The legislature pre-selected on the Congreso site, e.g. 16 (from Dec 2026; 15 before)."""
    response = requests.get("https://www.congreso.es/es/proyectos-de-ley", headers=header, timeout=30, verify=False)
    response.raise_for_status()
    match = re.search(r'<option[^>]*selected[^>]*value="(\d+)"', response.text)
    if not match:
        raise ValueError("current legislature not found on the page")
    return int(match.group(1))

try:
    current = current_legislature()
except (requests.RequestException, ValueError) as e:
    sys.stderr.write(f"Error: {e}\n")
    sys.exit(1)

# The previous legislature too: a new one starts without initiatives, and the 90-day window drops old items anyway.
legislatures = [str(current), str(current - 1)]
errors = []

ajax_base = "?p_p_id=iniciativas&p_p_lifecycle=2&p_p_state=normal&p_p_mode=view&p_p_resource_id=filtrarListado&p_p_cacheability=cacheLevelPage"

for src, legislature in [(src, leg) for leg in legislatures for src in sources]:
    ajax_url = src["url"] + ajax_base
    payload = {
        "_iniciativas_legislatura": legislature,
        "_iniciativas_estadoTramitacion": "",
        "_iniciativas_faseTramitacion": "",
        "_iniciativas_cini": src["cini"],
        "_iniciativas_tipoLlamada": "T",
        "_iniciativas_paginaActual": "1"
    }
    
    try:
        response = requests.post(ajax_url, data=payload, headers=header, timeout=30, verify=False)
        if response.status_code != 200:
            errors.append(f"{src['cini']} (legislature {legislature}): HTTP {response.status_code}")
        else:
            data = response.json()
            initiatives = data.get('lista_iniciativas', {})
            for key in initiatives:
                item = initiatives[key]
                date_str = item.get('fecha_presentado', '')
                if not date_str:
                    continue
                
                try:
                    # Format: 12/02/2026
                    item_date = datetime.datetime.strptime(date_str, "%d/%m/%Y")
                    if item_date >= three_months_ago:
                        title_raw = item.get('titulo', '').strip()
                        if not title_raw:
                            continue
                        
                        bill_ref = item.get('id_iniciativa', '')
                        legislatura = item.get('legislatura', 'XV')
                        
                        # Author extraction
                        autores_obj = item.get('autores', {})
                        autores_list = []
                        if isinstance(autores_obj, dict):
                            for k in autores_obj:
                                nombre = autores_obj[k].get('nombre', '')
                                if nombre:
                                    autores_list.append(nombre)
                        autor_str = ", ".join(autores_list) if autores_list else "N/A"
                        
                        # Create descriptive title
                        title = f"{bill_ref}: {title_raw}"
                        if len(title) > 250:
                            title = title[:247] + "..."
                        
                        # Target URL exactly as requested:
                        link = f"https://www.congreso.es/es/busqueda-de-iniciativas?p_p_id=iniciativas&p_p_lifecycle=0&p_p_state=normal&p_p_mode=view&_iniciativas_mode=mostrarDetalle&_iniciativas_legislatura={legislatura}&_iniciativas_id={bill_ref}"
                        
                        # Using "Documentation" label as requested
                        desc = f"{title_raw}\n\nAutor: {autor_str}\nFecha: {date_str}\nDocumentation: {link}"
                        output[title] = desc
                except Exception:
                    continue
    except (requests.RequestException, ValueError) as e:
        errors.append(f"{src['cini']} (legislature {legislature}): {e}")

for error in errors:
    sys.stderr.write(f"Error: {error}\n")
if errors and not output:
    sys.exit(1)

print(json.dumps(output, ensure_ascii=False))
