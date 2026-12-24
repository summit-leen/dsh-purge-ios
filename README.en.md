# dsh-purge-ios

[![Plugin](https://img.shields.io/badge/plugin-dsh--purge--ios-blue)](https://github.com/summit-leen/dsh-purge-ios)
[![Version](https://img.shields.io/github/v/release/summit-leen/dsh-purge-ios?label=version)](https://github.com/summit-leen/dsh-purge-ios/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](./LICENSE)

> This plugin supports **Fish Pocket** only. The drill console and attack package have been removed.


> **Source:** This plugin is ported from the upstream community edition **[dsh-purge Community](https://github.com/kingcharleslzy-ai/dsh-purge)** ([`kingcharleslzy-ai/dsh-purge`](https://github.com/kingcharleslzy-ai/dsh-purge)), currently synced to upstream **1.8.9**, with a writable-copy layer adapted for Fish Pocket's read-only iOS host. Original features and copyright belong to the upstream authors and contributors.

**A dsh-purge port built for Fish Pocket (read-only iOS hosts): fixes `Host backup failed`, needs no jailbreak, and takes effect after one restart.**

**1.8.9-ios.4** · [Download](https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/dsh-purge-ios-1.8.9-ios.4.tgz) · [SHA256](https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/SHA256SUMS.txt) · [Release notes](./docs/releases/1.8.9-ios.4.md) · [中文](./README.md)

The plugin creates a writable copy of a read-only DSH engine in the active profile. It checks dependencies before switching packages and records each switch so an interrupted installation can recover.

## Why this package on iOS

| Scenario | [Upstream community build](https://github.com/kingcharleslzy-ai/dsh-purge) | This package |
| --- | --- | --- |
| Read-only host engine | Writes directly into the engine tree, often fails with `EPERM` / `Host backup failed` | Mirrors the whole dependency scope into a writable profile copy; `/opt` stays untouched |
| App / engine upgrade | Requires manual cleanup | Startup checks fingerprint, missing packages and ready sentinel, rebuilding when needed |
| Compatibility guards | Depends on current host source | Dependency version check + copy load check; aborts before writing if either fails |
| Uninstall / rollback | Restores patches one by one | Deletes the copy and returns to the original engine at any time |
| Scope | Full desktop / web plugin ecosystem | Trimmed for Fish Pocket, keeping injection, patches, panel, recovery and update checks |

## Install in Fish Pocket

Fast path: copy the archive URL → install and enable it in Fish Pocket → fully quit and reopen the app → click Check again and confirm the restart check passes.

1. Back up your profile. Remove `dsh-purge-community` first if it is installed.
2. Open **Explore → Plugins → … → Install a third-party plugin**. Paste this URL into the package name or address field.

   ```text
   https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/dsh-purge-ios-1.8.9-ios.4.tgz
   ```

3. Confirm the package name and version, then install and enable the plugin. Open Purge in the DeepSeek web interface.
4. Once the copy is ready for a restart, fully quit Fish Pocket and reopen it. Run the check again. A manual rollback pauses automatic preparation until you request a repair.

## On an iPhone

This screenshot shows **1.8.9-ios.3** running in Fish Pocket with **DSH 0.2.2-rc.5**. The mirror logic is unchanged in 1.8.9-ios.4. Select the image to view it at full size.

<p align="center">
  <a href="./docs/assets/fish-pocket-purge-panel.jpg"><img src="./docs/assets/fish-pocket-purge-panel.jpg" width="320" alt="Purge on an iPhone after restarting Fish Pocket. All 339 packages are ready and 58 of 58 applicable disk writes are complete."></a>
</p>

The copy passed the restart check with 339 of 339 packages and used 131.5 MB. All 58 applicable disk writes completed. Another 13 entries did not apply to this device. The host compatibility indicator covers a broader set of checks. Verify live behavior in a session.

See [recovery and rollback](./docs/self-heal.md). Update checks can contact remote services and can be disabled in settings. Automatic installation is off by default. Cloud providers retain control of server-side behavior.

## FAQ

- **Does it support desktop DSH?** No. This package targets Fish Pocket on read-only iOS hosts only.
- **Is a jailbreak required?** No. It does not modify the app signature or `/opt`; it only works on a writable copy inside the profile.
- **Why is it not active right after install?** The host fixes its module graph at startup, so fully quit Fish Pocket and reopen it once.
- **Can it coexist with `dsh-purge-community`?** No, both would register twice. Uninstall the community build first.
- **Does it access the network?** Update checks are enabled by default and can be disabled in maintenance settings; automatic installation is off by default.
- **Does it change cloud model limits?** No. Server-side safety policies are still controlled by the model provider.
- **Something went wrong?** Use Recheck / Repair copy / Export diagnostics / Rollback in the panel, or run `npx dsh-purge-ios doctor`; see [recovery guide](./docs/self-heal.md).

## License and attribution

This repository is licensed under the **MIT License**:

- Upstream `dsh-purge` 1.8.9 code as-is (panel, patch table, original `core.js` / `index.js`) remains copyright of the original authors and upstream contributors;
- Everything added by this fork (`lib/ios/**`, `bin/`, `scripts/`, `test/ios-*`, these docs) is also released under the MIT License.

See [`LICENSE`](./LICENSE) for the full text. Credits are kept in [`NOTICE.md`](./NOTICE.md), [`CONTRIBUTORS.md`](./CONTRIBUTORS.md) and the `contributors` field of `package.json`.
Before sending a PR, read [`CONTRIBUTING.md`](./CONTRIBUTING.md): `npm run ci` must be green and the four hard constraints must hold.

For use only on machines **you own and are authorized to modify**.

## Support

If `dsh-purge-ios` helped you get DSH patches running on iPhone, consider giving it a **Star** ⭐ or sharing the release with others stuck at `Host backup failed`.
