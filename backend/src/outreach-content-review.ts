export interface OutreachContentReview {
  canSend: boolean;
  issues: Array<{ code: string; severity: "block" | "review"; message: string }>;
  wordCount: number;
}

/** Deterministic content checks only; never claims to verify business facts. */
export function reviewOutreachContent(input: { to: string; subject: string; body: string }): OutreachContentReview {
  const issues: OutreachContentReview["issues"] = [];
  const add = (code: string, severity: "block" | "review", message: string) => issues.push({ code, severity, message });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(input.to.trim())) add("recipient", "block", "请填写有效的收件邮箱");
  if (!input.subject.trim()) add("subject", "block", "请填写邮件主题");
  if (/[\r\n\u0000]/u.test(input.subject)) add("header", "block", "主题含换行或控制字符，请删除后再发送");
  if (input.body.trim().length < 10) add("body", "block", "邮件正文不足 10 个字符，请补全内容");
  const content = `${input.subject}\n${input.body}`;
  if (/\[(?:company\s*name|products?\s*(?:and|&)\s*services?|your\s+[^\]\n]+|recipient[^\]\n]*|name|公司名称|客户名称|姓名)\]|\{\{[^{}\n]+\}\}|<\s*(?:company|recipient|your name)\s*>/iu.test(content)) {
    add("placeholder", "block", "邮件仍有模板占位符，请替换为真实资料");
  }
  const wordCount = input.body.trim().split(/\s+/u).filter(Boolean).length;
  if (wordCount > 200) add("length", "review", `正文约 ${wordCount} 词，建议压缩到一个重点和一个下一步`);
  if (/I hope this (?:email|message) finds you well/iu.test(input.body)) add("opening", "review", "开头较空泛，建议用与客户业务相关的一句话替换");
  if (!/[?？]/u.test(input.body) && !/\b(?:reply|let me know|please (?:confirm|share|send)|would you|could you)\b/iu.test(input.body)) add("next_step", "review", "尚未发现明确的回复请求，请补充一个容易回答的问题");
  if (/\b(?:ISO\s*\d+|CE[- ]certified|certified|guarantee[ds]?|lowest price|best price|\d+\s*%|USD|US\$)\b/iu.test(content)) add("claims", "review", "含认证、保证、价格或比例表述，请逐项核对产品资料与有效证明");
  if (/\p{Script=Han}/u.test(content) && /\b(?:Dear|Hello|Hi|regards|please)\b/iu.test(input.body)) add("language", "review", "正文或主题含中英文混排，请确认符合收件人语言");
  return { canSend: !issues.some((item) => item.severity === "block"), issues, wordCount };
}
