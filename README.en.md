# dsh-purge-ios

> This plugin supports **Fish Pocket** only. The drill console and attack package have been removed.

**A dsh-purge port built for Fish Pocket (read-only iOS hosts): fixes `Host backup failed`, needs no jailbreak, and takes effect after one restart.**

**1.8.9-ios.4** · [Download](https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/dsh-purge-ios-1.8.9-ios.4.tgz) · [SHA256](https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/SHA256SUMS.txt) · [Release notes](./docs/releases/1.8.9-ios.4.md) · [中文](./README.md)

The plugin creates a writable copy of a read-only DSH engine in the active profile. It checks dependencies before switching packages and records each switch so an interrupted installation can recover.

## Why this package on iOS

| Scenario | Upstream community build | This package |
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
  <a href="./docs/assets/fish-pocket-ios-3.jpg"><img src="./docs/assets/fish-pocket-ios-3.jpg" width="320" alt="Purge on an iPhone after restarting Fish Pocket. All 339 packages are ready and 58 of 58 applicable disk writes are complete."></a>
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

This repository is **source-available and non-commercial** — not OSI open source:

| Scope | License |
|---|---|
| Upstream 1.8.0 code as-is (panel, patch table, original `core.js` / `index.js`) | MIT, see [`LICENSE`](./LICENSE) |
| Everything added by this fork (`lib/ios/**`, `bin/`, `scripts/`, `test/ios-*`, these docs) | MIT plus additional terms, see [`LICENSE-NONCOMMERCIAL.md`](./LICENSE-NONCOMMERCIAL.md) (Chinese text governs) |

The added parts are **not licensed for any commercial or for-profit use**: no selling, no paid distribution, no use in for-profit products or internal production, no paid hosting / deployment / support / SaaS, no bundling into commercial software, hardware, paid apps or courses, and no monetization through ads, subscriptions or donations. Commercial use requires prior written permission.

**No illegal use**, in any jurisdiction: no unauthorized access to or modification of someone else's devices, systems or data, no circumventing license checks or security mechanisms, no infringement of intellectual property or privacy, no malware, fraud or network attacks.

The MIT grant on upstream code is unaffected by these additional terms and cannot be retroactively narrowed; where the two disagree, the table above decides.

Credits are kept in [`NOTICE.md`](./NOTICE.md), [`CONTRIBUTORS.md`](./CONTRIBUTORS.md) and the `contributors` field of `package.json`.
Before sending a PR, read [`CONTRIBUTING.md`](./CONTRIBUTING.md): `npm run ci` must be green and the four hard constraints must hold.

For use only on machines **you own and are authorized to modify**.

## Support

If `dsh-purge-ios` helped you get DSH patches running on iPhone, consider giving it a **Star** ⭐ or sharing the release with others stuck at `Host backup failed`.
