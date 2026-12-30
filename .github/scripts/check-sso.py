"""Runs the rendered Dex and oauth2-proxy, and signs in through them.

usage: python3 .github/scripts/check-sso.py <render dir>   (needs PyYAML and docker)

First with the real settings and made-up secrets: both must start, and Dex must offer GitHub
and Google. Then with Dex's test connector, which signs in kilgore@kilgore.trout without asking:
on the list he must get in, and off it he must not. ArgoCD's own sign-in is tried the same way, and
Grafana's with the real Grafana. No address on the home domain may be left without a sign-in.
Exits 1 on the first surprise.
"""
import base64
import http.client
import http.cookies
import json
import pathlib
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.parse

import yaml



class Loader(yaml.SafeLoader):
    """SafeLoader that reads a bare `=` (used in some CRD enums) as a string, as in check-projects.py."""


Loader.add_constructor("tag:yaml.org,2002:value", lambda loader, node: loader.construct_scalar(node))
load = lambda app: [d for d in yaml.load_all((pathlib.Path(sys.argv[1]) / f"{app}.yaml").read_text(), Loader=Loader) if d]
docs, argocd, monitoring = load("sso"), load("argocd"), load("prometheus-stack")
find = lambda kind, name, among=docs: next(d for d in among if d["kind"] == kind and d["metadata"]["name"] == name)
config = yaml.safe_load(find("ConfigMap", "dex")["data"]["config.yaml"])
container = lambda name: find("Deployment", name)["spec"]["template"]["spec"]["containers"][0]
uid = lambda name: str(find("Deployment", name)["spec"]["template"]["spec"]["securityContext"]["runAsUser"])
ASKED = urllib.parse.urlsplit(find("Middleware", "admins")["spec"]["forwardAuth"]["address"]).netloc
domain = config["issuer"].removeprefix("https://auth.")
SOMEONE = "kilgore@kilgore.trout"
# The sign-in itself, the apps tried below, and two with their own accounts: OpenBao (vault) must open
# without the sign-in, which needs its secrets, and Seafile's (files) sync apps can't pass it.
SIGNS_IN_ITSELF = {"auth", "login", "argocd", "grafana", "vesta", "vault", "files", "passwords"}
COOKIE_KEY = secrets.token_hex(16)   # kept between starts, so an old login is still readable
tmp = pathlib.Path(tempfile.mkdtemp())
tmp.chmod(0o755)


def docker(*args, check=True):
    return subprocess.run(["docker", *args], check=check, capture_output=True, text=True).stdout.strip()


def check(what, good, detail=""):
    print(("PASS " if good else "FAIL ") + what, "" if good else detail, flush=True)
    if not good:
        for name in ("dex", "oauth2-proxy", "grafana"):
            r = subprocess.run(["docker", "logs", "--tail", "30", name], capture_output=True, text=True)
            print(f"--- {name}\n{r.stdout}{r.stderr}")
        sys.exit(1)


def start(connectors, admins):
    for name in ("dex", "oauth2-proxy"):
        docker("rm", "-f", name, check=False)
    (tmp / "config.yaml").write_text(yaml.safe_dump({**config, "connectors": connectors}))
    (tmp / "admins").write_text(admins + "\n")
    made_up = [x for k in ("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "PROXY_CLIENT_SECRET", "ARGOCD_CLIENT_SECRET", "GRAFANA_CLIENT_SECRET", "VESTA_CLIENT_SECRET")
               for x in ("-e", f"{k}=made-up")]
    common = ["run", "-d", "--read-only", "--cap-drop", "ALL", "--network", "sso"]
    dex, proxy = container("dex"), container("oauth2-proxy")
    docker(*common, "--name", "dex", "--network-alias", "dex.sso.svc.cluster.local", "--user", uid("dex"), "-v", f"{tmp}/config.yaml:/etc/dex/cfg/config.yaml:ro", *made_up,
           "--entrypoint", dex["command"][0], dex["image"], *dex["command"][1:])
    docker(*common, "--name", "oauth2-proxy", "--user", uid("oauth2-proxy"), "-v", f"{tmp}/admins:/etc/sso/admins:ro",
           "-e", "OAUTH2_PROXY_CLIENT_SECRET=made-up", "-e", f"OAUTH2_PROXY_COOKIE_SECRET={COOKIE_KEY}",
           proxy["image"], *proxy["args"])
    ip = lambda name: docker("inspect", "-f", "{{.NetworkSettings.Networks.sso.IPAddress}}", name)
    where = {"auth": (ip("dex"), 5556), "login": (ip("oauth2-proxy"), 4180)}
    for host, path in (("auth", "/healthz"), ("login", "/ping")):
        for _ in range(40):
            try:
                if get(where, f"https://{host}.{domain}{path}")[0] == 200:
                    break
            except OSError:
                pass
            time.sleep(0.5)
        else:
            check(f"{host} starts", False, "no answer")
    return where


def get(where, url, jar=None, forwarded=None):
    """One request, sent to the container that Traefik would pick for this name. Returns the status and where to next."""
    return fetch(where, url, jar, forwarded)[:2]


def fetch(where, url, jar=None, forwarded=None):
    """The same, with the page as well."""
    u = urllib.parse.urlsplit(url)
    name = "login" if forwarded else u.hostname.removesuffix("." + domain)
    c = http.client.HTTPConnection(*where[name], timeout=10)
    asked = forwarded or url
    f = urllib.parse.urlsplit(asked)
    # Traefik asks under the Middleware's address, and names the app in X-Forwarded-Host.
    headers = {"Host": ASKED if forwarded else u.hostname, "X-Forwarded-Host": f.hostname, "X-Forwarded-Proto": "https",
               "X-Forwarded-Uri": f.path + ("?" + f.query if f.query else ""), "X-Forwarded-Method": "GET", "X-Forwarded-For": "100.64.0.1"}
    if jar:
        headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in jar.items())
    c.request("GET", "/" if forwarded else u.path + ("?" + u.query if u.query else ""), headers=headers)
    r = c.getresponse()
    page = r.read()
    if jar is not None:
        for line in r.headers.get_all("Set-Cookie") or []:
            for k, m in http.cookies.SimpleCookie(line).items():
                jar[k] = m.value
                if name == "login" and m["domain"].lstrip(".") != domain:
                    check("cookies stay on the home domain", False, line)
    return r.status, urllib.parse.urljoin(url, r.headers.get("Location") or ""), page


def sign_in(where, page=None):
    """What a browser does after opening a page behind the sign-in (Grafana's, unless told another).
    Returns the last status and address, and the cookies."""
    page, jar = page or f"https://grafana.{domain}/dashboards?a=1", {}
    origin = urllib.parse.urljoin(page, "/")
    status, at = get(where, page, jar, forwarded=page)
    check("without a login: off to sign in", status == 302 and at.startswith(f"https://auth.{domain}/auth?"), (status, at))
    for _ in range(10):
        status, to = get(where, at, jar)
        if status not in (302, 303) or to.startswith(origin):
            return status, to, jar
        at = to
    return status, at, jar


def dex_name(user, connector):
    """The `sub` Dex gives someone: both ids as a small protobuf message, in base64."""
    fields = [bytes([tag, len(v)]) + v.encode() for tag, v in ((10, user), (18, connector))]
    return base64.urlsafe_b64encode(b"".join(fields)).rstrip(b"=").decode()


def app_sign_in(where, issuer, client, back, scope):
    """Signs in as an app that uses Dex directly does. Returns the last status and address, and the `sub`."""
    jar = {}
    at = f"{issuer}/auth?" + urllib.parse.urlencode({"client_id": client, "redirect_uri": back, "response_type": "code", "scope": scope})
    for _ in range(10):
        status, to = get(where, at, jar)
        if status not in (302, 303) or to.startswith(back):
            break
        at = to
    code = urllib.parse.parse_qs(urllib.parse.urlsplit(to).query).get("code")
    if not code:
        return status, to, None
    c = http.client.HTTPConnection(*where["auth"], timeout=10)
    c.request("POST", "/token", urllib.parse.urlencode({"grant_type": "authorization_code", "code": code[0], "redirect_uri": back,
              "client_id": client, "client_secret": "made-up"}), {"Content-Type": "application/x-www-form-urlencoded"})
    r = c.getresponse()
    body = json.loads(r.read())
    if r.status != 200:
        return r.status, body, None
    claims = body["id_token"].split(".")[1]
    return r.status, to, json.loads(base64.urlsafe_b64decode(claims + "=" * (-len(claims) % 4)))["sub"]


def argocd_sign_in(where):
    cm = find("ConfigMap", "argocd-cm", argocd)["data"]
    oidc = yaml.safe_load(cm["oidc.config"])
    return app_sign_in(where, oidc["issuer"], oidc["clientID"], cm["url"] + "/auth/callback", " ".join(oidc["requestedScopes"]))


def vesta_sign_in(where, address=None):
    """At its own address, unless told another."""
    vesta = load("vesta")
    pod = find("Deployment", "vesta", vesta)["spec"]["template"]["spec"]
    env = {e["name"]: e.get("value") for e in next(c for c in pod["containers"] if c["name"] == "vesta")["env"]}
    host = find("Ingress", "vesta-door", vesta)["spec"]["rules"][0]["host"]
    check("Vesta: answers to its own address", env["VESTA_HOSTS"] == host, (env["VESTA_HOSTS"], host))
    address = address or f"https://{host}"
    return app_sign_in(where, env["VESTA_OIDC_ISSUER"], env["VESTA_OIDC_CLIENT_ID"], address + "/api/auth/provider/callback", "openid email profile")


def grafana_sign_in(where, owner):
    """Starts Grafana with its own settings, but `owner` in place of the real one, and signs in. Returns what it says of the user."""
    ini = find("ConfigMap", "prometheus-stack-grafana", monitoring)["data"]["grafana.ini"]
    real = dex_name("21208086", "github")
    check("Grafana: only the owner has a role", f"role_attribute_path = sub == '{real}' && 'GrafanaAdmin'\n" in ini and "role_attribute_strict = true\n" in ini, ini)
    (tmp / "grafana.ini").write_text(ini.replace(real, owner))
    pod = find("Deployment", "prometheus-stack-grafana", monitoring)["spec"]["template"]["spec"]
    image = next(c["image"] for c in pod["containers"] if c["name"] == "grafana")
    docker("rm", "-f", "grafana", check=False)
    docker("run", "-d", "--name", "grafana", "--network", "sso", "-v", f"{tmp}/grafana.ini:/etc/grafana/grafana.ini:ro",
           "-e", "GF_AUTH_GENERIC_OAUTH_CLIENT_SECRET=made-up", image)
    where = {**where, "grafana": (docker("inspect", "-f", "{{.NetworkSettings.Networks.sso.IPAddress}}", "grafana"), 3000)}
    home, jar = f"https://grafana.{domain}", {}
    for _ in range(120):
        try:
            if get(where, home + "/api/health")[0] == 200:
                break
        except OSError:
            pass
        time.sleep(0.5)
    else:
        check("grafana starts", False, "no answer")
    at = home + "/login/generic_oauth"
    for _ in range(10):
        status, to = get(where, at, jar)
        if status not in (302, 303) or to in (home + "/", home + "/login"):
            break
        at = to
    status, _, user = fetch(where, home + "/api/user", jar)
    return status, json.loads(user), to


for f in sorted(pathlib.Path(sys.argv[1]).glob("*.yaml")):
    for d in load(f.stem):
        spec, notes = d.get("spec") or {}, d["metadata"].get("annotations") or {}
        if d["kind"] == "Ingress":
            routes = [(r.get("host") or "", notes.get("traefik.ingress.kubernetes.io/router.middlewares") == "sso-admins@kubernetescrd") for r in spec.get("rules", [])]   # Tailscale's have none
        elif d["kind"] == "IngressRoute":
            routes = [(r["match"], [m["name"] for m in r.get("middlewares", [])] == ["admins"]) for r in spec["routes"]]
        else:
            continue
        for host, guarded in routes:
            if domain in host and not any(f"{name}.{domain}" == host for name in SIGNS_IN_ITSELF):
                check(f"{host} is behind the sign-in", guarded, d["metadata"])

docker("network", "rm", "sso", check=False)
docker("network", "create", "--subnet", "10.42.200.0/24", "sso")   # inside --trusted-proxy-ip

where = start(config["connectors"], SOMEONE)
check("both start with the real settings", True)
q = urllib.parse.urlencode({"client_id": "admin-tools", "redirect_uri": f"https://login.{domain}/oauth2/callback", "response_type": "code", "scope": "openid email"})
for name, home in (("github", "https://github.com/login/oauth/"), ("google", "https://accounts.google.com/")):
    status, at = get(where, f"https://auth.{domain}/auth/{name}?{q}")
    back = urllib.parse.parse_qs(urllib.parse.urlsplit(at).query).get("redirect_uri")
    check(f"{name} is offered and comes back to Dex", status in (302, 303) and at.startswith(home) and back == [f"https://auth.{domain}/callback"], (status, at))

test = [{"type": "mockCallback", "id": "mock", "name": "Test"}]
where = start(test, SOMEONE)
status, at, jar = sign_in(where)
page = f"https://grafana.{domain}/dashboards?a=1"
check("on the list: back to the page asked for", status == 302 and at == page, (status, at))
check("on the list: let through", get(where, page, jar, forwarded=page)[0] == 202)
check("a changed cookie isn't", get(where, page, {k: v[:-6] + "AAAAAA" for k, v in jar.items()}, forwarded=page)[0] != 202)
# The start page is at the domain itself, not a name under it (workloads/homepage).
start_page = f"https://{domain}/"
status, at, start_jar = sign_in(where, start_page)
check("on the list: back to the start page at the bare domain", status == 302 and at == start_page, (status, at))
check("on the list: let through to the start page", get(where, start_page, start_jar, forwarded=start_page)[0] == 202)
check("the start page's login cookie also opens the apps", get(where, page, start_jar, forwarded=page)[0] == 202)

status, at, sub = argocd_sign_in(where)
check("ArgoCD: signs in with its own settings", status == 200, (status, at))
check("ArgoCD: is told the name that argocd-rbac-cm goes by", sub == dex_name("0-385-28089-0", "mock"), sub)
rbac, cm = find("ConfigMap", "argocd-rbac-cm", argocd)["data"], find("ConfigMap", "argocd-cm", argocd)["data"]
check("ArgoCD: nothing to see without a login, or as someone else", cm.get("users.anonymous.enabled") == "false" and not rbac.get("policy.default"), (cm, rbac))
owner = rbac["policy.csv"]
check("ArgoCD: only the owner is an admin", owner.split() == ["g,", dex_name("21208086", "github") + ",", "role:admin"], owner)

status, at, sub = vesta_sign_in(where)
check("Vesta: signs in with its own settings", status == 200 and sub, (status, at))
status, at, sub = vesta_sign_in(where, "https://vesta.example.com")
check("Vesta: no other address gets an answer", status == 400 and not sub, (status, at))

where = start(test, "someone-else@example.com")
check("signed in, then taken off the list: refused", get(where, page, jar, forwarded=page)[0] != 202)
status, at, jar = sign_in(where)
check("not on the list: refused", status == 403, (status, at))
check("not on the list: not let through", get(where, page, jar, forwarded=page)[0] != 202)

where = start([{"type": "mockCallback", "id": "github", "name": "Test"}], SOMEONE)
status, user, at = grafana_sign_in(where, dex_name("0-385-28089-0", "github"))
check("Grafana: the owner gets in as admin", status == 200 and user["email"] == SOMEONE and user["isGrafanaAdmin"], (status, user, at))
status, user, at = grafana_sign_in(where, dex_name("21208086", "github"))
check("Grafana: anyone else is refused", status == 401, (status, user, at))
for name in ("dex", "oauth2-proxy", "grafana"):
    docker("rm", "-f", name)
print("RESULT: PASS")
