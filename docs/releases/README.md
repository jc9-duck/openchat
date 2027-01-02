# Releasing

Only the owner decides when to release. Nothing here costs money beyond the deploy itself: `git`, `gh` and `npm sbom` run on your machine or use GitHub's free releases.

## 1. Prepare the release pull request

1. Go through the [checklist](https://github.com/jc9-duck/conceptchat/issues/273). Finish or waive each item of the MVP definition of done, and say which were waived (#42).
2. Bring the [release notes](v1.0.0.md) up to date, above all the known issues: check them against what is on `main` and what is live. Bring the status in [SECURITY.md](../../SECURITY.md) and the [README](../../README.md#current-status) up to date too.
3. In [CHANGELOG.md](../../CHANGELOG.md), replace "not yet released" with the date.
4. Commit with the marker alone on its own line, on a branch from a current `main`:

   ```bash
   git commit -m "Release 1.0.0 (#42)" -m "Release: major"
   ```

5. Check it: `node infra/version.mjs` must print `"version":"1.0.0"`. A full clone is needed.

The marker is permanent once merged: a revert does not lower the number. Later merges are 1.0.1 and so on, or 1.1.0 for a new feature, as [before](../../CONTRIBUTING.md#version-numbers). A later major release uses the same line.

## 2. Merge and deploy

Merge the pull request (if you squash, keep the marker line). Then, on a clean, current `main`, check the number once more and deploy:

```bash
git switch main && git pull --ff-only
node infra/version.mjs   # must say 1.0.0
if [ -f ~/.config/openchat/google-env.sh ]; then source ~/.config/openchat/google-env.sh; fi
bash infra/deploy.sh
```

The [deploy guide](../../infra/README.md#deploy-or-update) has the rest, including signing in to AWS. The app and `/version.json` should show 1.0.0.

## 3. Make the SBOM

From the commit you are releasing. It reads only the lockfiles, installs nothing and needs npm 10 or later (Node.js 22 has it). Write the files outside the repository; they are not committed.

```bash
out=$(mktemp -d)
for part in web api; do
  (cd "src/$part" && npm sbom --package-lock-only --omit=dev --sbom-format=spdx > "$out/conceptchat-$part.spdx.json")
done
```

Drop `--omit=dev` to list build and test tools too, or use `--sbom-format=cyclonedx` for CycloneDX. The package's own version shows as `0.0.0`: versions come from Git, not `package.json`. OpenTofu providers are not included; `infra/*/.terraform.lock.hcl` records them.

## 4. Tag and publish

Tag the merge commit that was deployed (`commit` in `/version.json`), not a later one, in the same terminal as step 3:

```bash
git tag -a v1.0.0 <merge-commit> -m "ConceptChat 1.0.0"
git push origin v1.0.0
gh release create v1.0.0 --verify-tag --title "ConceptChat 1.0.0" \
  --notes-file docs/releases/v1.0.0.md "$out"/*.spdx.json
```

Add `--draft` to look at it first. The release notes link to files at the `v1.0.0` tag, so those links work once the tag is pushed.
