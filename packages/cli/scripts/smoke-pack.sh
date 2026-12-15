#!/usr/bin/env bash
# Run against the exact tarball that will be published.
set -euo pipefail
tarball=$(realpath "$1")
package=$(cd "$(dirname "$0")/.." && pwd)
project=$(mktemp -d)
trap 'rm -rf "$project"' EXIT
cd "$project"
echo '{"name":"ocf-smoke","private":true}' > package.json
npm install --ignore-scripts --no-audit --no-fund "$tarball"

# Schema loading uses fetch. The installed CLI must work with it disabled.
echo 'globalThis.fetch = () => { throw new Error("Unexpected network request") }' > offline.mjs
export NODE_OPTIONS="--import=./offline.mjs"
ocf=./node_modules/.bin/ocf
echo '{"id":"p1","name":{"legal_name":"A Lee"},"stakeholder_type":"INDIVIDUAL"}' | "$ocf" object STAKEHOLDER > records.jsonl
echo '{"id":"i1","object_type":"ISSUER","legal_name":"Example","formation_date":"2020-01-01","country_of_formation":"US"}' > issuer.json
"$ocf" export records.jsonl --issuer issuer.json --as-of 2024-12-31 --out export
"$ocf" validate export
# A changed file fails its checksum until checksums sets it again.
echo >> export/Stakeholders.ocf.json
if "$ocf" validate export 2> /dev/null; then
  echo "A changed file passed its old checksum" >&2
  exit 1
fi
[ "$("$ocf" checksums export)" = "Updated ./Stakeholders.ocf.json" ]
"$ocf" validate export

# Once published, cleanup errors must never invite a retry of init or add.
cat > cleanup.mjs <<'JS'
import { promises as fs, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
fs.rm = async (...args) => { rmSync(...args); throw new Error("cleanup failed"); };
syncBuiltinESMExports();
JS
for target in cap cap.ocf.zip; do
  node --import=./cleanup.mjs "$ocf" init "$target" --issuer issuer.json --as-of 2024-12-31
  node --import=./cleanup.mjs "$ocf" add "$target" STAKEHOLDER --in records.jsonl > saved.json 2> warnings
  cmp records.jsonl saved.json
  grep -q "Warning: .*cleanup failed" warnings
  "$ocf" list "$target" --type STAKEHOLDER | grep -Ex 'STAKEHOLDER	p1	[.]/Stakeholders(-[0-9a-f-]+)?[.]ocf[.]json'
  "$ocf" validate "$target"
done

# The bundled 1.2.0 schemas have no extension fields. With the checked-out schemas plus those
# fields, check a package without an extension, with a registered one, and with an unregistered one.
support="$package/test/support"
schemas="$project/schemas"
node "$support/extension-schemas.mjs" "$schemas"
"$ocf" export records.jsonl --issuer issuer.json --as-of 2024-12-31 --out current --schema-dir "$schemas"
"$ocf" validate current --schema-dir "$schemas"
node "$support/extend.mjs" current
"$ocf" validate current --schema-dir "$schemas"
"$ocf" validate current --schema-dir "$schemas" --include-extensions --registry-dir "$support/registry"
mkdir empty-registry
echo '{"version":"1.0.0","profiles":[]}' > empty-registry/registry.json
cp "$support/registry/registry.schema.json" empty-registry/
if "$ocf" validate current --schema-dir "$schemas" --include-extensions --registry-dir empty-registry 2> errors.txt; then
  echo "An unregistered extension passed validation" >&2
  exit 1
fi
grep -q "unregistered extension ocf.example 1.0.0" errors.txt
if "$ocf" validate current --include-extensions --registry-dir "$support/registry" 2> errors.txt; then
  echo "The bundled schemas accepted extension fields" >&2
  exit 1
fi
grep -q "/profiles must NOT have additional properties" errors.txt
