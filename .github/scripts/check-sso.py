"""Runs the rendered Dex and oauth2-proxy, and signs in through them.

usage: python3 .github/scripts/check-sso.py <render dir>   (needs PyYAML and docker)

First with the real settings and made-up secrets: both must start, and Dex must offer GitHub
and Google. Then with Dex's test connector, which signs in kilgore@kilgore.trout without asking:
on the list he must get in, and off it he must not. Exits 1 on the first surprise.
"""
import http.client
import http.cookies
import pathlib
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.parse

import yaml

docs = [d for d in yaml.safe_load_all((pathlib.Path(sys.argv[1]) / "sso.yaml").read_text()) if d]
find = lambda kind, name: next(d for d in docs if d["kind"] == kind and d["metadata"]["name"] == name)
config = yaml.safe_load(find("ConfigMap", "dex")["data"]["config.yaml"])
container = lambda name: find("Deployment", name)["spec"]["template"]["spec"]["containers"][0]
uid = lambda name: str(find("Deployment", name)["spec"]["template"]["spec"]["securityContext"]["runAsUser"])
ASKED = urllib.parse.urlsplit(find("Middleware", "admins")["spec"]["forwardAuth"]["address"]).netloc
domain = config["issuer"].removeprefix("https://auth.")
SOMEONE = "kilgore@kilgore.trout"
COOKIE_KEY = secrets.token_hex(16)   # kept between starts, so an old login is still readable
tmp = pathlib.Path(tempfile.mkdtemp())
tmp.chmod(0o755)


def docker(*args, check=True):
    return subprocess.run(["docker", *args], check=check, capture_output=True, text=True).stdout.strip()


def check(what, good, detail=""):
    print(("PASS " if good else "FAIL ") + what, "" if good else detail, flush=True)
    if not good:
        for name in ("dex", "oauth2-proxy"):
            r = subprocess.run(["docker", "logs", "--tail", "30", name], capture_output=True, text=True)
            print(f"--- {name}\n{r.stdout}{r.stderr}")
        sys.exit(1)


def start(connectors, admins):
    for name in ("dex", "oauth2-proxy"):
        docker("rm", "-f", name, check=False)
    (tmp / "config.yaml").write_text(yaml.safe_dump({**config, "connectors": connectors}))
    (tmp / "admins").write_text(admins + "\n")
    made_up = [x for k in ("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "PROXY_CLIENT_SECRET")
               for x in ("-e", f"{k}=made-up")]
    common = ["run", "-d", "--read-only", "--cap-drop", "ALL", "--network", "sso"]
    dex, proxy = container("dex"), container("oauth2-proxy")
    docker(*common, "--name", "dex", "--user", uid("dex"), "-v", f"{tmp}/config.yaml:/etc/dex/cfg/config.yaml:ro", *made_up,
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
    """One request, sent to the container that Traefik would pick for this name."""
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
    r.read()
    if jar is not None:
        for line in r.headers.get_all("Set-Cookie") or []:
            for k, m in http.cookies.SimpleCookie(line).items():
                jar[k] = m.value
                if name == "login" and m["domain"].lstrip(".") != domain:
                    check("cookies stay on the home domain", False, line)
    return r.status, urllib.parse.urljoin(url, r.headers.get("Location") or "")


def sign_in(where):
    """What a browser does after opening Grafana. Returns the last status and address, and the cookies."""
    page, jar = f"https://grafana.{domain}/dashboards?a=1", {}
    status, at = get(where, page, jar, forwarded=page)
    check("without a login: off to sign in", status == 302 and at.startswith(f"https://auth.{domain}/auth?"), (status, at))
    for _ in range(10):
        status, to = get(where, at, jar)
        if status not in (302, 303) or to.startswith(f"https://grafana.{domain}/"):
            return status, to, jar
        at = to
    return status, at, jar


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

where = start(test, "someone-else@example.com")
check("signed in, then taken off the list: refused", get(where, page, jar, forwarded=page)[0] != 202)
status, at, jar = sign_in(where)
check("not on the list: refused", status == 403, (status, at))
check("not on the list: not let through", get(where, page, jar, forwarded=page)[0] != 202)
for name in ("dex", "oauth2-proxy"):
    docker("rm", "-f", name)
print("RESULT: PASS")
