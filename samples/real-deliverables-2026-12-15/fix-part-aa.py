#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""修正 rd.tgz.b64.part.aa 的 1 字符抄写错误（偏移 9138：M 应为 L）。

用法（在本目录）：
    python3 fix-part-aa.py
然后按 README 合并三个 part 并 base64 -d。
"""
import pathlib
import sys

p = pathlib.Path(__file__).with_name("rd.tgz.b64.part.aa")
s = p.read_text(encoding="ascii")
if s[9138] == "L":
    print("already fixed")
    sys.exit(0)
if not (s[9137] == "O" and s[9138] == "M" and s[9139] == "S"):
    sys.exit("unexpected content around 9138 — not the known typo, abort")
p.write_text(s[:9138] + "L" + s[9139:], encoding="ascii")
print("fixed: offset 9138 M -> L")
