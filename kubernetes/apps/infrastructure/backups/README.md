# Backups outside the house

Every night, Sure (a dump of its database, and its uploads), Vesta (its own archives and photos),
Vaultwarden (SQLite, key, attachments and Sends), OpenBao, and Seafile (database and files) are
encrypted here with [restic](https://restic.net) and sent to a Backblaze B2 bucket. Kept: 7 daily,
4 weekly and 6 monthly copies. An alert goes out when a run fails, or when none has worked for two days.

## Setup

1. In Backblaze B2, create a **private** bucket. Under Lifecycle Settings choose "Keep prior versions
   for this number of days": 30. That way a deleted backup can still be brought back for a month.
2. Create an application key for that bucket only, with read and write access.
3. In OpenBao, save `secret/b2`:

   | Key | Value |
   |---|---|
   | `AWS_ACCESS_KEY_ID` | the key's ID |
   | `AWS_SECRET_ACCESS_KEY` | the application key |
   | `AWS_ENDPOINTS` | the bucket's endpoint, such as `s3.<region>.backblazeb2.com` |
   | `bucket` | the bucket's name |
   | `restic_password` | a long random password, made for this |

4. Keep an independent offline copy outside this cluster, even if you use Vaultwarden.
   Save the same five in your **password manager**, with OpenBao's unseal keys and root token. If the
   server is gone, so is OpenBao. **Without `restic_password` nobody can read the backups, you included.**

## Try it

In ArgoCD, open the `backups` app. In the menu of a CronJob, **Create Job** runs it now:

1. `<app>-backup`: its log ends with `RESULT: <app> is backed up`.
2. `<app>-restore-test`: reads back everything in the bucket, restores the newest copy next to the app
   (never over it) and tries it. Its log ends with `RESULT: … can be restored`.

What the test can't show: OpenBao's copy opens only with its unseal keys, and Seafile's files are
checked but not unpacked. Run all five every few months.

## Restore for real

On any computer with restic, and the five values from the password manager:

```bash
export AWS_ACCESS_KEY_ID=… AWS_SECRET_ACCESS_KEY=… RESTIC_PASSWORD=…
export RESTIC_REPOSITORY=s3:https://<endpoint>/<bucket>/<sure|vesta|vaultwarden|openbao|seafile>
restic snapshots
restic restore latest --target ./restored
```

- **OpenBao first**, since the other apps need its secrets: `restored/data/bao` is its whole
  `/openbao/data`. Unseal it with the keys it had when the copy was made.
- **Vesta:** `restored/data/backups` is its whole backup volume. Set `restore` in its `values.yaml`
  (see its README).
- **Sure:** `restored/data/database/sure.dump` is its database (`pg_restore`), `restored/data/files` its `/rails/storage` ([steps](../../../../docs/DISASTER-RECOVERY.md#sure)).
- **Seafile:** `restored/data/files` is `/shared`; load `restored/data/database/all.sql` into MariaDB.

The step-by-step guide, for a lost cluster too, is [docs/DISASTER-RECOVERY.md](../../../../docs/DISASTER-RECOVERY.md).
