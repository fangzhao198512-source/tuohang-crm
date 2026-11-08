---
name: maintenance
description: 预览客户未跟进、健康度和下一动作风险，用本地客户守护工具生成有上限的站内待办。
---

# 客户自动维护（本地拓航适配）

参考上游 maintenance；用于已有客户维护，不替代新客户获客任务，也不启动额外获客定时任务。

## 工作流程

1. 使用 maintenance.preview 预览本人客户风险，rules 支持 intervalHours、inactivityDays、healthBelow、includeOverdueReminder、includeMissingNextAction、grades、maxTodosPerRun。汇总实际命中和原因，不因健康度低猜测客户需求。
2. 根据用户目标确定等级、时间阈值、周期及待办上限。已有明确参数与授权时直接执行；缺关键参数时先完成预览，再说明需要确定的范围。先查 maintenance.get_progress，复用适合的策略，避免重复守护。
3. 创建 maintenance.create_watch，input 为 name 和 rules；读回 watchId、状态和下一巡检信息。只在用户授权定期维护时建立策略；本 skill 启用本身不等于建立定时策略的授权。
4. 守护只创建站内待办。每条待办保留对象 ID、原因和明确下一步。已回复对象提示用户手动处理，不自动回复、起草回复、报价或追发；禁联、拒绝、退信对象不进入自动外发。
5. 用 maintenance.get_progress 查真实进度及 lastError；需要调整或停止时使用 maintenance.pause_watch/resume_watch/cancel_watch，保留历史。命中零项先核对范围，不反复创建同一策略。

## 发送与完成证据

待办中心可用“自动维护”筛选本类待办，查看客户关联、命中原因及下一步建议。同一客户已有未完成维护待办时不会重复创建，也不会占用本轮可新建名额。预览的 creatableCount 扣除已有待处理维护待办；正式运行仍按当前事实去重，实际建单数可能更少。暂停或取消后不再创建待办，历史待办保留。

维护待办不代表已联系客户。用户另行明确要求发送时转 outreach，沿用已有授权、资格、账号、跨产品去重、限额、随机延迟、入站停发及服务商证据规则。本地不假设上游“发信批次”工具存在，先查 api.catalog；不能调用不存在的工具或用维护策略替代发送授权。

维护完成需真实策略/待办 ID 和回读；报告命中数、已建待办数及处理位置。零命中如实说明。不得自动覆盖客户资料、制造跟进记录或虚构回复。通知遵守用户偏好，状态未变或无可行动事项保持安静。

来源：https://github.com/huangguojia/GoodJob/blob/master/agent-skills/maintenance/SKILL.md
