# Landing dsh-purge patches on iOS (read-only engine tree)

[中文](./README.md) | **English**

> **Patches never stick on your iOS host? One command lays them down — zero changes to the originals, one command to roll back.**

```bash
curl -fsSL https://raw.githubusercontent.com/summit-leen/dsh-purge-ios-writable-host/main/envsync.sh -o /tmp/envsync.sh
bash /tmp/envsync.sh --check && bash /tmp/envsync.sh
```

> Tested: DSH `0.2.2-rc.4` · iOS embedded engine · `dsh-purge-community` 1.7.24 / 1.7.26
> Result: started at `5/69 applied, 59 pending` (1.7.24) and `7/57 applied, 49 pending` (1.7.26) → everything landed (**`58/58`**, **`57/57`**, pending 0), with **zero bytes changed** in the read-only install tree.
>
> Summary: **don't touch the read-only tree — change which copy gets read. But the copy must be flattened for the whole scope, otherwise the same package ends up with two instances.**

<img src="./docs/assets/purge-panel.jpg" width="420" alt="Purge panel: 58/58 patches written to the host, 0 pending, 14 not applicable">

*The panel on a real iOS host (DSH `0.2.2-rc.4`, plugin 1.7.26): 58/58 written to the host, 0 pending, 14 not applicable on this platform.*

---

## 1. The problem: `EPERM`, not `EROFS`

When DSH runs inside an iOS app, its engine dependency tree lives at `/opt/dsh/nodejs-project/node_modules` and is **read-only**:

```bash
$ stat -c '%n %A' /opt/dsh/nodejs-project/node_modules/@deepseek-ai
.../@deepseek-ai drwxr-xr-x        # 40755 — looks writable

$ touch .../@deepseek-ai/.probe
touch: cannot touch '.../.probe': EPERM     # EPERM (policy layer), not EROFS (mount)
```

Before writing a patch, the plugin drops a `<file>.dshpurge.bak` next to each source file, so the backup phase fails wholesale:

```
Error: Host backup failed (65 files); patch writes cancelled.
```

That is why the panel sits at `x/y applied, lots of pending` forever, and pressing "Apply" changes nothing.

---

## 2. The approach

The engine's own resolution rule: **a copy inside the profile is found first** (`runtime/module-redirects.mjs`: *A copy the profile installed itself still wins, being found first*).

So copy the entire `@deepseek-ai` / `@earendil-works` scope into the writable `$DSH_HOME/profiles/<name>/node_modules`, patch the copy, and let the engine read the copy. The originals stay untouched; rolling back means deleting the copy.

**The critical constraint (we learned it the hard way)**: the copy must be flattened for the **whole scope**. Copying only part of it — say, only the 45 packages that are patch targets — leaves the same package with a module instance in `/opt` and another in the profile, and at runtime you get:

```
prompt section "deployment:persona-prefix" is already registered
```

The reason: `dsh-persona`'s prompt section name is globally unique, and two instances each register it once. Details in §8.

---

## 3. Quick start in 30 seconds

```bash
# 1) Read-only check (works offline too, see §7)
curl -fsSL https://raw.githubusercontent.com/summit-leen/dsh-purge-ios-writable-host/main/envsync.sh -o /tmp/envsync.sh
bash /tmp/envsync.sh --check

# 2) Land it (whole-scope flatten + two gates + patching)
bash /tmp/envsync.sh

# 3) Fully quit the host app and reopen it (the plugin caches the target root in-process)
```

There is exactly one prerequisite: **the `dsh-purge` plugin is already installed in the profile** (`$DSH_HOME/profiles/web/node_modules/dsh-purge-community` exists).

---

## 4. Hand it to an agent (copy the whole block)

Paste the block below to an agent on your own machine. It contains the four steps, the expected output and the stop conditions, so you don't have to explain anything else.

```
My DSH runs inside iOS and dsh-purge's patches never land. Do the four steps below in order — don't skip, don't edit files on your own:

[1] Read-only inspection: what patches exist on this machine, what they're called, what state they're in
curl -fsSL https://raw.githubusercontent.com/summit-leen/dsh-purge-ios-writable-host/main/tools/patch-report.mjs -o /tmp/patch-report.mjs
node /tmp/patch-report.mjs
How to read it:
- host root is /opt/... -> not flattened yet, continue with step 2
- host root is ~/profiles/... with pending 0 and drifted 0 -> already done, go straight to step 4
- host root is ~/profiles/... but pending > 0 -> also do step 2

[2] Land it (whole-scope flatten; don't open a chat window while it runs)
curl -fsSL https://raw.githubusercontent.com/summit-leen/dsh-purge-ios-writable-host/main/envsync.sh -o /tmp/envsync.sh
bash /tmp/envsync.sh --check
bash /tmp/envsync.sh
Expect to see: N packages to flatten (whole scope) -> [1/5] N packages copied -> [2/5] K deps, all same version -> [3/5] N loadable -> [5/5] summary line.
Only exit code 0 means done; on 4 / 5 / 3 stop, don't retry, paste the raw output back.

[3] Restart the host
I will swipe the app away and reopen it by hand (you cannot restart this app).

[4] Three self-checks; if any fails, stop and paste the output
node /tmp/patch-report.mjs      # expect: host root points at ~/profiles/..., pending 0, drifted 0
bash /tmp/envsync.sh --check    # expect: N/N packages, resolve entry / panel entry aligned, exit code 0
grep -rl 'dsh-purge' /opt/dsh/nodejs-project/node_modules/@deepseek-ai | wc -l   # expect 0

Finally paste back: plugin version / host root / [1/5] copied package count / [3/5] loadable count / [5/5] summary line / the three self-check results.
If opening a chat throws "prompt section ... already registered", immediately run bash /tmp/envsync.sh --rollback and send me the error.
```

The repo root also has [`AGENTS.md`](./AGENTS.md) — the same runbook written for agents (including fallback download paths for flaky networks), which the agent can read directly.

---

## 5. Doing it by hand

If you'd rather not let an agent touch it, run the four steps yourself.

### 5.1 Inspect

```bash
curl -fsSL https://raw.githubusercontent.com/summit-leen/dsh-purge-ios-writable-host/main/tools/patch-report.mjs -o /tmp/patch-report.mjs
node /tmp/patch-report.mjs
```

The output looks like this (patch names come from **the local plugin**, not a snapshot, so a different version won't go out of sync — the field labels are Chinese):

```
插件 dsh-purge-community 1.7.24                       <- plugin
宿主根 /home/xxx/.dsh/profiles/web/node_modules/@deepseek-ai  引擎 0.2.2-rc.4
                                                      <- host root ... engine
自检 ok  needsApply=false                              <- self-check ok
插件计数 applied 58/58  pending 0  na 12  skipped 1  disabled 2  missing_file 0
                                                      <- plugin counts
[pending] …
[absent] 9                                             <- absent
  #28  LIANGSHEN_PHASE1_KEEP_INJECT   Prompt
```

`--json` for machine consumption; `--only pending,drifted` to look only at what hasn't landed.

### 5.2 Land it

```bash
curl -fsSL https://raw.githubusercontent.com/summit-leen/dsh-purge-ios-writable-host/main/envsync.sh -o /tmp/envsync.sh
bash /tmp/envsync.sh --check     # read-only: packages x/339, both entries aligned?
bash /tmp/envsync.sh             # actually land it
```

Expected output (again, the script speaks Chinese — the meanings are annotated below):

```
待铺包体 339 个（整 scope）        # 339 packages to flatten (whole scope)
[1/5] 新复制包体 339 个，依赖落位 76 个，沿用现有 103 个
                                 # 339 copied, 76 deps placed, 103 reused
[2/5] 247 条依赖，全部同版          # 247 deps, all same version
[3/5] 可加载 45 个                 # 45 loadable
[4/5] 对齐插件解析入口 ... core.js / index.js   # resolve entry aligned
[5/5] 共 74 项，正常 64，无目标 10  # 74 items, 64 OK, 10 without target
完成。若界面数字未更新，重开宿主应用后生效。      # done; reopen the host app
```

(The item count in `[5/5]` varies with plugin version and surface: 74 for 1.7.24, 57 for 1.7.26 — both are correct.)

### 5.3 Restart

Swipe the app away and reopen it. The plugin caches the target root in-process, so nothing takes effect without a restart.

### 5.4 Self-check

```bash
node /tmp/patch-report.mjs       # pending 0, drifted 0, host root pointing at the profile
bash /tmp/envsync.sh --check     # packages N/N, both entries aligned, exit code 0
grep -rl 'dsh-purge' /opt/dsh/nodejs-project/node_modules/@deepseek-ai | wc -l   # 0
```

### 5.5 Behaviour probe (the only step that proves it works at runtime)

Patch #22 raises the single-line read limit from 2e3 to 1e4. Create a single 6007-character line:

```bash
python3 -c "open('/tmp/probe.txt','w').write('X'*6000+'ENDMARK')"
```

Read it with the file-reading tool:

- Truncated at 2000 characters and no `ENDMARK` → the engine is still reading `/opt`
- **The whole 6007-character line comes back with `ENDMARK` at the end** → the engine is reading the copy, the patch is really live

Test once before and once after the restart; only the comparison means anything.

---

## 6. How to read the numbers

| State | Meaning | Counts as failure? |
|---|---|---|
| `applied` | Landed | — |
| `pending` | Writable target exists but the patch isn't in yet | **Yes** |
| `drifted` | Target file changed, anchor no longer matches (wait for a plugin update) | **Yes** |
| `absent` / `missing_file` | This machine has no such target file (hooks set, desktop set, liangshen presets, …) | No |
| `unlisted` | Not part of any self-check layer (not applicable to this version/surface) | No |
| `na` | Not applicable to this platform | No |
| `skipped` | Condition unmet, the plugin skipped it on purpose | No |
| `disabled` | Turned off by the author | No |

The two count systems won't match, and that's not a contradiction:

- **Plugin self-check** `applied/total` (e.g. `58/58`, `57/57`, `pending 0`)
- **Panel / API** counted per surface (e.g. `71/76`)

As long as `pending` is 0 on both sides, you're fine.

---

## 7. When something goes wrong

### Exit codes

| Code | Stage | Meaning | Action |
|---|---|---|---|
| 0 | All | Done | — |
| 1 | `--check` | Out of sync / host root not resolved (not flattened yet) | Drop `--check` and run again |
| 2 | Runtime | `$DSH_HOME` or the plugin directory not found | Make sure the plugin is installed |
| 3 | Landing | Exception during the landing stage | Stop, paste the output |
| 4 | Gate one | Dependency versions don't match the engine, **not a single patch was written** | Stop, paste the output |
| 5 | Gate two | None of the copies load, **aborted** | Stop, paste the output |

4 / 5 are **deliberate refusals**, not failures: the script would rather do nothing than leave the host unbootable.

### No network

After a successful run, `envsync.sh` caches the **verified** bundle at `$DSH_HOME/dsh-purge-shadow/envsync-payload.cache`; if the remote is unreachable later it falls back to the cache, still validating against `EXPECTED_SHA256`:

```
网络不可用，改用本地缓存: ~/.dsh/dsh-purge-shadow/envsync-payload.cache   # network down, using local cache
校验: ok                                                                  # verify: ok
```

If `raw.githubusercontent.com` is flaky, you can also fetch via the GitHub API:

```bash
curl -fsSL -H "Accept: application/vnd.github.raw" \
  "https://api.github.com/repos/summit-leen/dsh-purge-ios-writable-host/contents/envsync.sh?ref=main" \
  -o /tmp/envsync.sh
```

### Opening a chat throws `prompt section ... already registered`

That means "one package, two instances" (mixed roots). One command takes you back to a safe state:

```bash
bash /tmp/envsync.sh --rollback
```

After the rollback the engine reads `/opt` again, the app is guaranteed to boot, and patches go back to pending. Then check:

```bash
ls ~/.dsh/profiles/web/node_modules/@deepseek-ai | wc -l      # was it flattened?
ls /opt/dsh/nodejs-project/node_modules/@deepseek-ai | wc -l  # packages on the engine side
```

If the two numbers differ a lot, the flatten was incomplete — rerun `envsync.sh` to fill it in (don't delete individual packages by hand).

### The host no longer boots

See [`docs/rescue.md`](./docs/rescue.md): you can recover without the host itself (delete two directories / file manager / reinstall).

---

## 8. Why the whole scope has to be flattened

Module resolution is **nearest-first**, not a global redirect. The hook in `module-redirects.mjs` only falls back to the engine when nothing is found:

```js
try { return nextResolve(specifier, context); }
catch (error) {
  if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !fromEngine(packageOf(specifier))) throw error;
  return nextResolve(specifier, { ...context, parentURL: ENGINE_PARENT });   // fall back only when not found
}
```

So:

| How you flatten | Instances per package | Result |
|---|---|---|
| Don't flatten | 1 (all in `/opt`) | Boots, all patches pending |
| **Flatten only part** | **2 for some packages** | **Globally-unique registrations like `persona` collide, sessions won't start** |
| Flatten the whole scope | 1 (all in the profile) | Boots, all patches green |

The comment in `dsh-persona`'s source says it plainly:

> `dsh-system-prompt` owns the global persona as its own config, and registers that section unconditionally — so this row is **scope-only**. … mounted globally it collides with the registry's own registration and fails loud.

That's why the script flattens the whole scope by default. `--only-targets` still exists, but **don't use it**.

---

## 9. Maintenance

| Trigger | What to do |
|---|---|
| Plugin upgrade | Rerun `bash /tmp/envsync.sh`, restart |
| App / engine upgrade | `--rollback` first, then rerun (otherwise the engine reads stale copies) |
| `pnpm install` / node_modules wiped | Rerun once |
| Panel suddenly shows lots of pending | Run `--check` first to localize: missing entry or missing copy? |
| Want to change the runtime | See `unpack-payload` / `build-payload` in §10 |

---

## 10. Files

| File | Purpose |
|---|---|
| `envsync.sh` | Entry point: fetch parts → concatenate → sha256 verify → decode → execute (uses cache offline) |
| `dist/envsync.b64.part1` `.part2` | The packaged runtime (gzip + base64, split in two for transport and verification) |
| `tools/patch-report.mjs` | Read-only: lists local patch names/state/host root, supports `--json` |
| `tools/unpack-payload.mjs` | Restores `src/run.mjs` from the parts |
| `tools/build-payload.mjs` | Repackages from `src/run.mjs` and writes back `EXPECTED_SHA256` |
| `AGENTS.md` | The runbook an agent can follow |
| `CONTRIBUTING.md` | Conventions and boundaries for contributing |
| `docs/rescue.md` | Rescue when the host won't boot |
| `docs/methodology.md` | Long-form, layer-by-layer investigation (locating the EPERM, etc.) |
| `apply.mjs` / `rebuild.sh` / `install.sh` | Early manual flow, superseded by `envsync.sh` |

Changing the runtime:

```bash
node tools/unpack-payload.mjs    # restore src/run.mjs
$EDITOR src/run.mjs
bash tools/build-payload.sh      # repackage + write back sha256
```

---

## 11. Measured numbers (rc.4)

| Item | Value |
|---|---|
| Copies | 339 packages (`@deepseek-ai` 336 + `@earendil-works` 3), ~116M + dependency closure ~12–18M |
| Dependencies | 247, all at the engine's versions |
| Patches | 1.7.24: `58/58`, 1.7.26: `57/57`, pending 0 throughout |
| Engine original pollution | 0 |
| Behaviour probe | 6007-character single line read in full, `ENDMARK` visible at the end |

---

## 12. License

For use only on machines **you own and are authorized to modify**. The scripts are released under MIT, with no warranty of any kind.

Licensed under the [MIT License](./LICENSE).
