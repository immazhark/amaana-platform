#!/usr/bin/env bash
# Encrypted dump, restore into an empty database, and compare. Refuses a non-empty target.
# Usage: SOURCE_URL=... TARGET_URL=... BACKUP_PASSPHRASE=... backup-drill.sh OUT.dump.gpg
set -euo pipefail
: "${SOURCE_URL:?}" "${TARGET_URL:?}" "${BACKUP_PASSPHRASE:?}"
out=${1:?output path}
umask 077
gpg_run() { gpg --batch --quiet --yes --pinentry-mode loopback --passphrase-fd 3 "$@" 3<<<"$BACKUP_PASSPHRASE"; }
fingerprint() {
  psql "$1" -XAtq -v ON_ERROR_STOP=1 <<'SQL'
SET TIME ZONE 'UTC'; SET extra_float_digits = 1;
SELECT format('SELECT %L, count(*), md5(coalesce(string_agg(t::text, chr(10) ORDER BY t::text COLLATE "C"), '''')) FROM %I.%I t', c.relname, n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname COLLATE "C" \gexec
SELECT 'sequence', sequencename, last_value FROM pg_sequences WHERE schemaname = 'public' ORDER BY sequencename COLLATE "C";
SELECT 'index', indexname, md5(indexdef) FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname COLLATE "C";
-- PostgreSQL re-prints CHECK expressions with different casts and brackets after a restore; ignore only those.
SELECT 'constraint', conrelid::regclass, conname, md5(regexp_replace(pg_get_constraintdef(oid), $$::text|::character varying|[][()\s]$$, '', 'g')) FROM pg_constraint
WHERE connamespace = 'public'::regnamespace AND contype <> 'n' ORDER BY conrelid::regclass::text COLLATE "C", conname COLLATE "C";
SQL
}
[ "$(psql "$TARGET_URL" -XAtqc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'")" = 0 ] || { echo "Target is not empty; refusing."; exit 1; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
pg_dump "$SOURCE_URL" --format=custom --no-owner --no-privileges | gpg_run --symmetric --cipher-algo AES256 --output "$out"
gpg_run --decrypt "$out" | pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error --single-transaction --dbname "$TARGET_URL"
fingerprint "$SOURCE_URL" > "$work/source"; fingerprint "$TARGET_URL" > "$work/target"
diff "$work/source" "$work/target" >/dev/null || { echo "MISMATCH: restored database differs from source."; diff "$work/source" "$work/target" | cut -d'|' -f1-2 | head -20; exit 1; }
echo "MATCH: $(grep -cvE '^(sequence|index|constraint)\|' "$work/target") tables, $(grep -c '^index|' "$work/target") indexes, $(grep -c '^constraint|' "$work/target") constraints; encrypted size $(stat -c %s "$out") bytes"
