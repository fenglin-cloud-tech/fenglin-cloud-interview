/**
 * 简历/文本语言判定：与 JD 匹配同一套规则（中日韩字符占比 ≥ 30% 视为中文）。
 * 仅用于界面默认值与区块标题，不写入数据库。
 */
export function detectTextLanguage(text: string): 'zh' | 'en' {
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  if (!latin) return 'zh';
  return cjk / (cjk + latin) >= 0.3 ? 'zh' : 'en';
}

export function isEnglishText(text: string): boolean {
  return detectTextLanguage(text) === 'en';
}
