# dsh-purge-ios

Version **1.8.9-ios.3** is an iOS stability preview. It stages the read-only DSH engine in a writable profile, checks the staged packages and publishes a recovery journal before switching packages. The drill console, its skills and its tool installer are not included.

Use a separate test profile. Back it up before upgrading. Download the [tarball](https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.3/dsh-purge-ios-1.8.9-ios.3.tgz), verify the SHA256 digest and install it through DSH. Wait until the mirror is ready, then quit and reopen the host. Disk checks cannot verify a live session. This preview has not been tested on a physical iPhone.

The web panel offers diagnostics, repair and rollback. Manual rollback pauses automatic preparation. Run dsh-purge-ios sync to resume. Legacy mirrors lack ownership records. Rolling back a migrated profile may restore an older mirror.

Update checks contact remote services and can be disabled in settings. Automatic installation is off by default.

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
