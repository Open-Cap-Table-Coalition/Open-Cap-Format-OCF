# Working in this repository

## Pull requests

Keep every pull request at or under 800 changed lines, counting additions plus deletions as GitHub
shows them (`gh pr view <number> --json additions,deletions`).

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
