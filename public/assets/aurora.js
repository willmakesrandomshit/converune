// Northern lights behind the front page: one small fragment shader, drawn at a third of the screen's resolution.
const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAGMENT = `precision mediump float;uniform vec2 r;uniform float t;uniform vec2 m;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float f(vec2 p){return n(p)*.55+n(p*2.1+7.)*.3+n(p*4.3+3.)*.15;}
vec3 band(vec2 u,float base,float s,vec3 low,vec3 high,float k){
  float y=base+.17*sin(u.x*1.7+s+t*.11)+.16*(f(vec2(u.x*1.3+s,t*.05))-.5)+m.y*.03;
  float d=u.y-y,ray=.45+.75*pow(f(vec2(u.x*7.+s*3.+t*.06+m.x*.3,t*.13)),1.6);
  float up=smoothstep(0.,.025,d)*exp(-d*(3.4+1.6*sin(s+u.x)))*ray;
  return mix(low,high,smoothstep(0.,.42,d))*up*k*(.55+.6*f(vec2(u.x*.9-t*.04,s)));}
void main(){vec2 u=gl_FragCoord.xy/r.y;float x=u.x-.5*r.x/r.y;vec2 v=vec2(x*1.05,u.y);
  vec3 c=mix(vec3(.055,.21,.175),vec3(.012,.062,.055),smoothstep(.12,.95,u.y));
  c+=band(v,.64,1.3,vec3(.24,.98,.66),vec3(.13,.42,.60),1.25);
  c+=band(v+vec2(.4,0.),.53,4.1,vec3(.36,.95,.72),vec3(.62,.36,.80),.85);
  c+=band(v-vec2(.7,0.),.78,7.7,vec3(.20,.80,.62),vec3(.85,.40,.58),.55);
  vec2 g=gl_FragCoord.xy/3.;float st=h(floor(g));c+=vec3(.8,1.,.92)*step(.9984,st)*smoothstep(.45,.9,u.y)*(.45+.4*sin(t*1.4+st*900.));
  gl_FragColor=vec4(c+(h(gl_FragCoord.xy+t)-.5)*.012,1.);}`;
export function aurora(canvas) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' }); if (!gl) return;
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram(); gl.attachShader(prog, make(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAGMENT)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return; // the plain gradient behind it stays
  gl.useProgram(prog); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const at = (n) => gl.getUniformLocation(prog, n), ur = at('r'), ut = at('t'), um = at('m'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seen = true, last = 0, mx = 0, my = 0, tx = 0, ty = 0;
  const size = () => { const k = Math.min(1, 900 / Math.max(canvas.clientWidth, 1)); canvas.width = Math.max(1, Math.round(canvas.clientWidth * k)); canvas.height = Math.max(1, Math.round(canvas.clientHeight * k)); gl.viewport(0, 0, canvas.width, canvas.height); };
  const draw = (now) => { mx += (tx - mx) * .04; my += (ty - my) * .04; gl.uniform2f(ur, canvas.width, canvas.height); gl.uniform1f(ut, now / 1000 + 40); gl.uniform2f(um, mx, my); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const loop = (now) => { if (!seen || document.hidden) return; if (now - last > 32) { last = now; draw(now); } requestAnimationFrame(loop); };
  const wake = () => { if (!calm) requestAnimationFrame(loop); };
  size(); draw(0); canvas.classList.add('on');
  new ResizeObserver(() => { size(); draw(last); }).observe(canvas);
  new IntersectionObserver(([e]) => { const was = seen; seen = e.isIntersecting; if (seen && !was) wake(); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth - .5; ty = .5 - e.clientY / innerHeight; }, { passive: true });
  wake();
}
