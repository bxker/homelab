"""Runs the rendered backup and restore-test jobs against a throwaway S3 server.

usage: python3 .github/scripts/check-backups.py <render dir>   (needs PyYAML and docker)

Each app gets made-up data, in the form the real one keeps it: a real OpenBao and a real MariaDB
write theirs. Then its two jobs run with their own images, scripts, users and limits. The copy must
come back, nothing readable may be in the bucket, and a wrong password or a damaged copy must fail.
Exits 1 on the first surprise.
"""
import concurrent.futures
import io
import json
import pathlib
import secrets
import subprocess
import sys
import tarfile
import tempfile
import time

import yaml


class Loader(yaml.SafeLoader):
    """SafeLoader that reads a bare `=` (used in some CRD enums) as a string, as in check-projects.py."""


Loader.add_constructor("tag:yaml.org,2002:value", lambda loader, node: loader.construct_scalar(node))
docs = [d for d in yaml.safe_load_all((pathlib.Path(sys.argv[1]) / "backups.yaml").read_text()) if d]
find = lambda kind, ns, name: next(d for d in docs if (d["kind"], d["metadata"]["namespace"], d["metadata"]["name"]) == (kind, ns, name))
S3 = "rclone/rclone:1.76.1"
MARKER = "made-up-and-readable"   # in all the data, and so not allowed in the bucket
tmp = pathlib.Path(tempfile.mkdtemp())
made = []


def docker(*args, check=True, text=None):
    return subprocess.run(["docker", *args], check=check, capture_output=True, text=True, input=text)


def check(what, good, detail=""):
    print(("PASS " if good else "FAIL ") + what, "" if good else detail, flush=True)
    if not good:
        sys.exit(1)


def volume(name):
    docker("volume", "create", f"check-{name}")
    made.append(("volume", "rm", "-f", f"check-{name}"))
    return f"check-{name}"


def clean():
    for args in sorted(made, key=lambda a: ("rm", "network", "volume").index(a[0])):   # what uses the others first
        docker(*args, check=False)


def root(vol, script):
    """Runs a script as root on a volume, to prepare it or to look into it."""
    return docker("run", "--rm", "--user", "0", "--entrypoint", "sh", "-v", f"{vol}:/v", find_image("vesta"), "-c", script).stdout


def find_image(app):
    return pod(app, "backup")["containers"][0]["image"]


def pod(app, job):
    return find("CronJob", app, f"{app}-{job}")["spec"]["jobTemplate"]["spec"]["template"]["spec"]


def run(app, job, data, password="made-up"):
    """The job's containers one after the other, as Kubernetes would. Returns whether it worked, and what it said."""
    spec, said = pod(app, job), ""
    scripts = tmp / app
    scripts.mkdir(exist_ok=True)
    scripts.chmod(0o755)
    for name, text in find("ConfigMap", app, "backup-scripts")["data"].items():
        (scripts / name).write_text(text)
        (scripts / name).chmod(0o644)
    at = {"scripts": str(scripts)}
    for v in spec["volumes"]:
        if "persistentVolumeClaim" in v:
            at[v["name"]] = data[v["name"]]
        elif "emptyDir" in v:
            at[v["name"]] = volume(f"{app}-{v['name']}-{time.monotonic_ns()}")
            root(at[v["name"]], "chmod 777 /v")
    user = f"{spec['securityContext']['runAsUser']}:{spec['securityContext']['runAsGroup']}"
    for c in spec.get("initContainers", []) + spec["containers"]:
        caps = c["securityContext"]["capabilities"]
        env = {e["name"]: e.get("value", "made-up") for e in c.get("env", [])}
        if "envFrom" in c:
            env |= {"AWS_ACCESS_KEY_ID": "made-up", "AWS_SECRET_ACCESS_KEY": "made-up-too", "RESTIC_PASSWORD": password,
                    "RESTIC_REPOSITORY": f"s3:http://check-s3:9000/bucket/{app}"}
        r = docker("run", "--rm", "--read-only", "--network", "check-backups", "--user", user, "--security-opt", "no-new-privileges",
                   *[x for k in caps["drop"] for x in ("--cap-drop", k)], *[x for k in caps.get("add", []) for x in ("--cap-add", k)],
                   *[x for k, v in env.items() for x in ("-e", f"{k}={v}")],
                   *[x for m in c["volumeMounts"] for x in ("-v", f"{at[m['name']]}:{m['mountPath']}" + (":ro" if m.get("readOnly") else ""))],
                   "--entrypoint", c["command"][0], c["image"], *c["command"][1:], check=False)
        said += r.stdout + r.stderr
        if r.returncode:
            return False, said
    if app == "sure" and job == "restore-test":
        check("Sure: the uploaded file came back intact",
              root(at["restore"], f"grep -c {MARKER} /v/data/files/up/file").strip() == "1")
    if app == "vaultwarden" and job == "restore-test":
        check("Vaultwarden: the attachment came back intact",
              root(at["restore"], "cat /v/data/vaultwarden/attachments/test/item").strip() == MARKER)
    return True, said


def vesta_data():
    """Its nightly archive and a photo, owned by the image's user."""
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w:gz") as t:
        for name in ("accounts.json", "households/one/db.json"):
            body = json.dumps({"note": MARKER}).encode()
            info = tarfile.TarInfo(name)
            info.size = len(body)
            t.addfile(info, io.BytesIO(body))
    (tmp / "vesta-2027-01-04.tar.gz").write_bytes(raw.getvalue())
    vol = volume("vesta")
    docker("run", "--rm", "--user", "0", "--entrypoint", "sh", "-v", f"{vol}:/v", "-v", f"{tmp}:/from:ro", find_image("vesta"), "-c",
           f"cp /from/vesta-*.tar.gz /v/ && mkdir -p /v/photos && echo {MARKER} > /v/photos/a.jpg && chown -R 1000:1000 /v && chmod 600 /v/*.gz")
    return {"backups": vol}


def openbao_data():
    """A real OpenBao, set up and with a secret in it, still running while it is copied."""
    vol = volume("openbao")
    root(vol, "chown 100:1000 /v && chmod 700 /v")
    made.append(("rm", "-f", "check-openbao"))
    docker("run", "-d", "--name", "check-openbao", "--user", "100:1000", "-v", f"{vol}:/openbao/data", "--entrypoint", "sh", pod("openbao", "restore-test")["containers"][0]["image"], "-c",
           """printf 'storage "file" { path = "/openbao/data" }\nlistener "tcp" { address = "127.0.0.1:8200", tls_disable = true }\n' > /tmp/c.hcl; exec bao server -config=/tmp/c.hcl""")
    bao = lambda *a, token="", ok=True: docker("exec", "-e", "BAO_ADDR=http://127.0.0.1:8200", "-e", f"BAO_TOKEN={token}", "check-openbao", "bao", *a, check=ok)
    for _ in range(40):
        if bao("status", ok=False).returncode == 2:
            break
        time.sleep(0.5)
    keys = json.loads(bao("operator", "init", "-key-shares=1", "-key-threshold=1", "-format=json").stdout)
    bao("operator", "unseal", keys["unseal_keys_b64"][0])
    bao("secrets", "enable", "-path=secret", "kv-v2", token=keys["root_token"])
    bao("kv", "put", "secret/x", f"note={MARKER}", token=keys["root_token"])
    return {"bao": vol}


def seafile_data():
    """A real MariaDB under the name the job calls, and files that only root may read."""
    vol = volume("seafile")
    root(vol, f"mkdir -p /v/seafile && echo {MARKER} > /v/seafile/block && chown -R 12345 /v/seafile && chmod 600 /v/seafile/block")
    made.append(("rm", "-f", "check-mariadb"))
    docker("run", "-d", "--name", "check-mariadb", "--network", "check-backups", "--network-alias", "seafile-mariadb",
           "-e", "MARIADB_ROOT_PASSWORD=made-up", pod("seafile", "restore-test")["containers"][0]["image"])
    sql = f"""CREATE DATABASE ccnet_db; CREATE TABLE ccnet_db.EmailUser (email TEXT); INSERT INTO ccnet_db.EmailUser VALUES ('{MARKER}');
              CREATE DATABASE seafile_db; CREATE TABLE seafile_db.Repo (id INT); INSERT INTO seafile_db.Repo VALUES (1), (2);"""
    for _ in range(80):   # over the network, which its first, temporary start doesn't answer
        if docker("exec", "check-mariadb", "mariadb", "-h127.0.0.1", "-uroot", "-pmade-up", "-e", "SELECT 1", check=False).returncode == 0:
            break
        time.sleep(0.5)
    docker("exec", "-i", "check-mariadb", "mariadb", "-h127.0.0.1", "-uroot", "-pmade-up", text=sql)
    docker("exec", "check-mariadb", "mkdir", "/var/lib/mysql/lost+found")   # every ext4 volume has one, and MariaDB takes it for a database
    return {"files": vol}


def check_invitations(name, token):
    """Use only the disposable server and synthetic addresses. No SMTP or host networking."""
    def request(path, *args):
        return docker("exec", name, "curl", "-sS", "-w", "\\n%{http_code}",
                      "http://localhost:8080" + path, *args).stdout.rsplit("\n", 1)

    cookie = "/tmp/session"
    email = "invitee@example.invalid"
    invite = ["--json", json.dumps({"email": email})]
    signup = "/identity/accounts/register/send-verification-email"
    _, code = request("/admin/invite", *invite)
    check("Vaultwarden: admin authentication required", code in {"401", "403", "404"}, code)
    _, code = request(signup, *invite)
    check("Vaultwarden: no open registration", code == "400", code)
    _, code = request("/admin", "-c", cookie, "--data-urlencode", "token=" + token)
    check("Vaultwarden: admin sign-in", code == "200", code)
    _, code = request("/admin/invite", "-b", cookie, *invite)
    check("Vaultwarden: admin creates an invitation", code == "200", code)
    body, code = request(signup, *invite)
    check("Vaultwarden: invited registration starts", code == "200", code)
    payload = {"email": email, "emailVerificationToken": json.loads(body),
               "keys": {"encryptedPrivateKey": "fixture", "publicKey": "fixture"},
               "kdf": 0, "kdfIterations": 600000, "masterPasswordHash": "fixture", "key": "fixture"}
    _, code = request("/identity/accounts/register/finish", "--json", json.dumps(payload))
    check("Vaultwarden: registration completes", code in {"200", "204"}, code)
    _, code = request(signup, *invite)
    check("Vaultwarden: invitation consumed", code == "400", code)


def vaultwarden_data():
    """Keep the real server open so SQLite has its WAL during the copy."""
    docs = list(yaml.safe_load_all((pathlib.Path(sys.argv[1]) / "vaultwarden.yaml").read_text()))
    template = next(d for d in docs if d["kind"] == "Deployment")["spec"]["template"]
    service = next(d for d in docs if d["kind"] == "Service")
    routes = {d["metadata"]["name"]: d for d in docs if d["kind"] == "Ingress"}
    ingress = routes["vaultwarden-door"]
    admin = routes["vaultwarden-admin"]
    rule = admin["spec"]["rules"][0]
    notes = admin["metadata"]["annotations"]
    check("Vaultwarden: SSO protects administration and registration",
          notes.get("traefik.ingress.kubernetes.io/router.middlewares") == "sso-admins@kubernetescrd"
          and notes.get("traefik.ingress.kubernetes.io/router.priority") == "200"
          and rule["host"] == ingress["spec"]["rules"][0]["host"]
          and {path["path"] for path in rule["http"]["paths"] if path["pathType"] == "Prefix"}
          == {"/admin", "/identity/accounts/register", "/api/accounts/register"})
    external = next(d["spec"] for d in docs if d["kind"] == "ExternalSecret")
    check("Vaultwarden: only the OpenBao verifier is synced",
          external["secretStoreRef"]["name"] == "openbao"
          and external["target"]["name"] == "vaultwarden-admin"
          and external["data"] == [{"secretKey": "hash", "remoteRef": {
              "key": "vaultwarden", "property": "admin_token_hash"}}])
    container = template["spec"]["containers"][0]
    refs = {e["name"]: e["valueFrom"]["secretKeyRef"] for e in container["env"] if "valueFrom" in e}
    check("Vaultwarden: token from Secret", refs.get("ADMIN_TOKEN") == {"name": "vaultwarden-admin", "key": "ADMIN_TOKEN"})
    env = {e["name"]: e["value"] for e in container["env"] if "value" in e}
    env["ADMIN_TOKEN"] = secrets.token_urlsafe(32)
    check("Vaultwarden: normal access only", service["spec"]["selector"].get("access") == "normal"
          and template["metadata"]["labels"]["access"] == "normal" and env["SIGNUPS_ALLOWED"] == "false")
    local = list(yaml.safe_load_all(subprocess.check_output([
        "helm", "template", "vaultwarden", "kubernetes/apps/workloads/vaultwarden",
        "--namespace", "vaultwarden", "--set", "enrollment=true",
    ], text=True)))
    enrollment = next(d for d in local if d["kind"] == "Deployment")["spec"]["template"]
    labels = enrollment["metadata"]["labels"].items()
    ports = [d["spec"]["selector"] for d in local if d["kind"] == "Service"]
    policies = [d["spec"] for d in local if d["kind"] == "NetworkPolicy"]
    check("Vaultwarden: enrollment has no Service or allowed ingress",
          enrollment["metadata"]["labels"]["access"] == "local"
          and all(not selector.items() <= labels for selector in ports)
          and any(p["podSelector"] == {} and "Ingress" in p["policyTypes"] and not p.get("ingress")
                  for p in policies)
          and all(not p["podSelector"].get("matchLabels", {}).items() <= labels
                  for p in policies if p.get("ingress")))
    vol = volume("vaultwarden")
    root(vol, "mkdir -p /v/attachments && chown -R 1000:1000 /v")
    name = docker("run", "-d", "--read-only", "--network", "none", "--cap-drop", "ALL",
                  "--user", "1000:1000", "--tmpfs", "/tmp", "-v", f"{vol}:/data",
                  *[x for k, v in env.items() for x in ("-e", f"{k}={v}")], container["image"]).stdout.strip()
    made.append(("rm", "-f", name))
    for _ in range(40):
        result = docker("exec", name, "curl", "-fsS", "http://localhost:8080/api/config", check=False)
        if not result.returncode:
            break
        time.sleep(0.5)
    check("Vaultwarden starts", not result.returncode, result.stderr)
    config = json.loads(result.stdout)
    check("Vaultwarden: native sign-in, registration closed",
          config["environment"]["vault"] == "https://" + ingress["spec"]["rules"][0]["host"]
          and config["settings"]["disableUserRegistration"])
    check_invitations(name, env["ADMIN_TOKEN"])
    docker("exec", name, "sh", "-c", f"mkdir -p /data/attachments/test && echo {MARKER} >/data/attachments/test/item")
    return {"live": vol}


def start(pod, name, alias, data):
    """Starts a rendered pod as Kubernetes would: its init containers, then its first container, each
    with its user, image, env (a Secret's values are made up, the same everywhere) and a read-only
    root. An emptyDir is a volume made as the kubelet makes one: owned by root and the pod's fsGroup,
    world-writable and without the sticky bit, which Ruby refuses as a temporary folder."""
    spec, c = pod["spec"], pod["spec"]["containers"][0]
    context = spec["securityContext"]
    user = f"{context['runAsUser']}:{context['runAsGroup']}"
    kinds = {v["name"]: v for v in spec["volumes"]}
    for v in spec["volumes"]:
        if "emptyDir" in v:
            data[v["name"]] = volume(f"{name}-{v['name']}")
            group = context.get("fsGroup")
            root(data[v["name"]], f"chown 0:{group} /v && chmod 2777 /v" if group is not None else "chmod 0777 /v")

    def args(box):
        # nocopy: Docker would otherwise copy the image's folder, its permissions too, into the empty volume
        mounts = [x for m in box.get("volumeMounts", []) for x in (
            "-v", f"{data[m['name']]}:{m['mountPath']}" + (":nocopy" if "emptyDir" in kinds[m["name"]] else ""))]
        env = {e["name"]: e.get("value", "made-up") for e in box.get("env", [])}
        return ["--network", "check-backups", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                "--user", user, *mounts, *[x for k, v in env.items() for x in ("-e", f"{k}={v}")],
                *(["--entrypoint", box["command"][0]] if box.get("command") else []),
                box["image"], *box.get("command", [])[1:], *box.get("args", [])]

    for init in spec.get("initContainers", []):
        result = docker("run", "--rm", *args(init), check=False)
        check(f"{alias}: init container {init['name']} runs", not result.returncode, result.stdout + result.stderr)
    made.append(("rm", "-f", name))
    docker("run", "-d", "--name", name, "--network-alias", alias, *args(c))
    return c


def sure_data():
    """The real Sure: its PostgreSQL and Redis, and its web server, which sets the database up."""
    docs = [d for d in yaml.safe_load_all((pathlib.Path(sys.argv[1]) / "sure.yaml").read_text()) if d]
    deploy = {d["metadata"]["name"]: d["spec"]["template"] for d in docs if d["kind"] == "Deployment"}
    ingress = next(d for d in docs if d["kind"] == "Ingress")
    check("Sure: behind the shared sign-in", (ingress["metadata"].get("annotations") or {}).get(
        "traefik.ingress.kubernetes.io/router.middlewares") == "sso-admins@kubernetescrd")
    check("Sure: the backup dumps with the server's own PostgreSQL",
          pod("sure", "backup")["initContainers"][0]["image"] == deploy["sure-postgres"]["spec"]["containers"][0]["image"])
    database, files = volume("sure-postgres"), volume("sure")
    root(database, "chown 999:999 /v")
    root(files, "chown 1000:1000 /v")
    start(deploy["sure-postgres"], "check-sure-postgres", "sure-postgres", {"data": database})
    start(deploy["sure-redis"], "check-sure-redis", "sure-redis", {})
    for _ in range(60):
        if docker("exec", "check-sure-postgres", "pg_isready", "-U", "sure", "-d", "sure_production", check=False).returncode == 0:
            break
        time.sleep(1)
    start(deploy["sure-web"], "check-sure-web", "sure-web", {"storage": files})
    probe = ["ruby", "-rnet/http", "-e", "exit Net::HTTP.get_response(URI('http://localhost:3000/up')).code == '200'"]
    for _ in range(180):   # the first start runs every migration
        result = docker("exec", "check-sure-web", *probe, check=False)
        if not result.returncode:
            break
        time.sleep(2)
    check("Sure starts and sets up its database", not result.returncode, (lambda r: r.stdout + r.stderr)(docker("logs", "--tail", "40", "check-sure-web", check=False)))
    # A form with a file, as onboarding sends: Rack writes the file to a temporary folder before
    # Rails looks at the form, so a 500 here means Sure can't write one.
    upload = ["ruby", "-rnet/http", "-e", "r = Net::HTTP::Post.new('/sessions'); "
              "r.set_form([['upload', 'made-up', {filename: 'a.txt'}]], 'multipart/form-data'); "
              "c = Net::HTTP.start('localhost', 3000) { |h| h.request(r) }.code; puts c; exit c != '500'"]
    result = docker("exec", "check-sure-web", *upload, check=False)
    check("Sure takes a form with a file (it can write temporary files)", not result.returncode,
          result.stdout + docker("logs", "--tail", "40", "check-sure-web", check=False).stderr)
    psql = lambda sql: docker("exec", "check-sure-postgres", "psql", "-U", "sure", "-d", "sure_production", "-tAc", sql).stdout.strip()
    check("Sure: its tables are there", int(psql("SELECT count(*) FROM schema_migrations")) > 0 and psql("SELECT to_regclass('users')") == "users")
    psql(f"CREATE TABLE check_marker (note text); INSERT INTO check_marker VALUES ('{MARKER}')")
    root(files, f"mkdir -p /v/up && echo {MARKER} > /v/up/file && chown -R 1000:1000 /v/up")
    return {"files": files}


APPS = {"sure": (sure_data, "sure can be restored: migrations:"),
        "vaultwarden": (vaultwarden_data, "Vaultwarden database, key and attachments checked"),
        "vesta": (vesta_data, "households: 1, photos: 1"), "openbao": (openbao_data, "asks for its unseal keys"), "seafile": (seafile_data, "users: 1, libraries: 2")}


def try_app(app):
    data, says = APPS[app]
    at = data()
    good, said = run(app, "backup", at)
    check(f"{app}: the backup works", good and f"RESULT: {app} is backed up" in said, said)
    good, said = run(app, "backup", at)
    check(f"{app}: and again, into the same place", good and "created restic repository" not in said, said)
    good, said = run(app, "restore-test", {})
    check(f"{app}: the copy can be restored", good and says in said, said)
    good, said = run(app, "backup", at, password="wrong")
    check(f"{app}: a wrong password stops it", not good, said)


def alerts():
    """Prometheus must pick the rule up, and its own rule for failed jobs must be there."""
    text = (pathlib.Path(sys.argv[1]) / "prometheus-stack.yaml").read_text()
    spec = next(d for d in yaml.load_all(text, Loader=Loader) if d and d["kind"] == "Prometheus")["spec"]
    labels = find("PrometheusRule", "openbao", "backups")["metadata"]["labels"]
    wanted = spec["ruleSelector"].get("matchLabels", {})
    check("Prometheus picks up the alert", wanted.items() <= labels.items() and spec["ruleNamespaceSelector"] == {}, spec["ruleSelector"])
    check("a failed job alerts as well", "alert: KubeJobFailed" in text)


try:
    check("every app is tried", {d["metadata"]["namespace"] for d in docs if d["kind"] == "CronJob"} == set(APPS))
    alerts()
    docker("network", "create", "check-backups")
    made.append(("network", "rm", "check-backups"))
    bucket = volume("bucket")
    root(bucket, "mkdir /v/bucket")
    made.append(("rm", "-f", "check-s3"))
    docker("run", "-d", "--name", "check-s3", "--network", "check-backups", "-v", f"{bucket}:/data", S3, "serve", "s3", "--addr", ":9000", "--auth-key", "made-up,made-up-too", "/data")
    with concurrent.futures.ThreadPoolExecutor() as pool:
        for r in [pool.submit(try_app, app) for app in APPS]:
            r.result()
    check("nothing readable is in the bucket", root(bucket, f"grep -rl {MARKER} /v | wc -l").strip() == "0")
    root(bucket, "for f in $(find /v/bucket/vesta/data -type f); do dd if=/dev/zero of=$f bs=1 count=64 conv=notrunc; done")
    good, said = run("vesta", "restore-test", {})
    check("a damaged copy fails the restore test", not good, said)
finally:
    clean()
print("RESULT: PASS")
