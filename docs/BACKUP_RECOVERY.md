# Backup and recovery

A backup is one folder holding the database, the photographs, the list of files with their SHA-256, and checksums. The database is copied first and files never change once written, so every photograph the database names is in the archive. The script checks the copy before naming it.

```bash
cd deploy
docker compose --profile tools run --rm tools backup            # writes deploy/backups/<date-time>/, keeps the last 30
docker compose --profile tools run --rm tools verify /backups/<date-time>
```

**Every night** (`sudo crontab -e`):
```
30 1 * * * cd /opt/oures/deploy && docker compose --profile tools run --rm -T tools backup >> /var/log/oures-backup.log 2>&1
```
Copy `deploy/backups` **and `deploy/.env`** to another machine or disk each day. A backup on the same server does not survive its loss.

## Before a database migration

The `migrate` service makes and checks a backup by itself when a new migration is pending on a database already in use, and stops if the backup fails. `backend/database/tests/upgrade.sh` proves on a database with older records that the backup restores and that no earlier row is lost or changed.

## Restore on a new or emptied server

`restore` refuses a database or a files folder that is not empty, so it cannot overwrite live records.

```bash
cd deploy                                                       # with the saved .env and the backup under deploy/backups
docker compose up -d db
docker compose --profile tools run --rm tools restore /backups/<date-time>
docker compose up -d
```
Then sign in, open a closed tour and one photograph, and compare the number of tours with the last report.

Practise this every three months on another machine.

## Tested

On 2026-12-29 the script ran directly on PostgreSQL 16 (not inside containers): backup, refusal of a non-empty database, restore into a new one, detection of an altered photograph, then the API started on the restored copy, accepted a sign-in and returned a photograph.
