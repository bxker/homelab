# Pino

Vesta's old name. Vesta runs from [`workloads/vesta`](../vesta). What is left here are the old
volumes, `pino-data` and `pino-backups`, untouched, and a pod that copies them to the new ones over
the cluster network (`files/serve.py`). Only Vesta's pod may connect to it.

**Going back:** revert the pull request that made this change. Changes made in Vesta since then
don't come along.

Once the move is checked, this app goes. The volumes stay until they are deleted by hand
(`Prune=false,Delete=false`).
