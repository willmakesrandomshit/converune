// Christmas on Converune: light snow behind the chat, a hat on the logo, and a flurry when somebody says merry christmas.
// It comes and goes by the calendar on this device: 1 December to the end of New Year's Day.
export const snowSeason = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() === 1);
export const isGreeting = (text) => /\b(merry|happy)\s+(christmas|xmas|crimbo)\b/i.test(text ?? '');
const FLURRY = 170;
/** Snow inside one box. `on(true|false)` starts and stops it, `burst()` is the flurry, `look()` follows a new theme. */
export function snowfall(box) {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d'); canvas.id = 'snow'; canvas.setAttribute('aria-hidden', 'true');
  let flakes = [], running = false, frame = 0, last = 0, w = 0, h = 0, color = '#fff', strength = 1;
  const flake = (extra) => ({ x: Math.random() * w, y: extra ? -Math.random() * h * .7 : Math.random() * h, r: extra ? 1.5 + Math.random() * 3 : .8 + Math.random() * 1.7, v: extra ? 190 + Math.random() * 200 : 14 + Math.random() * 22, sway: Math.random() * 6.3, a: extra ? .55 + Math.random() * .4 : .2 + Math.random() * .35, extra });
  const look = () => { // white on dark themes, soft blue on light ones
    g.clearRect(0, 0, 1, 1); g.fillStyle = getComputedStyle(box).backgroundColor; g.fillRect(0, 0, 1, 1); const [r, q, b] = g.getImageData(0, 0, 1, 1).data, dark = r * .3 + q * .6 + b * .1 < 128;
    color = dark ? '#fff' : '#5E9BC4'; strength = dark ? .8 : 1.35;
  };
  const size = () => {
    const k = Math.min(devicePixelRatio || 1, 2), nw = box.clientWidth, nh = box.clientHeight; if (!nw || !nh) return;
    if (w && h) for (const f of flakes) { f.x *= nw / w; f.y *= nh / h; }
    w = nw; h = nh; canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); g.setTransform(k, 0, 0, k, 0, 0);
    const calm = flakes.filter((f) => !f.extra), want = Math.min(60, Math.round(w * h / 13000)); while (calm.length < want) calm.push(flake(false)); flakes = [...calm.slice(0, want), ...flakes.filter((f) => f.extra)];
  };
  const draw = (now) => {
    frame = 0; if (!running || document.hidden) return;
    if (now - last > 30) { // about 30 pictures a second is plenty for snow
      const s = Math.min(.1, (now - last) / 1000); last = now; g.clearRect(0, 0, w, h); g.fillStyle = color;
      flakes = flakes.filter((f) => { f.y += f.v * s; f.x += Math.sin(now / 1400 + f.sway) * 9 * s; if (f.y > h + 5) { if (f.extra) return false; f.y = -5; f.x = Math.random() * w; } g.globalAlpha = Math.min(1, f.a * strength); g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.3); g.fill(); return true; });
      if (canvas.classList.contains('over') && !flakes.some((f) => f.extra)) canvas.classList.remove('over');
    }
    frame = requestAnimationFrame(draw);
  };
  const wake = () => { if (running && !frame && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(draw); } };
  const watch = new ResizeObserver(size); document.addEventListener('visibilitychange', wake);
  return {
    look,
    on(yes) {
      if (yes === running) return; running = yes;
      if (yes) { look(); box.prepend(canvas); size(); watch.observe(box); wake(); } else { cancelAnimationFrame(frame); frame = 0; watch.disconnect(); flakes = []; canvas.classList.remove('over'); canvas.remove(); }
    },
    burst() { // one at a time, however many people say it at once
      if (!running || document.hidden || canvas.classList.contains('over')) return;
      canvas.classList.add('over'); for (let i = 0; i < FLURRY; i++) flakes.push(flake(true));
    },
  };
}
