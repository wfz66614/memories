/**
 * 写入前脱敏：密钥、令牌、手机号、证件/银行卡。
 *
 * 与 surfcore 的记忆卡规则相比：
 *   · 不再默认抹掉 URL（工作场景经常要记链接）；
 *   · 不抹 QQ/群号等 5~12 位数字（本插件不绑定 QQ，数字可能是有用的事实）；
 *   · 不截断正文（截断由工具层按 maxTextChars 明确报错，避免静默失真）。
 */

const SECRET_KEY_RE = /\b(token|password|passwd|secret|api[_-]?key|cookie|authorization|bearer)\b\s*[:=：]\s*[^\s，。；]+/gi;
const SECRET_CN_RE = /(密码|口令|密钥|令牌|验证码)\s*(?:是|为|[:=：])\s*[^\s，。；]+/g;
const TOKEN_SHAPE_RE = /\b(?:sk|ghp|gho|xoxb|xoxp)[-_][A-Za-z0-9_-]{8,}\b/g;
const LONG_BLOB_RE = /\b[A-Za-z0-9+/_-]{32,}={0,2}\b/g;
const PHONE_RE = /\b1[3-9]\d{9}\b/g;
const ID_RE = /\b\d{15,19}\b/g;
const URL_RE = /https?:\/\/[^\s，。；）)]+/gi;

export function redactText(text, { urls = false } = {}) {
  let s = String(text ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\r\n?/g, '\n');

  s = s.replace(SECRET_KEY_RE, '$1=[已隐藏]');
  s = s.replace(SECRET_CN_RE, '$1=[已隐藏]');
  s = s.replace(TOKEN_SHAPE_RE, '[令牌已隐藏]');
  s = s.replace(LONG_BLOB_RE, '[长串已隐藏]');
  s = s.replace(PHONE_RE, '[手机号已隐藏]');
  s = s.replace(ID_RE, '[证件号已隐藏]');
  if (urls) s = s.replace(URL_RE, '（链接已省略）');

  s = s.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  return s;
}
