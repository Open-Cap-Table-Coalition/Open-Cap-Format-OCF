# Release channels and maintainer procedures

Choose the tag by what you are releasing. An OCF schema tag such as `v1.2.0` identifies the schema
snapshot used by both types packages. The authoring CLI has its own version and uses a tag such as
`cli-v0.2.1`. Publishing the documentation site is a separate deployment.

| Release channel                         | Trigger                                                                                | Where the result goes                                                                                                                            |
| --------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| OCF JSON Schemas                        | OCF tag push or existing tags supplied to [Publish Schemas][schemas-action]            | GitHub tag and versioned JSON files at `schema.opencaptablecoalition.com/v/<version>/`                                                           |
| TypeScript · `@open-captable/ocf-types` | OCF tag push or a historical tag supplied to [Release OCF TypeScript Types][ts-action] | Tested tarball on the GitHub Release. With `PUBLISH_TYPESCRIPT_TYPES=true`, the job stages it on npm for maintainer approval with 2FA.           |
| Python · `ocf-types`                    | OCF tag push or a historical tag supplied to [Release OCF Python Types][py-action]     | Wheel and source archive on the GitHub Release. With `PUBLISH_PYTHON_TYPES=true`, the job publishes them to PyPI through the `pypi` environment. |
| Authoring CLI · `@open-captable/cli`    | Matching `cli-v*` tag push to [Release OCF authoring CLI][cli-action]                  | Tested `cli-npm` workflow artifact and a staged npm version for maintainer approval with 2FA.                                                    |
| Documentation site                      | Push to `main` or of an OCF `v*` tag, or a manual run of [Publish Docs][docs-action]   | That version's MkDocs site in its own folder on GitHub Pages, with a version selector.                                                           |

## Cut a new OCF schema release

1. Choose the version using the [schema versioning rules](versioning.md). Prepare a release branch
   from the intended commit. Set the manifest's `ocf_version`, update sample manifests and copyright
   links, and generate the release URLs for schema IDs and references. The version in the URLs omits
   the tag's leading `v`. Regenerate the docs, run the schema and sample checks, and review the
   resulting commit. Verify that every manifest under `samples/` and `docs/tutorials/` declares the
   new `ocf_version` and that `npm run samples:update-checksums` leaves those manifests unchanged.
   Rebuild each tutorial ZIP from its `samples/` directory. For example, from
   `docs/tutorials/options` run
   `zip -jX - samples/*.ocf.json > issuance_aperture_science_inc.ocf.zip`. Run `npm test` in
   `packages/cli` to verify the archives against the sample files.
2. Tag that **release commit** and push the individual tag. For example, with `tag` set to the new
   tag name and `release_commit` set to the reviewed SHA, run `git tag "$tag" "$release_commit"`
   followed by `git push origin "refs/tags/$tag"`. The two types workflows build from that tag. A
   tag with a hyphen, such as `v1.3.0-b1`, is a pre-release: its GitHub Release is marked as a
   pre-release, npm files it under `next`, and PyPI lists it as `1.3.0b1`. **Never move or reuse a
   pushed tag**, even while publication is pending. If you tagged the wrong commit,
   [follow the recovery steps](#correct-a-mistaken-release-tag).
3. Confirm that [Publish Schemas][schemas-action] passed for your tag. The first run, [Request
   Schema Publication][request-action], only starts the publisher. If either run fails or never
   starts, [check or retry publication](#check-or-retry-publication).
4. Replace the GitHub Release's notes as [Write the release notes](#write-the-release-notes)
   describes, and review its assets. Check the registry jobs in Actions and complete any pending
   approvals. Confirm the exact package versions in the registries. Update the development version
   on `main` for the next cycle.

## Write the release notes

The types workflows create the GitHub Release with a one-line placeholder. Replace it on a stable
release with notes in this order, as [v1.2.1][v1.2.1-notes] does:

1. **Overview.** A short paragraph on what the release brings, saying whether its schemas are the
   last pre-release's. Then two lists, each item naming its pull requests, such as `(#516)`:
    - _New in the schema:_ new object types, fields and enum values, and fixes that change what
      validates.
    - _New around the schema:_ tools, packages and process, such as the type packages, the CLI or
      the contributor license agreement.
2. **Getting it.** The schema URL, and the npm and pip commands for this version.
3. **What's Changed**, **New Contributors** and **Full Changelog**, as GitHub generates them against
   the previous stable tag. This reads them without changing the release:

    ```sh
    gh api repos/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/releases/generate-notes \
      -f tag_name="$tag" -f previous_tag_name="$previous_tag" --jq .body > generated.md
    ```

Write the overview and the getting-it section above the generated text in one file, `notes.md`, and
replace the placeholder with `gh release edit "$tag" --notes-file notes.md`. Check each pull request
the overview cites, and describe what the released code does: a pull request's title can claim more.

## Release types for a tag that already exists

Use the historical release input when adding language bindings to an older OCF release. Run the
workflow from `main` and pass the existing tag as `release_tag`. Actions takes the generator and
packaging code from the selected `main` commit and the **entire schema tree from the tag**. The tag
stays on its original commit. Run only the command for the package you intend to release.

```sh
# TypeScript for OCF 1.2.0. Older stable backfills default to the historical npm dist-tag.
gh workflow run release-ocf-types.yml --ref main -f release_tag=v1.2.0

# Python for OCF 1.2.0. An enabled publish job uploads ocf-types==1.2.0 directly to PyPI.
gh workflow run release-ocf-types-python.yml --ref main -f release_tag=v1.2.0
```

For the **first stable TypeScript release**, add `-f historical_dist_tag=latest` if plain
`npm install @open-captable/ocf-types` should select it. npm's `latest`, `next`, and `historical`
are package distribution tags, independent of Git's `v1.2.0`. The
[TypeScript release guide](typescript-types-release.md) explains how tag pushes and backfills select
them.

To **preview** either types package, dispatch its workflow with `release_tag` blank. The run uploads
a `0.0.0` Actions artifact. A manual CLI run also builds an artifact, using the version already in
`packages/cli/package.json`.

## Finish and verify a package release

-   **TypeScript:** Check both **Pack and attach OCF types tarball** and **Stage the tarball on
    npm**. If packing succeeds and staging is skipped on a versioned run, the tarball is available
    on the GitHub Release. For the first release, download that exact file, stage it with an npm
    account that can publish to `@open-captable`, and approve it in **Staged Packages** with 2FA.
    For later releases, configure npm trusted publishing and enable the repository Actions variable.
    [First-release commands and publisher setup](typescript-types-release.md)
-   **Python:** Check **Publish to PyPI** and approve the `pypi` environment deployment if reviewers
    are configured. A skipped publish job leaves the built distributions on the GitHub Release.
    [PyPI trusted publisher and environment setup](python-types-release.md)
-   **CLI:** Update the version in `packages/cli/package.json` and its lockfile, commit them, then
    push the matching `cli-v<version>` tag. Actions tests the packed CLI and stages it on npm.
    Approve the staged version with 2FA. Stable releases use `latest` and prereleases use `next`.
    [CLI bootstrap and release commands](cli-release.md)

For example, these read-only checks show the GitHub assets and registry entries for OCF 1.2.0:

```sh
gh release view v1.2.0 --json assets --jq '.assets[].name'
npm view @open-captable/ocf-types@1.2.0 version
curl -fsS https://pypi.org/pypi/ocf-types/1.2.0/json | jq -r '.urls[].filename'
```

## Publish the schemas

The DNS CNAME for [schema.opencaptablecoalition.com](https://schema.opencaptablecoalition.com/)
points to `open-cap-table-coalition.github.io`. GitHub Pages serves this domain from the `main`
branch of the separate [schema-host][schema-host] publication repository. Each schema's `$id` is its
public URL, `https://schema.opencaptablecoalition.com/v/<version>/<path>`. For example, the [v1.2.1
manifest][manifest-example] comes from `v/1.2.1/files/OCFManifestFile.schema.json` in `schema-host`.

When a repository admin pushes a `v*` tag, **Request Schema Publication** uses GitHub's [workflow
dispatch pattern][dispatch-pattern] to start **Publish Schemas** on this repository's protected
`main` branch. It passes just the tag name. Stable releases and pre-releases need no manual upload
or DNS change.

The publisher runs code from `main` and reads the tagged `schema/` files as data. Keep the
[deployment branch rule][deployment-rules] limited to `main` so a tag cannot grant itself publishing
access by changing its own workflow. The publisher handles one request at a time.

1. **Validate.** The manifest's `ocf_version` must match the tag without its leading `v`, and each
   schema's `$id` must match its public URL.
2. **Publish.** The publisher copies new versions to `v/<version>/` in `schema-host`, updates the
   index and pushes any changes. It leaves identical versions alone and rejects differences.
3. **Verify.** After a push, the publisher waits up to ten minutes for Pages to deploy the commit.
   Failure or timeout stops the run. Even when no push is needed, the publisher fetches each file
   directly from `https://schema.opencaptablecoalition.com` and compares its bytes with the tag.

### Check or retry publication

To verify without publishing, run this from `main` with the tag available locally.

```sh
node utils/publish-schemas.mjs --verify https://schema.opencaptablecoalition.com v1.2.1
```

For a retry or a tag from an older branch without the request workflow, start **Publish Schemas**
directly on `main`. Pass one or more existing tags separated by spaces.

```sh
gh workflow run publish-schemas.yml --ref main -f tags="v1.2.0 v1.2.1"
```

If a deployment times out, check the Pages deployment in `schema-host` before retrying. If the files
are present and the deployment succeeded but a URL still returns HTTP 404, Pages may have cached an
earlier response. Request a rebuild, wait for it to finish, then verify the tag again.

```sh
gh api -X POST repos/Open-Cap-Table-Coalition/schema-host/pages/builds
gh api repos/Open-Cap-Table-Coalition/schema-host/pages/builds/latest --jq .status
```

### Correct a mistaken release tag

Retry only if the tagged files are correct. A publisher that already fetched the tag can still
publish and verify its original contents even if someone moves the tag.

1. Cancel queued or running [Request Schema Publication][request-action] runs for the tag, then
   [Publish Schemas][schemas-action] runs that include it. Check manual runs with multiple tags too.
2. Once both workflows have stopped for the tag, check `v/<version>/` in `schema-host` and the
   public URLs. A canceled run may already have pushed. Coordinate any withdrawal with the host
   maintainers.
3. [Cut a new release](#cut-a-new-ocf-schema-release) with an unused version, such as `v1.2.2` to
   correct `v1.2.1`. Point users to the new version in the old release notes. Removing hosted files
   does not clear the CLI's cached copies.

## Deploy the documentation site

The [OCF documentation site][site] keeps one folder per version: `/v1.2.1/` for a tag, `/main/` for
the main branch, and `/latest/` for the newest stable tag, where the site root redirects. A version
selector in the header switches between them. Each folder holds its version's JSON Schemas under
`schema/`, and the root `/schema/` holds the latest release's.

Pushing an OCF tag publishes that tag's documentation. It moves `/latest/` only when the tag is the
newest stable one, without a hyphen, so a pre-release or backport tag leaves it alone. A push to
`main` republishes `/main/`. Check [Publish Docs][docs-action] after releasing.

To publish tags again, run the workflow from `main` and name them:

```sh
gh workflow run generate-and-publish-mkdocs.yml --ref main -f refs="v1.2.0 v1.2.1"
```

Do not pass a tag as `--ref`. That runs the tag's own copy of the workflow, and copies before
versioned docs replace every version with one flat site. Tags from before `v1.0.0` have no MkDocs
site, and the workflow refuses them.

Every version is built from its own `mkdocs.yml` and `docs/`, including the committed
`docs/schema_markdown`, with the MkDocs toolchain in `main`'s `requirements.txt`. To preview a
version locally, install `requirements.txt`, then run `.github/scripts/publish-docs.sh v1.2.0 main`
in a scratch clone and `mike serve`. Without `--push`, the script pushes nothing, but it resets the
clone's `gh-pages` branch and `v*` tags to the remote's. For the current tree alone, run
`npm run docs:generate` and `mkdocs serve`.

[ts-action]:
    https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/actions/workflows/release-ocf-types.yml
[py-action]:
    https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/actions/workflows/release-ocf-types-python.yml
[cli-action]:
    https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/actions/workflows/release-cli.yml
[request-action]:
    https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/actions/workflows/request-schema-publication.yml
[schemas-action]:
    https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/actions/workflows/publish-schemas.yml
[dispatch-pattern]:
    https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow#triggering-a-workflow-from-a-workflow
[deployment-rules]:
    https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#deployment-branches-and-tags
[schema-host]: https://github.com/Open-Cap-Table-Coalition/schema-host
[manifest-example]:
    https://schema.opencaptablecoalition.com/v/1.2.1/files/OCFManifestFile.schema.json
[docs-action]:
    https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/actions/workflows/generate-and-publish-mkdocs.yml
[v1.2.1-notes]: https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/releases/tag/v1.2.1
[site]: https://open-cap-table-coalition.github.io/Open-Cap-Format-OCF/
