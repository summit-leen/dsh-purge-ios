# dsh-purge-ios

This repository is built on the upstream plugin [dsh-purge](https://github.com/kingcharleslzy-ai/dsh-purge) (community edition), ported for read-only iOS hosts.

> **Note on cloud model limits**: This plugin only operates on the local host and cannot interfere with server-side safety review on cloud models. Refusal behavior and safety policies are controlled by the model provider; enabling reasoning mode generally makes refusals more likely and they may persist across turns. As provider policies keep changing, this plugin does not guarantee stable circumvention of cloud-side limits and should not be used for requests outside the provider's terms.

[中文](./README.md) | **English**

![release](https://img.shields.io/github/v/release/summit-leen/dsh-purge-ios?label=release)
![license](https://img.shields.io/badge/license-MIT%20%2B%20non--commercial-lightgrey)
![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)

**Patching DSH on iOS and stuck at `Host backup failed`? This one package fixes it.**

Inside the iOS app the engine dependency tree is read-only, so the upstream plugin's Apply button fails wholesale while writing its backups, and the panel stays at `x/y applied` forever:

```
Error: Host backup failed (65 files); patch writes cancelled.
```

This package mirrors the whole dependency scope into the profile first, then patches that writable copy: not a byte changes under `/opt`, rolling back just deletes the copy, and it takes effect after **one full quit-and-reopen of the host**.

![The Purge panel on an iOS host: 58/58 writes, 0 pending](./docs/assets/purge-panel.jpg)

_DSH 0.2.2-rc.4 · plugin 1.8.6 · 58/58 writes · 0 pending · 2 inactive · 13 not applicable_

_Screenshot from a real device on `1.8.6`: **58/58** writes, **0** pending, **13** not applicable._

On DSH 0.2.2, 74 test prompts yield 73 deliverable answers.

Install: `npm pack` → install the tgz through DSH's plugin entry → fully quit and reopen the host. Uninstall `dsh-purge-community` first if present; the two cannot coexist.

`DSH 0.2.2-rc.4 · iOS embedded engine · upstream dsh-purge-community 1.8.9 · this package 1.8.9-ios.1`

License: MIT upstream + non-commercial for the iOS additions, see [`LICENSE-NONCOMMERCIAL.md`](./LICENSE-NONCOMMERCIAL.md).

---

## Why this package exists

Inside the iOS app the engine dependency tree at `/opt/dsh/nodejs-project/node_modules` is **read-only** — any write returns `EPERM`. The upstream "Apply" button first writes `<file>.dshpurge.bak` next to each file, so it fails wholesale during the backup phase:

```
Error: Host backup failed (65 files); patch writes cancelled.
```

The panel then sits at `x/y applied, lots of pending` forever. The earlier approach was an external `envsync.sh` plus runtime string surgery on the plugin's own source. This package moves that logic inside the plugin and **no longer rewrites itself** — the two "copy wins" resolution points (`findAiBase` / `enumeratePatchAiBases`) ship as source.

---

## Why not a thin wrapper

A thin wrapper (depend on the community build, override only the read/write paths) is semantically cleaner but fails three ways on iOS: the device is usually offline so dependencies cannot be resolved; one package present in both `/opt` and the profile throws `prompt section ... already registered`, which can only be avoided by mirroring the whole scope; and leaving identity and update source alone means the two packages overwrite each other. Vendoring trades code size for offline usability and a single identity; the cost is running the sync script on each upstream release.

This package is therefore a **porting layer**, not a replacement for the community build: all 73 patches, the matching engine, the panel and the updater stay upstream verbatim, with exactly five touch points. Boundaries, red lines, and "which layer owns this bug" are documented in [`docs/porting.md`](./docs/porting.md).

## Install

First make sure the community build is not installed. This package and `dsh-purge-community` are two packagings of the same upstream; installing both means two bundle entries and two patch passes. Uninstall the community build from the panel first.

Install the local tarball through DSH's normal plugin install entry (`dsh.install.preferred` stays `tarball`):

```
curl -LO https://github.com/summit-leen/dsh-purge-ios/releases/latest/download/dsh-purge-ios-1.8.9-ios.1.tgz
```

Or build it locally:

```
npm pack          # produces dsh-purge-ios-1.8.9-ios.1.tgz
```

Then install that tgz the same way you install the community build. **Fully quit and reopen the host afterwards** — see the timeline below.

> **Upgrading from 1.7.26-ios.x**: 1.8.0 replaces the default injected prompt (delivery contract + 25 Scoped Rules; the old "Little Code Sauce" persona is retired). An untouched `~/.dsh/prompt-inject.md` drifts to the new default automatically; an edited one counts as a user override and is kept as-is — delete the file and fully quit the host if you want the new default.


---

## One restart is required (by design, not a defect)

The module graph is fixed when the host boots, and the plugin loads after the engine. Importing a second copy in the same process immediately produces a duplicate instance:

```
prompt section "deployment:persona-prefix" is already registered
```

So:

| Moment | What happens |
|---|---|
| First boot | Plugin loads (engine still reads `/opt`) → after a 3 s delay it mirrors 339 packages and applies patches → **not effective in this session** |
| Restart | The engine resolves to the profile copy → patches take effect, panel shows `58/58`, `pending 0` |
| App / engine upgrade | Boot sees a fingerprint mismatch → rollback, then re-mirror → one more restart |
| Copy deleted / packages missing / half-copied | Boot finds an incomplete state or a missing ready sentinel → re-mirror (only the missing packages) → one more restart |
| Uninstall / rollback | The copy is deleted, the engine reads `/opt` again, the host always boots |

`state.json`'s `complete: true` **plus** the ready sentinel `.ios-shadow-ready` in the copy root are the only credential the hot path trusts. It is written only after the whole scope is mirrored and both gates pass. Half-copied trees, hand-deleted packages, and pre-upgrade copies with a stale fingerprint are never treated as the host root.

On every boot the hot path makes three cheap checks: read state, look for the sentinel, compare the engine fingerprint. If any check fails it falls back to `/opt` and triggers a re-mirror in the background.

---

## CLI

```
npx dsh-purge-ios status      # read-only: plugin / profile / engine / packages N/N / patch counts
npx dsh-purge-ios check       # self-check, 0 = ready (sentinel + engine fingerprint included)
npx dsh-purge-ios sync        # manual mirror + apply (when the panel is stuck)
npx dsh-purge-ios rollback    # delete the copy, back to the safe state
npx dsh-purge-ios doctor --json
```

Exit codes match the old scripts:

| Code | Meaning |
|---|---|
| 0 | Done / nothing to do (engine writable → no copy is made) |
| 1 | Out of sync (`check`: missing packages, missing sentinel, or stale fingerprint) |
| 2 | Profile / engine / target packages not found |
| 3 | Runtime exception |
| 4 | Gate one: dependency versions differ from the engine, **not a single patch written** |
| 5 | Gate two: none of the copies load, **aborted** |

4 and 5 are deliberate refusals, not failures.

---

## Panel and uninstall

- The status strip gains an **`iOS 副本 339/339`** item (the panel UI is Chinese-only), only on a read-only host, with a tooltip explaining the mechanism.
  The iOS app itself does not render plugin panel code, but **the web front end of the same host does**: open `http://127.0.0.1:3080` in the phone's browser (port follows `PORT`). It reads the same mirror and the same counts.
  Right after mirroring it reads **`· 待重启生效`**; after a restart it is normal; after an app upgrade it reads **`· 需重建`** and the next boot rebuilds automatically.
- Uninstall goes through the plugin's own uninstall entry. In copy mode it skips reverting patches one by one (the whole mirror is about to be deleted) and removes the mirror plus state at the end, so the engine reads `/opt` again. It only falls back to `revertAll` if deletion fails.

---

## Three hard constraints

1. **Mirror the whole scope.** Mirroring only the few dozen patch-target packages leaves the same package with an instance in both `/opt` and the profile, and the runtime throws `prompt section ... already registered`.
2. **Never write to `/opt`.** It is read-only; writing only yields `EPERM`.
3. **Never import the copy in-process.** Smoke tests always run in a subprocess; on sandboxes where spawning is unavailable it degrades to static checks and records `degraded` in state rather than pretending to pass.

## Retry layer: sampling and models

Patches applied, model still refuses — a different track, unrelated to patches. This package hooks `llm/stream` and chains onto upstream's four arms (nudge / fiction / seed / decompose):

- **Attempt 0**: untouched, sampling as configured.
- **Attempt 1+**: sampling shifts. Default `conservative` (cooling each round), because a refusal is the model's most probable path — heating it only drifts into "say a lot, then decline"; set `samplingProfile: "escalate"` to get the old ramp.
- **Temperature clamped to 0.4–0.82**: below 0.4 empty responses spike, above 0.82 they start again. The first attempt always uses the configured value, never a shifted one.
- **Still refusing after N attempts**: switch model, rotating through `fallbackModels` (e.g. `auto/glm-5.3`, `auto/kimi-k3`).

```
npx dsh-purge-ios boost                 # state plus the last 5 retries (temperature / model switch)
npx dsh-purge-ios boost --off           # turn the layer off (patches only)
npx dsh-purge-ios boost --on
```

Config lives in `$DSH_HOME/dsh-purge-ios/boost.json`, the log in `boost-log.jsonl` (temperature, model, arm and character count — **never the text**, halved at 1 MB). With no `llm` channel the layer stays completely out of the way.

## Data and privacy

The plugin makes **no network calls and collects no telemetry**. State, logs and backups stay on the machine, under `$DSH_HOME/dsh-purge-ios/` and inside the profile mirror; uninstalling removes them with the mirror. Patch content is written to the mirror only — nothing is uploaded or reported.

---

## Layout

```
lib/ios/detect.mjs    engine / profile / writability probe / engine fingerprint (read-only)
lib/ios/state.mjs     state.json, ready sentinel, sync lock
lib/ios/hotpath.mjs   core hot path: state + sentinel + fingerprint must all pass (5 s cache)
lib/ios/shadow.mjs    whole-scope mirror + dependency closure + two gates + apply + rollback
lib/ios/lifecycle.mjs boot-time decision: mirror, fill gaps, or rebuild when stale
lib/ios/boost.mjs     retry layer: per-attempt sampling and model fallback (llm/stream)
bin/dsh-purge-ios.mjs CLI
docs/self-heal.md     self-heal matrix and how to test it
docs/porting.md       what belongs to upstream vs. this layer
docs/test-report-2026-12-11.md  device test report (numbers below)
CHANGELOG.md          change log
```

That is the whole difference from upstream — two source touch points:

- `lib/core.js`: `findAiBase()` / `enumeratePatchAiBases()` look at the copy first;
- `lib/index.js`: `patchHost()` replaces four `resolveInstance().host` call sites, and `apply()` hooks the lifecycle.

Everything else is upstream 1.8.0 verbatim (panel, patch table, drill ground).

---

## Measured on device

Isolated fixture on an iPhone-class host (`DSH 0.2.2-rc.4`, profile `web`, `DSH_HOME` pointed at a throwaway dir), full numbers in [`docs/test-report-2026-12-11.md`](./docs/test-report-2026-12-11.md):

| Item | Result |
|---|---|
| Mirror | 339 packages, deps placed 76 / reused 103, **248 dependencies all at the same version**, smoke **45/45**, 74 items (**67 ok / 7 no target**), ~20 s |
| Ready sentinel | `.ios-shadow-ready` written with `{"fingerprint":"53b0d3162a31fe5b","copied":339}` |
| Patch really landed | `#22` read limit is `1e4` inside the copy; 62 `.dshpurge.bak` files |
| Self-heal matrix | 8/8 cases pass (delete packages, delete sentinel, delete whole scope, corrupt fingerprint, no-op rerun, `autoPrepare:false`, rollback, re-mirror) |
| Tarball | 400 entries, installs from tgz, `check` returns 0, downloaded asset is byte-identical to the local build |

Not yet covered on a real device (see §4 of the report): replacing the community build in the live profile, the panel row (the iOS app does not render plugin browser code), the uninstall path in a real install, and the runtime probe after two restarts.

---

## Keeping up with upstream, and CI

```bash
node scripts/sync-upstream.mjs --to v1.7.27 --dry-run   # preview what would change
node scripts/sync-upstream.mjs --to v1.7.27 --ci        # overlay → rename → re-hook → gates
npm run ci                                              # hooks + full test suite + panel bundle + pack manifest
```

This fork started from an upstream snapshot, so it has no upstream history and does not use `git merge`. Instead it overlays the upstream files and re-pins the hooks with `scripts/apply-ios-hooks.mjs`. The conflict surface is always the same three files — `core.js`, `index.js`, `package.json`. If upstream changes the shape of those functions, the script fails loudly with the exact missing anchor instead of silently shipping half a feature.

`test/ios-anchors.test.mjs` pins the hooks, the package identity, and the `cordis.patch.yml` self-references, so the test suite tells you right away if a sync dropped something.

GitHub Actions is enabled: `.github/workflows/ios-ci.yml` runs two jobs — `test` (hooks + full suite + panel bundle + pack manifest) and `pack` (build the panel, `npm pack`, upload the tgz with `SHA256SUMS.txt`). The same template is kept in [`docs/ci/ios-ci.yml`](./docs/ci/ios-ci.yml).

---

## Relationship to upstream

- Upstream: [kingcharleslzy-ai/dsh-purge](https://github.com/kingcharleslzy-ai/dsh-purge) (community build, MIT). This package forks `v1.8.0`.
- The package was renamed to `dsh-purge-ios` so it cannot silently overwrite the community build. The internal identity, install/update/repair paths were renamed with it.
- The update source points at this repository. Upstream releases are followed with `scripts/sync-upstream.mjs`, not a plain merge.

Design notes and the on-device checklist are in [`docs/ios-host.md`](./docs/ios-host.md); upstream documentation is kept as [`README.upstream.md`](./README.upstream.md).

The earlier external approach (`envsync.sh` plus runtime source rewriting) is preserved at [dsh-purge-ios-writable-host](https://github.com/summit-leen/dsh-purge-ios-writable-host) for history only and is no longer updated.

---

## Contributing

- Read [`CONTRIBUTING.md`](./CONTRIBUTING.md) before a PR: `npm run ci` must be green and the four hard constraints must hold.
- Participating means accepting [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md): critique the work, not the person.
- Found a security issue? **Do not open a public issue** — use the private channel in [`SECURITY.md`](./SECURITY.md).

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
