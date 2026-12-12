# Working in this repository

## What this repository checks

The validators here check that OCF data has the right shape and follows OCF's conventions. Whether
the records of a cap table are valid together is checked by the rules project,
[OCF-Tools](https://github.com/Open-Cap-Table-Coalition/OCF-Tools): that the stakeholder or security
an ID names exists, that a security is outstanding when a transaction acts on it, that quantities
add up, that events happen in a possible order.

Checked here:

-   **Shapes.** A file or a record matches its schema (`utils/schema-utils/OcfValidator.ts`, used by
    `utils/validate.mjs` and the CLI).
-   **Conventions.** Core and extension schemas follow the approved patterns in
    `docs/explainers/DesignPatterns.md`, and every object type has a sample.
-   **Packages.** The manifest's file paths stay inside the package, the files match their
    checksums, and an extension directory holds only the files the manifest lists.
-   **Extension declarations.** What OCIP-0001 §7 asks a validator to check about the extensions a
    manifest declares: each is registered, its status and OCF version requirements are met, the
    profiles it requires are declared, and it declares no object type that the core schemas or
    another extension declares.

One check of records against each other lives here, because only the CLI reads the extension
registry: with `--include-extensions`, each `ObjectReference` in an extension file must name exactly
one record in the package (OCIP-0001 §7). Keep it to that. It does not extend to references in core
files, to plain ID fields such as `stakeholder_id`, or to the rules a profile's specification
defines.

When reviewing, a finding that asks this repository to check whether records are valid together is
out of scope. Say that it belongs in OCF-Tools; do not ask for it here.

## Pull requests

Keep every pull request at or under 800 changed lines, counting additions plus deletions as GitHub
shows them (`gh pr view <number> --json additions,deletions`). A line that main already has counts
twice when it is moved: once removed and once added.

Split larger work into a stack of pull requests, each based on the one before. Each one passes the
checks below on its own and carries the tests for its own code.

## Checks

Run these before pushing:

-   `npm test`
-   `npx tsc --noEmit -p .`
-   `npm run lint` (`npm run lint:fix` formats)
-   `npm run schema:validate-ocf-file-schemas`
-   `npm run schema:validate-example-ocf-files`
-   `npm run schema:validate-all-objects-have-samples`
-   `npm run docs:generate`, committing whatever changes under `docs/schema_markdown`
-   `npm run schema:gen-types -- --out build/ocf.d.ts --fail-on-warnings`
-   `npm run build:ocf-types-python -- --fail-on-warnings`

## Before pushing a change under utils/

`.coderabbit.yaml` holds the rules the reviewer applies, by path. Read the entries for the paths you
changed and check the diff against them.

-   **Test each command where it is run.** A command or flag whose behavior changes gets a Jest test
    that spawns it and asserts its exit status and output, with and without `--test`. A unit test of
    the function behind it does not cover the handler.
-   **Test what the description claims.** Anything the pull request says was checked, such as a
    release tree, has a test.
-   **Treat an OCF file as any JSON at all.** Before reading a field, decide what is reported when
    the value is missing, `null`, an array, the wrong type, or very large. Report at the pointer of
    the value that is wrong. Never print a value from the file unless it is a string, and never
    spread a list from the file into a call.
-   **Print through one place.** Each problem is one line. Escape line breaks where problems are
    printed, not where they are built.
-   **Refuse duplicates when building a lookup from the schemas.** Two schemas that claim one key
    are an error that names both.
-   **Keep what the replaced code reported.** When a rewrite replaces a code path, list what the old
    one caught, per flag, and keep it or say in the description what was dropped. A summary line
    such as "ALL FILES VALID" must be true of every file.
