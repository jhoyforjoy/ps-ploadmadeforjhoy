# PS5 Payloads (jhoy)

Personal source for [PS5 Payload Manager](https://github.com/itsPLK/ps5-payload-manager).

## Usage

In PS5 Payload Manager: **Settings → Manage Sources → Add Source**:

```
https://jhoyforjoy.github.io/ps-ploadmadeforjhoy/payloads.json
```

## How it works

- The `.github/workflows/build.yml` workflow runs hourly, on every push to `main`, and manually from the Actions tab.
- `scripts/build.mjs` reads `projects.json` and, for each project, checks **all** of its GitHub releases (stable, beta, alpha, nightly, experimental...) and picks **only the most recently published one**, regardless of channel.
- Each payload has a single entry with a stable `id` and the version in `version`/`filename`, so Payload Manager detects it as an update.
- Links point directly to the original GitHub release; no binary is re-hosted here.
- `icons.json` stores the icons in the manager's format: it uses itsPLK's mirror icon when available, otherwise an image from the repo or the owner avatar.
- If a project's repository is deleted, renamed or has no published releases, it is skipped with a warning in the workflow log and the rest of the source keeps updating. A missing/renamed asset in an existing release still fails the build so it gets fixed.
- Only `.elf` and `.bin` files are accepted (the limit of the manager's custom-source parser). Releases that only publish `.zip`, `.exfat`, `.ffpfsc`, etc. cannot be included; if a project switches to one of those formats, the build fails as a warning.

## Adding or removing payloads

Edit `projects.json` (one entry per payload, with `repo` and `asset`), commit, and the workflow runs automatically. For icons: an optional `icon` field with an image URL.

## Disclaimer

This is only an index of links to third-party releases. It is not affiliated with the payload authors or with PS5 Payload Manager; all content belongs to its respective authors and is used at your own risk.
