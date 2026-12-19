// Small, dependency-free syntax highlighter for code blocks in messages. It only ever creates text nodes and spans with
// fixed class names, so message text can never become markup. It is deliberately approximate: one tokenizer covers the
// common C-like, Python, shell, SQL, JSON and markup languages well enough to make code readable.

const KEYWORDS = new Set(('as async await break case catch class const continue def default del delete do elif else enum export extends ' +
  'false finally fn for from func function go if impl import in interface is lambda let loop match mod mut new nil none not null of or and ' +
  'package pass private protected pub public raise return self static struct super switch this throw true try type typeof undefined use ' +
  'var void while with yield select insert update where join values into create table drop alter echo fi then done esac local').split(' '));

const LANG = /^[A-Za-z0-9+#-]{1,16}$/;
const COMMENT_HASH = new Set(['py', 'python', 'sh', 'bash', 'zsh', 'shell', 'rb', 'ruby', 'yaml', 'yml', 'toml', 'r', 'pl', 'perl', 'ps1', 'powershell', 'dockerfile', 'make', 'makefile', 'conf', 'ini']);
const COMMENT_DASH = new Set(['sql', 'lua', 'luau', 'hs', 'haskell']);

/** Splits an optional first-line language tag off a fenced block: "js\ncode" → { lang: 'js', code: 'code' }. */
export function splitLang(body) {
  const nl = body.indexOf('\n');
  if (nl > 0 && LANG.test(body.slice(0, nl).trim())) return { lang: body.slice(0, nl).trim().toLowerCase(), code: body.slice(nl + 1) };
  return { lang: '', code: body.replace(/^\n/, '') };
}

/** Tokenizes code into [kind, text] pairs. kind is '' for plain text. */
export function tokenize(code, lang = '') {
  const hash = COMMENT_HASH.has(lang), dash = COMMENT_DASH.has(lang), slash = !hash;
  const out = []; let i = 0, plain = '';
  const flush = () => { if (plain) { out.push(['', plain]); plain = ''; } };
  const push = (k, t) => { flush(); out.push([k, t]); };
  while (i < code.length) {
    const c = code[i], rest = code.slice(i);
    let m;
    if (slash && rest.startsWith('//')) { const e = code.indexOf('\n', i); const t = code.slice(i, e < 0 ? undefined : e); push('c', t); i += t.length; continue; }
    if (slash && rest.startsWith('/*')) { const e = code.indexOf('*/', i + 2); const t = code.slice(i, e < 0 ? undefined : e + 2); push('c', t); i += t.length; continue; }
    if (hash && c === '#') { const e = code.indexOf('\n', i); const t = code.slice(i, e < 0 ? undefined : e); push('c', t); i += t.length; continue; }
    if (dash && rest.startsWith('--')) { const e = code.indexOf('\n', i); const t = code.slice(i, e < 0 ? undefined : e); push('c', t); i += t.length; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1; while (j < code.length && code[j] !== c && !(c !== '`' && code[j] === '\n')) j += code[j] === '\\' ? 2 : 1;
      const t = code.slice(i, Math.min(j + 1, code.length)); push('s', t); i += t.length; continue;
    }
    if ((m = /^(?:0x[0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)\b/.exec(rest)) && !/[\w$]/.test(code[i - 1] ?? '')) { push('n', m[0]); i += m[0].length; continue; }
    if ((m = /^[A-Za-z_$][\w$]*/.exec(rest))) {
      const w = m[0];
      if (KEYWORDS.has(w) || KEYWORDS.has(w.toLowerCase()) && lang === 'sql') push('k', w);
      else if (code[i + w.length] === '(') push('f', w);
      else if (/^[A-Z][a-z]/.test(w)) push('t', w);
      else plain += w;
      i += w.length; continue;
    }
    plain += c; i++;
  }
  flush();
  return out;
}

/** Builds a <pre><code> element for a fenced block body, with highlighted spans and a language label. */
export function codeBlock(body, el) {
  const { lang, code } = splitLang(body);
  const codeEl = el('code', { className: lang ? 'hl lang-' + lang.replace(/[^a-z0-9-]/g, '') : 'hl' });
  if (code.length > 20000) codeEl.textContent = code; // very long blocks stay plain so rendering stays fast
  else for (const [k, t] of tokenize(code, lang)) codeEl.append(k ? el('span', { className: 'tk-' + k, textContent: t }) : document.createTextNode(t));
  const pre = el('pre', {}, codeEl);
  if (lang) pre.dataset.lang = lang;
  return pre;
}
