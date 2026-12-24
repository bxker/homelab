# Starts OpenBao on the copy. It must know itself as set up, and wait for the unseal keys: they
# aren't in the backup, so what is inside can't be read here.
set -eu
cat > /tmp/config.hcl <<EOF
storage "file" { path = "/restore/data/bao" }
listener "tcp" { address = "127.0.0.1:8200", tls_disable = true }
EOF
export BAO_ADDR=http://127.0.0.1:8200
bao server -config=/tmp/config.hcl > /tmp/log 2>&1 &
for _ in $(seq 30); do
  code=0; bao status > /tmp/status 2>&1 || code=$?
  [ "$code" = 2 ] && break    # running and sealed
  sleep 1
done
cat /tmp/status
if [ "$code" != 2 ] || ! grep -Eq '^Initialized +true' /tmp/status; then cat /tmp/log; exit 1; fi
echo "RESULT: openbao can be restored, and asks for its unseal keys"
