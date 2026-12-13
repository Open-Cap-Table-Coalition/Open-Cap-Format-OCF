#!/usr/bin/env bash
# Publish the documentation of OCF tags and branches to gh-pages, one folder
# per version, with mike.
#
#   .github/scripts/publish-docs.sh [--push] REF...
#
# Each REF is a tag such as v1.2.1 or a branch such as main. Its site is built
# from that ref's own mkdocs.yml and docs/, with the MkDocs toolchain installed
# from this checkout's requirements.txt, and lands at /<REF>/. The newest stable
# tag (vX.Y.Z) is also copied to /latest/, where the site root redirects.
#
# The first run on a gh-pages branch without versions.json clears the old,
# unversioned site and publishes every OCF tag that has an mkdocs.yml, so the
# switch is one push.
#
# Without --push the result stays on the local gh-pages branch for review. Run
# it in a scratch clone: it resets the local gh-pages branch and v* tags to the
# remote's, deleting v* tags that exist only locally.
#
# When PUBLISH_DOCS_TOKEN is set, as in the workflow, only the commands that
# reach the remote get it. It is removed from the environment before any build,
# so MkDocs and its plugins never see it.
set -euo pipefail

token=${PUBLISH_DOCS_TOKEN-}
unset PUBLISH_DOCS_TOKEN

push=false
if [[ "${1:-}" == --push ]]; then
  push=true
  shift
fi
if (($# == 0)); then
  echo "usage: $0 [--push] REF..." >&2
  exit 2
fi
requested=("$@")

remote=origin
branch=gh-pages
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"; git worktree prune' EXIT

fail() {
  echo "::error::$*" >&2
  exit 1
}

# Run a git command that reaches the remote, with the token when there is one.
remote_git() {
  if [[ -z "$token" ]]; then
    git "$@"
    return
  fi
  local auth
  auth=$(printf 'x-access-token:%s' "$token" | base64 | tr -d '\n')
  GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader \
    GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $auth" git "$@"
}

# The site's path on its host, such as /Open-Cap-Format-OCF/, for the 404 page.
site_url=$(sed -n 's/^site_url: *//p' mkdocs.yml)
[[ "$site_url" =~ ^https?://[^/]+(/.*)?$ ]] || fail "mkdocs.yml has no site_url"
base_path="${BASH_REMATCH[1]%/}/"

# Set by publish_all on each attempt, from freshly fetched tags.
newest_stable=

# Build one ref's site and commit it to the local gh-pages branch.
publish_ref() {
  local ref=$1 commit title tree
  local aliases=()
  [[ "$ref" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || fail "Not a tag or branch name: $ref"
  case "$ref" in
    latest | schema | index.html | 404.html | versions.json)
      fail "$ref is a reserved path on the site, so it cannot be a version" ;;
  esac
  if commit=$(git rev-parse --verify --quiet "refs/tags/$ref^{commit}"); then
    title=$ref
  elif commit=$(git rev-parse --verify --quiet "refs/remotes/$remote/$ref^{commit}"); then
    title="$ref (unreleased)"
  else
    fail "No tag or branch named $ref"
  fi
  git cat-file -e "$commit:mkdocs.yml" 2>/dev/null ||
    fail "$ref has no mkdocs.yml; it predates the documentation site"
  [[ "$ref" == "$newest_stable" ]] && aliases=(latest)

  tree="$work/tree"
  git worktree add --detach --quiet "$tree" "$commit"
  # Older tags lack the version selector, so every build gets it here. Their
  # generated schema pages are committed, so no Node toolchain is needed.
  cat >"$tree/mkdocs.versioned.yml" <<EOF
INHERIT: mkdocs.yml
extra:
  version:
    provider: mike
    alias: true
exclude_docs: |
  hooks.py
  __pycache__/
EOF
  echo "Publishing $ref ($commit) as \"$title\"${aliases:+ with alias ${aliases[*]}}"
  (cd "$tree" && NO_MKDOCS_2_WARNING=1 mike deploy \
    --config-file mkdocs.versioned.yml --remote "$remote" --branch "$branch" \
    --alias-type copy --update-aliases --title "$title" "$ref" "${aliases[@]}")
  git worktree remove --force "$tree"
}

# Keep a copy of the latest release's schemas at /schema/, where the unversioned
# site served them, and send other unversioned links to /latest/.
finish_root() {
  local pages="$work/pages" versions
  versions=$(git show "$branch:versions.json")
  if [[ "$versions" == *'"latest"'* ]] && ! git cat-file -e "$branch:index.html" 2>/dev/null; then
    mike set-default --remote "$remote" --branch "$branch" latest
  fi
  git worktree add --quiet "$pages" "$branch"
  sed "s|__BASE_PATH__|$base_path|g" "$here/docs-404.html" >"$pages/404.html"
  rm -rf "$pages/schema"
  [[ -d "$pages/latest/schema" ]] && cp -R "$pages/latest/schema" "$pages/schema"
  git -C "$pages" add --all
  if ! git -C "$pages" diff --cached --quiet; then
    git -C "$pages" commit --quiet --no-verify \
      -m "Serve the latest release's schemas and redirect unversioned links"
  fi
  git worktree remove --force "$pages"
}

publish_all() {
  local refs=("${requested[@]}") ref remote_head
  # Read gh-pages first, then the tags, on every attempt. A tag is pushed
  # before its documentation is published, so every publish this attempt
  # builds on comes with its tag, and /latest/ never moves back to an older
  # one. A publish after this read makes the push fail and the attempt retry.
  git update-ref -d "refs/heads/$branch"
  remote_head=$(remote_git ls-remote --heads "$remote" "refs/heads/$branch")
  if [[ -n "$remote_head" ]]; then
    remote_git fetch --quiet "$remote" "+refs/heads/$branch:refs/remotes/$remote/$branch"
    git update-ref "refs/heads/$branch" "refs/remotes/$remote/$branch"
  fi
  # --prune drops v* tags deleted on the remote, so republishing the previous
  # release after a bad tag is removed moves /latest/ back to it.
  remote_git fetch --quiet --force --prune "$remote" \
    "+refs/heads/main:refs/remotes/$remote/main" "+refs/tags/v*:refs/tags/v*"
  newest_stable=$(git tag --list 'v*' --sort=-v:refname |
    grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1 || true)
  if ! git cat-file -e "$branch:versions.json" 2>/dev/null; then
    echo "No versions.json on $branch: publishing every OCF tag with an mkdocs.yml"
    if git rev-parse --verify --quiet "refs/heads/$branch" >/dev/null; then
      git update-ref "refs/heads/$branch" "$(git commit-tree "$(git mktree </dev/null)" \
        -p "$branch" -m "Remove the unversioned site before publishing versioned docs")"
    fi
    for ref in $(git tag --list 'v*' --sort=v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+(-|$)'); do
      git cat-file -e "$ref:mkdocs.yml" 2>/dev/null && refs=("$ref" "${refs[@]}")
    done
  fi
  # Publish each ref once, in the order given.
  local seen=" "
  for ref in "${refs[@]}"; do
    [[ "$seen" == *" $ref "* ]] && continue
    seen+="$ref "
    publish_ref "$ref"
  done
  finish_root
}

# Another run may push gh-pages while this one builds, and mike never forces a
# push. Start again from the remote branch until the push goes through.
for attempt in 1 2 3; do
  publish_all
  $push || exit 0
  remote_git push --quiet "$remote" "$branch" && exit 0
  echo "Push of $branch failed on attempt $attempt; publishing again from $remote"
done
fail "Could not push $branch after 3 attempts"
