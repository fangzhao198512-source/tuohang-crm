---
name: development-email
description: 根据真实客户背景、收件人角色和触达阶段撰写及检查开发信，适用于风机和生物质设备的单客户邮件。
---

# 开发信撰写（本地拓航适配）

参考 GoodJob 上游 development-email，按本地接口适配；不覆盖 outreach、用户最新授权或 docs/leadgen-automation-rules.txt。

## 写信依据

1. 读取真实客户/线索、所属产品、已保存背调和最近触达。复用有效证据；缺少影响写信的事实时使用 research.run_background，不为每次写信重复全量背调。
2. 核对发件账号、公司资料、产品及签名。CFY 风机与 CHANGSHENG 生物质设备分别使用自身事实和品牌，不混写，不宣称旧证书有效。
3. 从活动、触达和入站证据判断未首触、已首触、已回复、拒绝或退信。未知状态先查证。已有首触不生成重复首触；回复、拒绝或退信按现有全企业停发规则处理，已回复对象交用户手动处理，不自动起草回复。
4. 确认收件人角色。负责人讲项目及下一步；采购讲已核实的适配信息；技术讲工况。通用邮箱用短、便于转交的介绍；未知姓名称呼公司 team，不猜姓名或采购意向。

## 本地工具与接口

- outreach.draft_development_email：entityType（lead/customer）、entityId、tone；生成后打开 ui.open_development_email，核对实际返回正文。
- 需指定产品或场景时，先读 api.catalog 的当前契约，再调用 POST /api/development-email/draft：entityType、entityId、tone、scenario、goal、productIds、requireAi。scenario 支持 first_touch/daily_contact/holiday_greeting/new_product/custom_goal。
- 候选使用 POST /api/prospect-list/{id}/development-email/draft，需要明确 productIds；遵守当前身份、ICP、渠道和联系资格。
- 本地没有 /api/outreach-journey，不发送 stage/useAi 等上游参数。默认 requireAi=false 使用基础模板；用户需要 AI 且 Runner 就绪时 requireAi=true。AI 失败保留真实错误；允许时回退基础模板并核对，不伪称 AI 已生成。
- 草稿返回 draft 和 readiness；检查缺失配置、aiReady、aiGenerated、aiError，不把草稿接口当成持久保存或已发送。交付或发送前使用 POST /api/development-email/review（entityType、entityId、to、subject、body）检查当前正文与联系资格；review.canSend=false 或 eligibility.allowed=false 时先处理原因。内容修改后重查。该检查不保存草稿、不发送邮件、不证明业务事实真实。

## 交付前检查

`readiness.context` 返回触达状态、已确认发信数和本人/本团队的背调来源及事实快照。旧背调可能只有来源摘要；不得把摘要当成完整结论。已发信对象不能重复生成首次触达；已有回复、退信或发送结果待核实的对象会阻止生成，不通过更换场景绕过。

区分两种交付：有可追溯客户证据时可交付个性化草稿；没有有效背调且无法补查时，只能交付明确标注“未背调，通用草稿待复核”的基础模板，不能声称已经个性化或通过事实核验。用户明确要求基于背调写信时，缺少依据应报告未完成，不用通用模板冒充完成。

写信依据应同时记录来源 URL 或站内背调记录 ID、核对时间、支持的具体句子和仍待确认的信息。关键词命中只能作为内容检查线索，不能证明事实真实或产品适配。工况、采购角色、认证有效性和采购意向无法确认时，保留为问题，不写成事实。

正文只选一至两个有来源的相关点，简短介绍并提出一个容易回答的问题。删除未替换占位符、无依据参数/价格/认证、与目标语言不符的文字、重复首信和空泛客套。通过人工内容核对后才能交付；不能声称获得服务端质量评分。

发送沿用 outreach 和最新用户授权，冻结账号、收件人、主题正文、无附件配置，完成资格、入站、禁联、去重、限额及随机延迟检查。已明确授权的不重复询问。真实发送需服务商证据、CRM 回写及独立回读；退信修正统计，状态不明不重发。草稿完成只代表可编辑正文已交付。

来源：https://github.com/huangguojia/GoodJob/blob/master/agent-skills/development-email/SKILL.md
