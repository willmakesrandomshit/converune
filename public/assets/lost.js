// The page for addresses that do not exist. Each one gets a rune, made from the address, and a guess at what was meant.
import { aurora } from './aurora.js';
import { runeSvg } from './rune.js';
const $ = (s) => document.querySelector(s), BASE = $('meta[name=base]').content;
aurora($('#aurora'));
let path = location.pathname; try { path = decodeURIComponent(path); } catch { /* shown as it is */ }
path = path.slice(BASE.length) || '/'; const short = path.length > 40 ? path.slice(0, 39) + '…' : path;
$('#stone').replaceChildren(runeSvg(path));
$('#carved').prepend(document.createTextNode('That rune is carved from '), Object.assign(document.createElement('b'), { textContent: short }), document.createTextNode(', the address you opened. '));

const PAGES = { app: 'the app', admin: 'the admin page', compare: 'the comparison with Discord', docs: 'the documentation', security: 'privacy and security', roadmap: 'the roadmap', changelog: 'the changelog', contribute: 'how to contribute', download: 'the download page', brand: 'the brand page', safety: 'staying safe', badges: 'badges and verification', 'legal/terms': 'the terms', 'legal/privacy': 'the privacy policy', 'legal/guidelines': 'the community guidelines', 'legal/copyright': 'copyright' };
/** How many letters have to change to get from one word to the other. */
function steps(a, b) { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length]; }
const typed = path.toLowerCase().replace(/^\/+|\/+$/g, '').replace(/\.html?$/, '').slice(0, 60), last = typed.split('/').pop();
const best = typed ? Object.keys(PAGES).map((p) => { const name = p.split('/').pop(); return [Math.min(steps(typed, p), steps(last, name)), p, name.length]; }).sort((x, y) => x[0] - y[0])[0] : null;
if (best && best[0] <= Math.max(1, Math.floor(best[2] / 3))) { const a = $('#maybe a'); a.href = `${BASE}/${best[1]}`; a.textContent = PAGES[best[1]]; $('#maybe').hidden = false; }
