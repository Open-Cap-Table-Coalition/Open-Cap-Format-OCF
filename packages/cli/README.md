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

## Build a package one record at a time

```sh
ocf init ./cap-table --issuer issuer.json --as-of 2024-12-31
ocf add ./cap-table STAKEHOLDER --in person.json
ocf list ./cap-table --type STAKEHOLDER
ocf template TX_STOCK_ISSUANCE > issuance.json
```

`init` accepts a new or empty directory or a new ZIP. `add` takes one record from `--in FILE` or
`--in -` (stdin). Omit `--issuer` or `--in` for prompts. Leave a prompted `id` blank for a UUID.

`template` prints a JSON skeleton with a new UUID for `id`, required fields, constants, and the
minimum number of items in each list. It follows nested rules and includes fields required by other
fields. For each `oneOf` and `anyOf` rule, it prefers the first branch that avoids deprecated
fields. For a choice of schemas, it prefers the first schema that isn't deprecated. If every choice
is deprecated, it keeps the first. For example, a stock plan uses `stock_class_ids` when available
and `stock_class_id` in older releases.

Replace each placeholder with the value you want to save.

-   Replace an entire `$fill` object with a quoted string. For example, change
    `"custom_id": {"$fill": "string"}` to `"custom_id": "CS-1"`. The object makes an unfinished
    field fail validation even when any string would be valid.
-   For a hint like `"<date>"` or `"<INDIVIDUAL|INSTITUTION>"`, supply a date or one of the listed
    values as a JSON string. Keep decimal strings such as `quantity` quoted.
-   Replace `"<integer>"` and `"<boolean>"` with unquoted JSON values. A literal `null` is already a
    value the schema allows.

For the example above, add the completed record with
`ocf add ./cap-table TX_STOCK_ISSUANCE --in issuance.json`.

In a directory, each `add` writes one record to a uniquely named file and appends its path and MD5
to the category's file list. It leaves previous files untouched. An atomic rename of
`Manifest.ocf.json` makes the record visible. In a ZIP, `add` extends the last file for the category
or creates one, updates matching checksums and replaces the archive after validation. Both update
`generated_at` and print the saved JSON record even on cleanup warnings. `list` prints tab-separated
type, ID and file with JSON string escaping for the issuer and core records.

Use one writer in a trusted directory. After an interrupted `add`, run `validate` and check `list`
before retrying a missing record. Once the writer has stopped, move any abandoned `.ocf-…` staging
directory aside. A file left unlisted by an interrupted directory add can stay in place during a
retry. Check the manifest before removing it. Atomic publication assumes a filesystem with atomic
rename and does not guarantee durability after power loss.

The CLI reserves the filename `Manifest.ocf.json` for one package root. Data subfolders are allowed.
Nested packages are unsupported. ZIP paths must be unique and relative, without backslashes or
empty, `.` or `..` segments. ZIP entries ending in `/` must contain no data. `add` preserves these
directories and refuses to replace one with a file. The archive and unpacked data each have a 512
MiB limit. For JSON or JSONL named `*.zip`, use `validate --format json` or
`validate --format jsonl`.

## Update checksums

```sh
ocf checksums ./export
ocf validate ./export
```

After editing a listed file, run `ocf checksums` on the directory. It updates only the `md5` values
in the manifest's `*_files` lists, including `profile_files` and `vendor_extension_files`, and
prints each changed filepath. It preserves formatting and refuses to write through a manifest
symlink. If an entry names the manifest itself, a missing file, a directory or a path outside the
package, nothing is written. Run `ocf validate` afterward to check the schemas.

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
directory or ZIP. They are an error with a single JSON file, stdin or another command.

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
`requires_profiles`; these compare release numbers only, so `1.3.0-alpha+main` satisfies `>=1.3.0`.
The declared extensions' `requires_profiles` must not lead back to the extension that lists them.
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
-   Two records with one type and ID, in core files or in extension files: a reference to them would
    be ambiguous.

Does not require or check:

-   That an extension contains references, or that its references point to core objects.
-   Plain ID fields, such as `"stakeholder_id": "s1"`.
-   Whether references in core files point to existing records.

### Extension schemas

An extension's schema follows OCF's
[approved patterns](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/blob/main/docs/explainers/DesignPatterns.md#approved-patterns),
the same closed list that core schemas follow. The CLI checks the manifest and the core files first.
Then, before it reads any extension file, it checks the schema of each extension the manifest
declares against that list. It reports every violation with the schema location and what to write
instead:

```text
https://example.org/profiles/ocf.example/1.0.0/schema.json#/definitions/Hold/if: OCF schemas do not use if/then/else; state a conditional requirement as a rule (DesignPatterns.md, Approved Patterns)
https://example.org/profiles/ocf.example/1.0.0/schema.json#/properties/holds/items: array items are a $ref, a union of $refs, or { "type": "string" }; define an object as its own schema and reference it with $ref
```

An extension schema is one file. Its root describes the payload, and `definitions` at the root holds
every other schema.
[Extension Schemas](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/blob/main/docs/explainers/DesignPatterns.md#extension-schemas)
in the design patterns says how to write one: how to define a record or an enum, build on a core
schema, rename or version a record, and require a field only for some values. The CLI reads three
things from it:

-   **Records.** A record is an object schema that declares `object_type` with a string `const`, or
    with the `enum` of a rename. It requires `id` and `object_type`, and its `id` is a string:
    declared so, a reference to a string type, or inherited from the core `Object` primitive. A
    record has no `object_id` property: that belongs to a reference.
-   **Where records sit.** A referenceable record is the payload root, or an item of an array in the
    payload's own `properties`. The array's `items` is a `$ref` to the record or to its version
    dispatcher, or a `oneOf` or `anyOf` of such `$ref`s. A record nested anywhere else is not found
    by references. Either name of a renamed record identifies the same records.
-   **References.** A reference is a `$ref` to the core `ObjectReference`. A narrowed reference
    names the one type it may point to. When that type belongs to another extension, list that
    extension in `requires_profiles`.

Every type name a schema declares is reserved, even if no record uses it. Type names must be
distinct across included extensions and core. Graduation is the one exception (OCIP-0001 §5, §9): a
type that a profile's registry entry lists in `superseded_by.object_types` is the core type of that
name, from the OCF release the entry names. Its records share the core type's IDs, under any name
the profile's schema gives the record. A core name the entry does not list is still an error.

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
