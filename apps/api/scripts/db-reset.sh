#!/bin/sh
# Wipes the LOCAL tenant database and rebuilds it from all migrations.
# Only works on the podman compose Postgres (127.0.0.1 or localhost, port 5434),
# so it can never wipe a database on a server. Run it yourself; it asks for confirmation.
set -eu

cd "$(dirname "$0")/.."

# The URL comes only from the file named by DATABASE_URL_FILE (environment, or the repo
# root .env). A plain DATABASE_URL would be used by the migration tool instead of the
# file, so it is refused here.
if [ -n "${DATABASE_URL:-}" ]; then
  echo "Refusing to reset: unset DATABASE_URL. db:reset uses DATABASE_URL_FILE only." >&2
  exit 1
fi

URL_FILE="${DATABASE_URL_FILE:-}"
if [ -z "$URL_FILE" ] && [ -f ../../.env ]; then
  URL_FILE=$(grep -E '^DATABASE_URL_FILE=' ../../.env | tail -n 1 | cut -d= -f2-)
  case "$URL_FILE" in
    "" | /*) ;;
    *) URL_FILE="../../$URL_FILE" ;; # relative paths in .env are from the repo root
  esac
fi

if [ -z "$URL_FILE" ] || [ ! -f "$URL_FILE" ]; then
  echo "DATABASE_URL_FILE is not set or the file does not exist. Set it in the repo root .env (see .env.example)." >&2
  exit 1
fi

# Checked without ever printing the URL.
case "$(head -n 1 "$URL_FILE")" in
  *@127.0.0.1:5434/* | *@localhost:5434/*) ;;
  *)
    echo "Refusing to reset: the database URL in $URL_FILE must point at 127.0.0.1:5434 or localhost:5434 (the local podman compose database)." >&2
    exit 1
    ;;
esac

echo "Resetting the local tenant database on port 5434..."
DATABASE_URL_FILE="$URL_FILE" pnpm exec prisma migrate reset
