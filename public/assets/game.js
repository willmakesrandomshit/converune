// Connect Four, played in a conversation. The game is two ordinary messages: the one that starts it and the one that joins it, each
// holding only its author's own moves. So it is encrypted wherever the conversation is, and only the author can write in either.
export const COLS = 7, ROWS = 6;
const START = /^🔴 Connect Four(?: vs @(\S{1,40}))?(?: \((\d{1,3})-(\d{1,3})\))?(?:\n([1-7](?: [1-7]){0,20}))?$/, JOIN = /^🟡 I'm in!(?:\n([1-7](?: [1-7]){0,20}))?$/;
const moves = (s) => s ? s.split(' ').map((n) => n - 1) : [];
export function parseStart(text) { const m = START.exec(text ?? ''); return m && { versus: m[1] ?? null, score: [Number(m[2] ?? 0), Number(m[3] ?? 0)], moves: moves(m[4]) }; }
export function parseJoin(text) { const m = JOIN.exec(text ?? ''); return m && { moves: moves(m[1]) }; }
const list = (own) => own.length ? '\n' + own.map((c) => c + 1).join(' ') : '';
export const startText = (versus = null, score = [0, 0], own = []) => '🔴 Connect Four' + (versus ? ' vs @' + versus : '') + (score[0] || score[1] ? ` (${score[0]}-${score[1]})` : '') + list(own);
export const joinText = (own = []) => "🟡 I'm in!" + list(own);
/** Both players' own moves, played out. Yellow, who joined, goes first. It stops at the first move that cannot be. */
export function play(red, yellow) {
  const board = Array.from({ length: COLS }, () => []); let n = 0, last = null;
  for (;; n++) {
    const own = n % 2 ? red : yellow, col = own[n >> 1], who = n % 2 ? 'red' : 'yellow';
    if (col === undefined || !board[col] || board[col].length >= ROWS) break;
    board[col].push(who); last = [col, board[col].length - 1];
    const line = four(board, last); if (line) return { board, turn: null, winner: who, line, last, count: n + 1 };
    if (n + 1 === COLS * ROWS) return { board, turn: null, winner: null, line: null, last, count: n + 1 };
  }
  return { board, turn: n % 2 ? 'red' : 'yellow', winner: null, line: null, last, count: n };
}
function four(board, [col, row]) {
  const who = board[col][row];
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const line = [[col, row]];
    for (const s of [1, -1]) for (let i = 1; board[col + dx * s * i]?.[row + dy * s * i] === who; i++) line.push([col + dx * s * i, row + dy * s * i]);
    if (line.length >= 4) return line;
  }
  return null;
}
