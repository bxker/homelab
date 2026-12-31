"""Check that every route is on the home domain, with the home domain's certificate.

usage: python3 .github/scripts/check-hosts.py <render dir>   (run from the repo root; needs PyYAML)

The render dir is what render-charts.sh wrote. Every host in an Ingress or a Traefik IngressRoute
must be `domain` in home-domain/values.yaml or one name under it, which is what its certificate
covers, and may not bring its own certificate. Tailscale's Ingresses have their own names. Apps
that keep the domain in their own `domain` value must have the same one.

The start page (workloads/homepage) must have a tile for every one of those addresses but the
sign-in's own and its own, and no tile for an address on the domain that nothing serves.
"""
import pathlib
import re
import sys
import urllib.parse

import yaml

RENDER = pathlib.Path(sys.argv[1])
APPS = pathlib.Path("kubernetes/apps")
DOMAIN = yaml.safe_load((APPS / "infrastructure/home-domain/values.yaml").read_text())["domain"]
ROUTE = re.compile(r"^kind: (Ingress|IngressRoute)\s*$", re.M)

errors, seen = [], {}
for values in sorted(APPS.glob("*/*/values.yaml")):
    domain = (yaml.safe_load(values.read_text()) or {}).get("domain", DOMAIN)
    if domain != DOMAIN:
        errors.append(f"{values}: domain is {domain}, not {DOMAIN}")

for f in sorted(RENDER.glob("*.yaml")):
    if f.is_symlink():
        continue
    for text in re.split(r"^---.*$", f.read_text(), flags=re.M):
        if not ROUTE.search(text):
            continue
        d = yaml.safe_load(text)
        spec, where = d["spec"], f"{f.stem}: {d['kind']} {d['metadata']['name']}"
        if d["kind"] == "Ingress":
            if spec.get("ingressClassName") == "tailscale":
                continue
            hosts = [r.get("host", "") for r in spec.get("rules", [])]
            own = [t["secretName"] for t in spec.get("tls", []) if t.get("secretName")]
        else:
            hosts = [h for r in spec["routes"] for h in re.findall(r"Host\(`([^`]*)`\)", r["match"]) or [""]]
            own = [spec["tls"]["secretName"]] if (spec.get("tls") or {}).get("secretName") else []
        for host in hosts:
            if re.fullmatch(rf"([a-z0-9-]+\.)?{re.escape(DOMAIN)}", host):
                seen.setdefault(host, where)
            else:
                errors.append(f"{where}: host {host or '(any)'} isn't a name under {DOMAIN}")
        for secret in own:
            errors.append(f"{where}: brings its own certificate {secret}")

# The start page's tiles, from its rendered ConfigMap
NOT_TILES = {f"auth.{DOMAIN}", f"login.{DOMAIN}"}
page = [d for d in yaml.safe_load_all((RENDER / "homepage.yaml").read_text()) if d]
door = next(d for d in page if d["kind"] == "Ingress")["spec"]["rules"][0]["host"]
config = next(d for d in page if d["kind"] == "ConfigMap" and d["metadata"]["name"] == "homepage")
tiles = {}
for group in yaml.safe_load(config["data"]["services.yaml"]):
    for name, items in group.items():
        for item in items:
            for tile, settings in item.items():
                tiles.setdefault(urllib.parse.urlsplit(settings.get("href", "")).hostname or "", []).append(f"{name}/{tile}")
for host, where in sorted(seen.items()):
    if host not in NOT_TILES | {door} and host not in tiles:
        errors.append(f"{where}: {host} has no tile on the start page (workloads/homepage/values.yaml)")
for host, names in sorted(tiles.items()):
    if (host == DOMAIN or host.endswith("." + DOMAIN)) and host not in seen:
        errors.append(f"start page: tile {', '.join(names)} opens {host}, which no route serves")

for host, where in sorted(seen.items()):
    print(f"{host:32} {where}")
if not seen:
    errors.append(f"no routes found in {RENDER}")
for e in errors:
    print(f"::error::{e}")
print("RESULT:", "FAIL" if errors else "PASS")
sys.exit(1 if errors else 0)
