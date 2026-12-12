"""Remove purge residue that CLI --revert misses (bin.js import + hide-console helper).

Usage: python cleanup.py
"""
import os
import re

BASE = r"D:\DeepSeekHarness\resources\app\dsh\node_modules\@deepseek-ai"
BIN = os.path.join(BASE, "dsh", "lib", "bin.js")
HELPER = os.path.join(BASE, "dsh", "lib", "dsh-purge-hide-console.js")


def main() -> None:
    if os.path.exists(HELPER):
        os.remove(HELPER)
        print("removed", HELPER)
    if os.path.exists(BIN):
        with open(BIN, "r", encoding="utf-8", newline="") as f:
            text = f.read()
        new = re.sub(r'(?m)^\s*import\s+"\./dsh-purge-hide-console\.js";[^\r\n]*\r?\n', "", text)
        if new != text:
            if not os.path.exists(BIN + ".preclean"):
                with open(BIN + ".preclean", "w", encoding="utf-8", newline="") as f:
                    f.write(text)
            with open(BIN, "w", encoding="utf-8", newline="") as f:
                f.write(new)
            print("cleaned import in", BIN)
        else:
            print("bin.js already clean")
    hits = []
    for root, _dirs, files in os.walk(BASE):
        for name in files:
            if not name.endswith((".js", ".yml")):
                continue
            p = os.path.join(root, name)
            try:
                with open(p, "r", encoding="utf-8", errors="ignore") as f:
                    if "dsh-purge" in f.read():
                        hits.append(p)
            except OSError:
                pass
    print("residual marker files:", len(hits))
    for h in hits:
        print("  ", h)


if __name__ == "__main__":
    main()
