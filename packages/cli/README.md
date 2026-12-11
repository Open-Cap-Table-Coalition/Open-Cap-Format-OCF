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
every other schema:

-   **One schema per definition.** Define each record, each other object and each enum as an entry
    of `definitions`, and use it with `{ "$ref": "#/definitions/<Name>" }`. A property or an array's
    `items` never defines an object or lists allowed values itself. A `$ref` names a definition or a
    core schema's URL, and no definition refers back to itself.
-   **Core schemas.** An extension holds core types and enums. It inherits from core primitives, and
    points to a core object with an `ObjectReference` rather than holding the object. It references
    a versioned core schema by its dispatcher's URL, never by a `versions/` file.
-   **Records.** A record is an object schema that declares `object_type`. It requires `id` and
    `object_type`, and its `id` is a string, declared directly or inherited from the core `Object`
    primitive. Declare the type with a string `const`. A record has no `object_id` property: that
    belongs to a reference.
-   **Where records sit.** A referenceable record is the payload root, or an item of an array in the
    payload's own `properties`. The array's `items` is a `$ref` to the record, or a `oneOf` or
    `anyOf` of `$ref`s. A record nested anywhere else is not found by references.
-   **Renames.** To rename a record type, list the old and new names in the record's `enum` and add
    a rename wrapper: an `allOf` with one `$ref` to the record, and the old name as a `const`.
    Either name then identifies the same records. An `enum` is only for this. Arrays keep listing
    the record; nothing references the wrapper.
-   **Versions.** To change a record's shape, define each version, list them in a version
    dispatcher, and reference the dispatcher from the array's `items`. A payload that is one record
    can be a dispatcher over that record. A payload that holds arrays of records is never versioned
    as a whole; register a new extension version instead.
-   **References.** A reference is a `$ref` to the core `ObjectReference`. To require one target
    type, narrow it:
    `{ "allOf": [{ "$ref": ".../types/ObjectReference.schema.json" }, { "properties": { "object_type": { "const": "TX_STOCK_TRANSFER" } } }] }`.
    This is the only way to narrow a reference. When the type belongs to another extension, list
    that extension in `requires_profiles`.
-   **Requirements.** Extension schemas do not use `if`, `then` or `else`. To require a field only
    for some values, write a rule: a `oneOf` or `anyOf` at the root of the record whose branches
    select a value with `const` and list what it requires. A branch selects on a boolean, or on a
    property that references an enum, and names one of its values. A `dependencies` entry lists
    property names. `required`, rules and `dependencies` name only properties the schema lists.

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
