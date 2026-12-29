# Pino

Vesta's old name; Vesta runs from [`workloads/vesta`](../vesta) and its move is done. All that is
left are the old volumes, `pino-data` and `pino-backups`, no longer protected from deletion.
The next step deletes this folder, and Argo CD then deletes both volumes and their data for good.
