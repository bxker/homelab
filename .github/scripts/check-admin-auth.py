"""Checks #14 (AC1-AC3) against rendered charts. The basic-auth app (old AC3, AC4) is gone; every route uses sso.  usage: python3 -I .github/scripts/check-admin-auth.py <render dir> <repo root>"""
import re, subprocess, sys, pathlib
O, repo = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
read = lambda n: (O / f"{n}.yaml").read_text()
docs = lambda t: [d for d in t.split("\n---") if d.strip()]
kind = lambda d, k: re.search(rf"^kind: {k}\s*$", d, re.M)
ok = []
def check(name, cond, detail=""):
    ok.append(bool(cond)); print(f"{'PASS' if cond else 'FAIL'} {name} {detail}")
MW = "traefik.ingress.kubernetes.io/router.middlewares"

# Since #31 these are only on the home domain, behind the shared sign-in (sso) instead of basic-auth.
sso = lambda d: re.search(rf"{MW}: \"?sso-admins@kubernetescrd\"?\s*$", d, re.M)
lh = [d for d in docs(read("longhorn")) if kind(d, "Ingress")]
check("AC1 every Longhorn Ingress uses sso-admins", lh and all(map(sso, lh)))
dash = [d for d in docs(read("traefik")) if kind(d, "IngressRoute") and "api@internal" in d]
check("AC1 every Traefik dashboard route uses the shared sign-in", dash and all(re.search(r"middlewares:\s+- name: admins\s", d) for d in dash))

ag = docs(read("adguard"))
ing = [d for d in ag if kind(d, "Ingress")]
check("AC2 every AdGuard Ingress uses sso-admins", ing and all(map(sso, ing)))
lb_ui = [d for d in ag if kind(d, "Service") and "type: LoadBalancer" in d and re.search(r"targetPort: 3000", d)]
check("AC2 no LoadBalancer exposes AdGuard UI port 3000", not lb_ui)

g = subprocess.run(["grep", "-rnE", r"\$2[aby]\$|\$apr1\$|\{SHA\}", str(repo / "kubernetes")], capture_output=True, text=True)
check("AC3 no htpasswd hashes in kubernetes/", g.stdout == "", g.stdout.strip()[:200])
print("RESULT:", "PASS" if all(ok) else "FAIL"); sys.exit(0 if all(ok) else 1)
