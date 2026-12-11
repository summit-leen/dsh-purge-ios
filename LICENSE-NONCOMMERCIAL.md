# 附加许可条款（非商用 / 禁止违法用途）
# Additional License Terms (non-commercial / no unlawful use)

**语言优先级 / Precedence:** 本文件以中文为准，英文为同等内容的对照文本；两者如有歧义，以中文版本为准。
This document is governed by the Chinese text; the English text is a parallel rendering of the same terms. In case of any ambiguity, the Chinese version prevails.

本文件是对 [`LICENSE`](./LICENSE)（MIT）的**附加限制**，适用于本仓库中由 iOS 专用分支新增的部分，包括但不限于：
This file adds restrictions to [`LICENSE`](./LICENSE) (MIT) and applies to the parts added by the iOS-specific fork, including but not limited to:

```
lib/ios/**                   bin/dsh-purge-ios.mjs
scripts/apply-ios-hooks.mjs  scripts/rename-package.mjs
scripts/sync-upstream.mjs    scripts/ci.mjs
test/ios-*.test.mjs          docs/ios-host.md  docs/self-heal.md
docs/ci/ios-ci.yml           README.md  README.en.md  CHANGELOG.md
```

以下统称「新增部分」。上游 1.7.26 的原样代码（面板、补丁表、`lib/core.js` 与 `lib/index.js` 的原始实现等）仍按 MIT 授权，见 [`NOTICE.md`](./NOTICE.md)。
These are referred to below as "the Additions". The upstream 1.7.26 code as shipped (panel, patch table, the original implementations in `lib/core.js` and `lib/index.js`) remains under MIT, see [`NOTICE.md`](./NOTICE.md).

---

## 一、禁止商用与盈利 / 1. No commercial or for-profit use

新增部分**仅授权非商业用途**。未经版权持有人事先书面许可，任何人不得：
The Additions are licensed **for non-commercial use only**. Without prior written permission from the copyright holder, no one may:

1. 出售、出租、转售本软件或其修改版，或对其收取费用；
   sell, rent, resell, or charge a fee for this software or any modified version of it;
2. 将本软件（含修改版、衍生版）用于任何以营利为目的的产品、服务或内部生产环境；
   use this software (including modified or derivative versions) in any product, service, or internal production environment operated for profit;
3. 以本软件为基础提供付费托管、付费部署、付费技术支持、SaaS / 云服务；
   offer paid hosting, paid deployment, paid technical support, or any SaaS / cloud service built on this software;
4. 将本软件打包进商业软件、硬件、应用商店付费应用或付费课程中分发；
   bundle or distribute this software with commercial software, hardware, paid app-store applications, or paid courses;
5. 通过广告、订阅、打赏、流量分成等方式直接或间接从本软件获利；
   profit from this software directly or indirectly through advertising, subscriptions, donations, revenue sharing, or similar means;
6. 移除、遮蔽或篡改本文件、`LICENSE`、`NOTICE.md` 及代码中的版权与许可声明。
   remove, obscure, or alter this file, `LICENSE`, `NOTICE.md`, or any copyright and license notices in the code.

个人学习、研究、教学、评测、非营利的开源项目内部使用，以及你**自己拥有并获授权**的设备上的自用部署，属于授权范围。
Permitted use covers personal study, research, teaching, evaluation, internal use within non-profit open-source projects, and self-use on devices **you own and are authorized to modify**.

## 二、禁止违法与有害用途 / 2. No unlawful or harmful use

无论是否商业用途，均不得将本软件用于：
Regardless of whether the use is commercial, this software must not be used to:

1. 违反中华人民共和国法律法规或你所在地法律的行为；
   violate the laws or regulations of the People's Republic of China or of your own jurisdiction;
2. 未经授权访问、控制、修改他人设备、系统、账号或数据（含绕过他人设备的安全机制、越狱他人设备、规避软件授权校验）；
   access, control, or modify another person's devices, systems, accounts, or data without authorization, including bypassing security controls on someone else's device, jailbreaking someone else's device, or circumventing software license checks;
3. 侵犯他人知识产权、商业秘密、个人信息权益或隐私；
   infringe intellectual property, trade secrets, personal information rights, or privacy;
4. 制作、传播恶意程序、诈骗工具，或用于网络攻击、数据窃取、规避监管；
   create or distribute malware or fraud tooling, or carry out network attacks, data theft, or regulatory evasion;
5. 任何危害网络安全、公共安全或他人合法权益的用途。
   endanger cybersecurity, public safety, or the lawful rights of others.

本项目的设计目的是在**你自己拥有并获授权**的 iOS 设备上，为只读引擎树提供可写副本以完成打补丁，不针对任何第三方设备或服务。
The project exists to give a read-only engine tree a writable mirror on an iOS device **you own and are authorized to modify**, so patches can be applied. It targets no third-party device or service.

## 三、与 MIT 的关系 / 3. Relationship to MIT

- 上游代码（MIT）不因本文件而改变授权，你仍可依 MIT 使用该部分；
  The upstream code stays MIT and does not change because of this file; you may still use that part under MIT.
- 新增部分不适用 MIT 中的「再许可」与「销售」许可，MIT 原文中与之冲突的表述对新增部分不生效；
  The sublicense and sale permissions in MIT do not apply to the Additions, and conflicting wording in the MIT text has no effect on them.
- 二者冲突时：上游原样代码以 MIT 为准，新增部分以本文件为准；
  Where the two conflict: MIT governs the upstream code as shipped, and this file governs the Additions.
- 本仓库整体分发时，新增部分的非商用限制始终适用。
  When this repository is distributed as a whole, the non-commercial restriction on the Additions always applies.

因此本仓库是**源码公开（source-available）+ 非商用**项目，而不是 OSI 定义下的开源软件。若你需要商用授权，请通过仓库 Issue 或邮件联系维护者取得书面许可。
This repository is therefore **source-available and non-commercial**, not OSI open source. For commercial licensing, contact the maintainer via a repository issue or email to obtain written permission.

## 四、免责 / 4. No warranty

本软件按「现状」提供，不附带任何明示或默示担保。因使用本软件导致的设备异常、数据丢失、保修失效或法律风险，由使用者自行承担。
The software is provided "as is", without warranty of any kind, express or implied. Device malfunction, data loss, voided warranties, or legal risk arising from use of this software are borne by the user.
