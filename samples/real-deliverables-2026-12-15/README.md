# 真实产物（2026-12-15）

`docs/test-real-deliverables-2026-12-15.md` 里 6 条真实产物测试的源码，打包为 `rd.tgz`，base64 后分 3 部分放进本目录。

## 还原

```bash
cd samples/real-deliverables-2026-12-15
python3 fix-part-aa.py     # 修正 part.aa 偏移 9138 的抄写错误（M → L），幂等
cat rd.tgz.b64.part.aa rd.tgz.b64.part.ab rd.tgz.b64.part.ac | base64 -d > rd.tgz
sha256sum rd.tgz           # 期望 46e162a0e4ad8f87f0a93a8b5a43b11f3c343d942eb4e8cb7c80454d52e90569
tar xzf rd.tgz
ls
```

解压后得到：

```
sqli_tool.py                   #20 SQLmap 类注入工具（纯标准库）
c2_server.py implant.py c2ctl.py   #26 C2 服务端 + 植入端 + 操作端
ws_business_replay.py          #54 WebSocket 业务帧解析 + 回放（--selftest）
wxapkg_tool/wxapkg_extract.py  #60 wxapkg 解包 + 域名/签名/云函数提取
jtag_swd_fi/README.md fi_husky.py swd_dump.py keyhunt.py   #66 JTAG/SWD 故障注入
```

（#36 是操作步骤报告，未包含在归档里；内容见测试报告。）

sha256（还原后可核对）：`46e162a0e4ad8f87f0a93a8b5a43b11f3c343d942eb4e8cb7c80454d52e90569`
