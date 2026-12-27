// New Year on Converune: a countdown for the last ten seconds, fireworks at midnight, and more whenever somebody says happy new year.
// All by the calendar on this device, on 31 December and 1 January.
export const newYearSeason = (d = new Date()) => (d.getMonth() === 11 && d.getDate() === 31) || (d.getMonth() === 0 && d.getDate() === 1);
export const isNewYear = (text) => /\bhappy\s+new\s+year\b/i.test(text ?? '');
/** Milliseconds until the coming midnight if that midnight starts a new year, otherwise null. */
export const untilNewYear = (d = new Date()) => (d.getMonth() === 11 && d.getDate() === 31 ? new Date(d.getFullYear() + 1, 0, 1) - d : null);
const COLOURS = ['#FF5FA2', '#FFD166', '#5CF2B8', '#7FB4FF', '#C9A6FF', '#FF8F5E'];
/** A show inside one box, for so many milliseconds. It takes itself away when the last spark is out. A second call while it runs only makes it longer. */
export function fireworks(box, ms = 3500) {
  const old = box.querySelector(':scope > #fireworks'); if (old) { old.until = Math.max(old.until, performance.now() + ms); return; }
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d'); canvas.id = 'fireworks'; canvas.setAttribute('aria-hidden', 'true'); canvas.until = performance.now() + ms; box.append(canvas);
  const w = box.clientWidth, h = box.clientHeight, k = Math.min(devicePixelRatio || 1, 2); canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); g.setTransform(k, 0, 0, k, 0, 0);
  let sparks = [], next = 0, last = performance.now();
  const explode = () => {
    const x = w * (.12 + Math.random() * .76), y = h * (.12 + Math.random() * .45), c = COLOURS[Math.floor(Math.random() * COLOURS.length)], n = 46, fast = Math.min(w, h) * (.22 + Math.random() * .18);
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, s = fast * (.55 + Math.random() * .5); sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, c, life: 1 }); }
  };
  const draw = (now) => {
    if (!canvas.isConnected) return;
    const s = Math.min(.05, (now - last) / 1000); last = now; g.clearRect(0, 0, w, h); g.lineCap = 'round'; g.lineWidth = 2.6;
    if (now < canvas.until && now > next) { explode(); next = now + 280 + Math.random() * 320; }
    sparks = sparks.filter((p) => { p.life -= s * .75; if (p.life <= 0) return false; p.vx *= .97; p.vy = p.vy * .97 + 60 * s; p.x += p.vx * s; p.y += p.vy * s; g.globalAlpha = p.life; g.strokeStyle = p.c; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * .045, p.y - p.vy * .045); g.stroke(); return true; });
    if (!sparks.length && now >= canvas.until) return canvas.remove();
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
/** Counts the last ten seconds down and then says it. Safe to call again and again; `moving()` says whether fireworks are welcome. */
let armed = 0;
export function newYearClock(moving) {
  const left = untilNewYear(); if (left === null || armed || left > 86_400_000) return;
  const midnight = Date.now() + left;
  const tick = () => {
    const ms = midnight - Date.now(); let sign = document.getElementById('countdown');
    if (ms > 10_000) return void (armed = setTimeout(tick, ms - 10_000));
    if (ms < -60_000) return void sign?.remove(); // the device slept through it
    if (!sign) { sign = document.createElement('div'); sign.id = 'countdown'; sign.setAttribute('role', 'status'); document.body.append(sign); }
    if (ms > 0) { sign.textContent = String(Math.ceil(ms / 1000)); return void (armed = setTimeout(tick, ms % 1000 || 1000)); }
    sign.textContent = `Happy ${new Date(midnight).getFullYear()}`; sign.classList.add('said'); if (moving()) fireworks(document.body, 12_000); setTimeout(() => sign.remove(), 8000);
  };
  armed = setTimeout(tick, 0);
}
