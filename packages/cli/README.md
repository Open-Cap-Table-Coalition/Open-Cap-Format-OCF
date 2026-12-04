# @open-captable/cli

Author OCF objects for a specific schema release from the command line. The package includes the OCF
1.2.0 schemas and validates offline.

```sh
ocf describe STAKEHOLDER
echo '{"id":"p1","stakeholder_type":"INDIVIDUAL","name":{"legal_name":"A. Lee"}}' | ocf object STAKEHOLDER >> records.jsonl
ocf validate records.jsonl
ocf validate --schema-dir ./schema --format jsonl - < records.jsonl
```

Supply field values on stdin or with `--in file.json`. The object command supplies the discriminator
and emits one compact JSON record after validation. Validation accepts a JSON object, an array, or
one object per nonblank JSONL line. Use `--format jsonl` for JSONL on stdin. Errors go to stderr
with a nonzero exit code. Add `--json` for structured errors.

From a repository checkout with the v1.2.0 tag available, run `npm ci` and `npm test` in
`packages/cli`. Run the built CLI with `node cli.mjs`. The build compiles the repository’s schema
composition and object type routing utilities and packages the pinned release schemas with their
original IDs and notices.

## Assemble an export

```sh
ocf export records.jsonl --issuer issuer.json --as-of 2024-12-31 --out ./export
ocf validate ./export
```

Supply a complete OCF issuer object. The input can also be stdin, a JSON array, or a directory
containing JSON and JSONL files. Directory inputs are read in filename order, skipping the
separately supplied issuer file. Record order is preserved within each category. Use a new or empty
output directory.

The writer stages a manifest and typed files, verifies their schemas and MD5 checksums, then
publishes the directory. Directory validation starts at `Manifest.ocf.json` and checks each
referenced file against its manifest category. Validating an individual OCF file checks its schema
only.

## Extensions

Under OCIP-0001, a manifest can declare coalition profiles (`profiles`, `profile_files`) and vendor
extensions (`vendor_extensions`, `vendor_extension_files`). The bundled 1.2.0 schemas do not have
these fields and reject a manifest that uses them, so select schemas that do:

```sh
ocf validate ./export --schema-ref BRANCH|TAG|SHA
ocf validate ./export --schema-dir ./schema
```

Directory validation checks core schemas and the checksums of listed files offline when using local
schemas. Add `--include-extensions` to check the declarations and payloads against the Coalition's
extensions registry. Without it, a package that declares extensions is still valid, with a warning
on stderr for each extension that was not checked. The checks that need no registry still apply:
each listed extension file must belong to a declared extension, match its checksum, and be JSON, and
every file under `profiles/` and `vendor/` must appear in the corresponding manifest file list. A
symbolic link under either directory is an error. Schemas without the extension fields, such as the
bundled 1.2.0 schemas, do not reserve those directories. The directory validation API accepts
`{ includeExtensions: true }` as the third argument to `verifyDirectory`. Packages that declare no
extensions never read the registry. The flag and the registry options apply only to validating a
directory; with a single file, stdin, or another command they are an error.

```sh
ocf validate ./export --schema-dir ./schema --include-extensions --registry-dir ../OCF-Extensions-DRAFT
ocf validate ./export --schema-dir ./schema --include-extensions --registry-ref 93a5cb06d967e9a0747d3c9a3e65d2889d62d173
```

With registry checks enabled, the CLI uses the latest commit on `main` by default. Use
`--registry-ref` to choose a branch, tag, or full commit SHA. The CLI reads every registry file from
that commit and reports its SHA on stderr as `Registry commit`, or as `registryCommit` with
`--json`. Pass that SHA to `--registry-ref` to repeat a run against the same registry; a full SHA
needs no lookup. Use `--registry-dir` to read a local checkout instead, for offline runs. The
registry's `registry.json` must match the `registry.schema.json` published beside it.

Each extension ID must be declared once, in the list for its namespace (`ocf.` in `profiles`, `com.`
in `vendor_extensions`). A declaration must match a registered id and version. An entry with status
`rejected` is an error. Entries that are `draft`, `review`, `deprecated`, or `superseded` validate
with a warning on stderr. Entries with status `vendor` validate without a warning. With
`--accepted-only` (`acceptedOnly: true` in the API), every entry must have status `accepted`. This
option requires `--include-extensions`. The package's `ocf_version` must satisfy the entry's
`min_ocf_version` and `requires_ocf`, and the manifest must declare every profile in
`requires_profiles`; these compare release numbers only, so `1.2.1-alpha+main` satisfies `>=1.2.1`.
Each listed extension file must satisfy its registered schema. Rules defined only in a profile's
specification, such as lifecycle rules, require separate validation.

With registry checks enabled, the CLI checks object references: any object with a string
`object_type` and a string `object_id`.

Requires:

-   Each reference in an extension file matches a record in the package by type and ID: the issuer,
    a core object, or a record of an included extension. Either name of a renamed core type matches,
    so `TX_PLAN_SECURITY_ISSUANCE` finds a record stored as `TX_EQUITY_COMPENSATION_ISSUANCE`.
-   An extension schema that narrows a reference to another extension’s type lists that extension in
    its registry entry’s `requires_profiles`.

Prohibits:

-   In an extension, a reference to a type that is neither core nor declared by an included
    extension.
-   In a core file, a reference to an extension type.

Does not require or check:

-   That an extension contains references, or that its references point to core objects.
-   Plain ID fields, such as `"stakeholder_id": "s1"`.
-   Whether references in core files point to existing records.

Referenceable extension records occur at the payload root or in a named top-level array. The record
schema requires a string `id` and an `object_type`, directly or through OCF composition. At
`properties.object_type`, use exactly one of a string `const` or an `enum` of strings. The CLI
rejects declarations containing both keywords. Each enum name reserves a distinct type unless an OCF
compatibility wrapper establishes a rename. The wrapper fixes the old name with `const` and
references a replacement whose `enum` accepts both names.

Use inline schemas, bundled record references, OCF file-style lists of record references, or a
version dispatcher over a record's versions. Declare each named array in the payload's own
properties, directly or through `$ref` or `allOf`. The CLI rejects an array of records declared only
in a `oneOf` or `anyOf` branch, as in a version dispatcher over whole payloads. To change a
payload's shape, version each record in its array's `items`, or register a new extension version.
Every declared name is reserved even if a collection is empty or a `oneOf` or `anyOf` branch narrows
the enum. Type names must be distinct across included extensions and core, except when a profile has
graduated to the selected core release under OCIP-0001 §5.

Extension schemas follow the core
[composition rules](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/blob/main/docs/explainers/DesignPatterns.md)
on conditionals. The CLI rejects a schema that uses `if`, `then` or `else`, or a `dependencies`
entry whose value is a schema. A `dependencies` entry lists property names. To require a field only
for some values, write a `oneOf` or `anyOf` rule instead.

## Select schemas

```sh
ocf validate ./export --ocf-version 1.2.0
ocf describe VESTING_TERMS --schema-ref main
ocf describe STAKEHOLDER --schema-ref v1.0.0-b2
ocf export records.jsonl --issuer issuer.json --as-of 2024-12-31 --out ./export --schema-dir ./schema
```

All commands accept one schema source. For `--ocf-version`, the CLI lists schema filenames from the
matching GitHub release tag and downloads their contents from the Coalition’s versioned schema URIs.
For `--schema-ref`, supply a branch (including names containing slashes), tag, or full commit SHA in
the Coalition's OCF GitHub repository. The CLI reports the resolved SHA on stderr and reads every
schema from that commit. References resolve against the selected snapshot even when their declared
IDs point to main or to a release URI.

Complete downloads are cached in `$XDG_CACHE_HOME/open-captable/faker` (default
`~/.cache/open-captable/faker`). A cached release version or full SHA works offline. Named GitHub
refs are resolved on each run so a moving branch picks up new commits.
