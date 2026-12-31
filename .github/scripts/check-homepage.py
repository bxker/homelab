"""Starts the rendered Homepage the way the cluster runs it, and asks it for its page.

usage: python3 .github/scripts/check-homepage.py <render dir>   (needs PyYAML and docker)

Same image, user, environment and read-only root filesystem as the Deployment, the ConfigMap as the
config folder, and an empty, writable folder for each emptyDir. Then: the probe's address gets an
answer, every tile in values.yaml comes back from /api/services, the page opens at its own name, and
another name is refused. Exits 1 on the first surprise.
"""
import http.client
import json
import pathlib
import subprocess
import sys
import tempfile
import time

import yaml

POD_IP = "10.42.0.10"
docs = [d for d in yaml.safe_load_all((pathlib.Path(sys.argv[1]) / "homepage.yaml").read_text()) if d]
find = lambda kind: next(d for d in docs if d["kind"] == kind)
pod = find("Deployment")["spec"]["template"]["spec"]
container = pod["containers"][0]
config = find("ConfigMap")["data"]
host = find("Ingress")["spec"]["rules"][0]["host"]
NAME = "homepage"


def check(what, good, detail=""):
    print(("PASS " if good else "FAIL ") + what, "" if good else detail, flush=True)
    if not good:
        r = subprocess.run(["docker", "logs", "--tail", "40", NAME], capture_output=True, text=True)
        print(f"--- {NAME}\n{r.stdout}{r.stderr}")
        sys.exit(1)


def get(path, name):
    c = http.client.HTTPConnection("127.0.0.1", 3000, timeout=10)
    c.request("GET", path, headers={"Host": name})
    r = c.getresponse()
    return r.status, r.read().decode(errors="replace")


folder = pathlib.Path(tempfile.mkdtemp())
folder.chmod(0o755)
for file, text in config.items():
    (folder / file).write_text(text)
    (folder / file).chmod(0o644)

env = []
for e in container["env"]:
    value = POD_IP if "fieldRef" in e.get("valueFrom", {}) else e["value"].replace("$(MY_POD_IP)", POD_IP)
    env += ["-e", f"{e['name']}={value}"]
empty = {v["name"] for v in pod["volumes"] if "emptyDir" in v}
mounts = []
for m in container["volumeMounts"]:
    if m["name"] in empty:
        mounts += ["--tmpfs", m["mountPath"]]
    elif m["mountPath"] == "/app/config":
        mounts += ["-v", f"{folder}:/app/config:ro"]
    else:
        check(f"mount {m['mountPath']} is one this check knows", False, m)
security, user = container["securityContext"], pod["securityContext"]
check("root filesystem is read-only, as in the cluster", security.get("readOnlyRootFilesystem") is True)

subprocess.run(["docker", "rm", "-f", NAME], capture_output=True)
subprocess.run(["docker", "run", "-d", "--name", NAME, "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                "--user", f"{user['runAsUser']}:{user['runAsGroup']}", "-p", "127.0.0.1:3000:3000", *env, *mounts, container["image"]],
               check=True, capture_output=True, text=True)

probe = container["readinessProbe"]["httpGet"]["path"]
for _ in range(60):
    try:
        status, body = get(probe, f"{POD_IP}:3000")
        if status == 200:
            break
    except OSError:
        pass
    time.sleep(1)
check("answers the probe at the pod's address", status == 200 and body == "up", (status, body[:200]))

status, body = get("/api/services", host)
listed = {s["name"] for group in json.loads(body) for s in group["services"]} if status == 200 else set()
wanted = {tile for group in yaml.safe_load(config["services.yaml"]) for items in group.values() for item in items for tile in item}
check("every tile comes back from /api/services", status == 200 and wanted <= listed, (status, sorted(wanted - listed), body[:200]))
status, body = get("/", host)
check(f"the page opens at {host}", status == 200 and "Vaultwarden" in body, (status, body[:200]))
status, body = get("/", "somewhere-else.example")
check("another name is refused", status == 400, (status, body[:200]))
logs = subprocess.run(["docker", "logs", NAME], capture_output=True, text=True)
check("nothing in the log about files it couldn't write", not any(s in logs.stdout + logs.stderr for s in ("EROFS", "EACCES", "Failed to initialize")),
      (logs.stdout + logs.stderr)[-2000:])
subprocess.run(["docker", "rm", "-f", NAME], capture_output=True)
print("RESULT: PASS")
