/* A field of points that can take five shapes (a galaxy, words as a ridgeline plot, a sunset, a harmonograph, a sign-off) and morph between them.
   Used full-screen on the home page (driven by scrolling) and as a small figure on the blog.
   Plain WebGL, no libraries. If WebGL is unavailable, AGField() returns {ok:false} and the page works without it. */
(function () {
  'use strict';
  var TAU = Math.PI * 2;

  function rng(seed) { // small deterministic random generator, so the shapes are the same on every visit
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(r) { return Math.sqrt(-2 * Math.log(1 - r() + 1e-9)) * Math.cos(TAU * r()); }

  // ---- the five shapes; each fills a Float32Array of n * 3 coordinates, roughly within -1.7 .. 1.7
  function galaxy(n, r) { // a three-armed spiral, flat in the x-z plane (tilted and spun in the shader)
    var p = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      if (r() < 0.14) { // the bright core
        var c = 0.16;
        p[i * 3] = gauss(r) * c; p[i * 3 + 1] = gauss(r) * c * 0.6; p[i * 3 + 2] = gauss(r) * c;
      } else {
        var rad = 0.1 + 1.6 * Math.pow(r(), 0.72);
        var th = (i % 3) * TAU / 3 + rad * 2.7 + gauss(r) * 0.24 * (1.25 - rad / 2);
        p[i * 3] = Math.cos(th) * rad; p[i * 3 + 1] = gauss(r) * 0.045 * (1.7 - rad); p[i * 3 + 2] = Math.sin(th) * rad;
      }
    }
    return p;
  }
  function ridgeWords(n, r, lines) { // a ridgeline plot whose ridges rise where the letters of the words are
    // 1. draw the words on a hidden canvas, each line stretched to the same width, stacked like a poster
    var W = 720, c = document.createElement('canvas'), g = c.getContext('2d'), FONT = '900 SIZEpx "Arial Black", "Helvetica Neue", Helvetica, Arial, sans-serif';
    var sizes = [], tops = [], H = 0, PAD = 26, LEAD = 0.80;
    for (var l = 0; l < lines.length; l++) {
      g.font = FONT.replace('SIZE', 100);
      var sz = 100 * (W - 2 * PAD) / Math.max(1, g.measureText(lines[l]).width);
      sizes.push(sz); tops.push(PAD + H); H += sz * LEAD;
    }
    H = Math.ceil(H + 2 * PAD); c.width = W; c.height = H;
    g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    for (l = 0; l < lines.length; l++) { g.font = FONT.replace('SIZE', sizes[l]); g.fillText(lines[l], PAD, tops[l] + sizes[l] * 0.74); }
    var px = g.getImageData(0, 0, W, H).data;
    // 2. two grids from the letter mask: a crisp one that says where the letters are, and a softened one for the rise of the ridges
    var gw = 360, gh = Math.max(2, Math.round(gw * H / W)), mask = new Float32Array(gw * gh), hf = new Float32Array(gw * gh), tmp = new Float32Array(gw * gh), x, y, k, any = false;
    for (y = 0; y < gh; y++) for (x = 0; x < gw; x++) { mask[y * gw + x] = px[(Math.floor(y * H / gh) * W + Math.floor(x * W / gw)) * 4] / 255; if (mask[y * gw + x] > 0.5) any = true; }
    hf.set(mask);
    for (var pass = 0; pass < 2; pass++) {
      for (y = 0; y < gh; y++) for (x = 0; x < gw; x++) { var a = 0, m = 0; for (k = -2; k <= 2; k++) { var xx = x + k; if (xx >= 0 && xx < gw) { a += hf[y * gw + xx]; m++; } } tmp[y * gw + x] = a / m; }
      for (y = 0; y < gh; y++) for (x = 0; x < gw; x++) { a = 0; m = 0; for (k = -2; k <= 2; k++) { var yy = y + k; if (yy >= 0 && yy < gh) { a += tmp[yy * gw + x]; m++; } } hf[y * gw + x] = a / m; }
    }
    // 3. rows of points, crowded inside the letters and sparse between them. x and the row's own height go in x and y;
    //    the softened letter height goes in z, and the shader lifts each row by it
    var p = new Float32Array(n * 3), SW = 2.6, SH = SW * H / W, fit = Math.min(1, 2.5 / SH); SW *= fit; SH *= fit;
    var rows = Math.max(40, Math.round(Math.sqrt(n / 9.5)));
    for (var i = 0; i < n; i++) {
      var row = i % rows, v = (row + 0.5) / rows, gy = Math.min(gh - 1, Math.floor(v * gh)), u = r(), tries = 0;
      while (any && tries++ < 14 && r() > 0.07 + 0.93 * mask[gy * gw + Math.min(gw - 1, Math.floor(u * gw))]) u = r();
      var fx = u * (gw - 1), x0 = Math.floor(fx), x1 = Math.min(gw - 1, x0 + 1);
      p[i * 3] = (u - 0.5) * SW; p[i * 3 + 1] = (0.5 - v) * SH; p[i * 3 + 2] = hf[gy * gw + x0] + (hf[gy * gw + x1] - hf[gy * gw + x0]) * (fx - x0);
    }
    return p;
  }
  function sunset(n, r) { // a striped sun half set over a sea of wave lines, with its reflection and a sky of stars
    var p = new Float32Array(n * 3), i = 0, SEA = -0.35, R = 1.2, CY = 0.12;
    var nSea = Math.floor(n * 0.42), nSun = Math.floor(n * 0.30), nRef = Math.floor(n * 0.14);
    var rows = 110, per = Math.floor(nSea / rows);
    for (; i < nSea; i++) { // rows of points running away from the viewer; the shader makes them roll
      var row = Math.min(rows - 1, Math.floor(i / per)), f = row / (rows - 1), z = -2.5 + 5.1 * Math.pow(f, 1.7);
      p[i * 3] = (r() * 2 - 1) * (1.2 + (2.6 - z) * 0.75); p[i * 3 + 1] = SEA; p[i * 3 + 2] = z;
    }
    for (var e = i + nSun; i < e; i++) { // the part of the sun above the water, with bands cut out low down
      var x, y;
      do {
        var a = r() * 3.14159265, rad = Math.sqrt(r()) * R; x = Math.cos(a) * rad; y = CY + Math.sin(a) * rad * (r() < 0.5 ? 1 : -1);
      } while (y < SEA + 0.02 || (y < CY + 0.25 && ((y - SEA) * 6.2) % 1 > 0.62));
      p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = -2.5;
    }
    for (e = i + nRef; i < e; i++) { // light on the water, widening towards the viewer
      var f2 = Math.pow(r(), 0.75), zr = -2.5 + 4.6 * f2;
      p[i * 3] = gauss(r) * (0.16 + 0.3 * f2); p[i * 3 + 1] = SEA + 0.004; p[i * 3 + 2] = zr;
    }
    for (; i < n; i++) { // stars, thinning towards the horizon
      p[i * 3] = (r() * 2 - 1) * 7.5; p[i * 3 + 1] = SEA + 0.25 + Math.pow(r(), 0.6) * 3.9; p[i * 3 + 2] = -2.6;
    }
    return p;
  }
  function harmonograph(n, r) { // one decaying pendulum trace at the ratio of a musical fifth (3 to 2), very slightly out of tune
    var p = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      var t = (i / n) * 118, dec = Math.exp(-0.019 * t);
      p[i * 3] = Math.sin(3.012 * t + 1.5708) * dec * 1.12 + gauss(r) * 0.0016;
      p[i * 3 + 1] = Math.sin(2 * t) * dec * 1.12 + gauss(r) * 0.0016;
      p[i * 3 + 2] = Math.sin(0.5 * t) * 0.16 * dec;
    }
    return p;
  }
  function words(n, r, lines) { // points sampled from text drawn on a hidden canvas
    var c = document.createElement('canvas'), w = 1400, h = 620; c.width = w; c.height = h;
    var g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '800 250px "Helvetica Neue", Helvetica, Arial, sans-serif';
    for (var l = 0; l < lines.length; l++) g.fillText(lines[l], w / 2, h / 2 + (l - (lines.length - 1) / 2) * 270);
    var px = g.getImageData(0, 0, w, h).data, on = [];
    for (var y = 0; y < h; y += 2) for (var x = 0; x < w; x += 2) if (px[(y * w + x) * 4] > 128) on.push(x, y);
    var p = new Float32Array(n * 3), m = on.length / 2;
    for (var i = 0; i < n; i++) {
      if (!m) { p[i * 3] = gauss(r); p[i * 3 + 1] = gauss(r) * 0.4; continue; }
      var q = Math.floor(r() * m) * 2;
      p[i * 3] = ((on[q] + r() * 2) / w - 0.5) * 3.5; p[i * 3 + 1] = -((on[q + 1] + r() * 2) / h - 0.5) * 3.5 * h / w; p[i * 3 + 2] = gauss(r) * 0.03;
    }
    return p;
  }

  var VERT = [
    'attribute vec3 a0, a1, a2, a3, a4; attribute vec4 aSeed;',
    'uniform float uW[5]; uniform float uTime, uAspect, uFit, uScatter, uSize; uniform vec2 uMouse; uniform vec3 uOff;',
    'varying float vMix; varying float vFade;',
    'mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }',
    'void main() {',
    '  float t = uTime;',
    '  vec3 g = a0; float r = length(g.xz);',                                   // galaxy: inner parts turn faster, then the disc is tilted
    '  g.xz = rot(t * 0.05 / (0.25 + r)) * g.xz; g.yz = rot(1.02) * g.yz; g.xy = rot(0.28) * g.xy;',
    '  float lift = a1.z * (0.80 + 0.30 * sin(t * 0.9 - a1.x * 1.5 + a1.y * 0.9));', // word ridges: the letters rise out of the rows, and a slow wave passes through them
    '  vec3 d = vec3(a1.x, a1.y + lift * 0.05 + sin(a1.x * 3.0 + t * 0.6 + a1.y * 5.0) * 0.004, lift * 0.10);',
    '  vec3 s = a2; float sea = 1.0 - step(-0.345, a2.y);',                      // sunset: only the sea moves
    '  s.y += sea * (sin(a2.x * 2.6 + a2.z * 3.5 + t * 1.1) * 0.035 + sin(a2.z * 8.0 - t * 0.8) * 0.014);',
    '  vec3 h = a3; h.xz = rot(sin(t * 0.17) * 0.42) * h.xz; h.yz = rot(cos(t * 0.13) * 0.16) * h.yz;', // harmonograph: turns gently back and forth
    '  vec3 w = a4; w.z += sin(t * 1.4 + aSeed.x * 6.283) * 0.035; w.y += sin(t * 0.9 + a4.x * 2.0) * 0.012;', // words: shimmer
    '  vec3 p = g * uW[0] + d * uW[1] + s * uW[2] + h * uW[3] + w * uW[4];',
    '  vec3 dir = normalize(aSeed.xyz * 2.0 - 1.0);',                             // between shapes the points fly apart and swirl
    '  p += dir * uScatter * (0.2 + 0.95 * aSeed.w);',
    '  p.xz = rot(uScatter * 1.5 * (aSeed.w - 0.5)) * p.xz;',
    '  p = p * uFit + uOff;',
    '  p.xz = rot(uMouse.x * 0.1) * p.xz; p.yz = rot(uMouse.y * 0.07) * p.yz;',  // a little parallax with the pointer
    '  float z = 3.2 - p.z;',
    '  gl_Position = vec4(p.x * 1.6 / uAspect, p.y * 1.6, 0.0, z);',
    '  gl_PointSize = uSize * (0.45 + aSeed.w) * 3.2 / z;',
    '  vMix = mix(aSeed.z, clamp(a1.z * 1.15 - 0.05 + (aSeed.z - 0.5) * 0.3, 0.0, 1.0), uW[1]); vFade = clamp((z - 0.4) * 2.0, 0.0, 1.0);', // in the word scene the letters take the second colour
    '}'].join('\n');
  var FRAG = [
    'precision mediump float; uniform vec3 uColA, uColB; uniform float uAdd, uAlpha; varying float vMix; varying float vFade;',
    'void main() {',
    '  float d = length(gl_PointCoord - 0.5);',
    '  float a = smoothstep(0.5, 0.08, d) * uAlpha * vFade;',
    '  vec3 c = mix(uColA, uColB, vMix);',
    '  float top = max(c.r, max(c.g, c.b));',
    '  gl_FragColor = vec4(c * a, a * mix(1.0, top, uAdd));',                     // uAdd 1: light builds up (glow on dark); 0: ink on paper.
    // The alpha is never below the colour: a pixel with colour but no alpha is dropped when the browser converts the canvas for a wide-colour display.
    '}'].join('\n');

  window.AGField = function (canvas, opts) {
    opts = opts || {};
    var gl = null;
    try { gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
    if (!gl) return { ok: false, draw: function () {}, resize: function () {} };
    var n = opts.count || 70000, r = rng(20261201);
    function compile(type, src) {
      var sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    }
    var prog;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    } catch (e) { if (window.console) console.warn('field: ' + e.message); return { ok: false, draw: function () {}, resize: function () {} }; }
    gl.useProgram(prog);
    var shapes = [galaxy(n, r), ridgeWords(n, r, opts.ridgeWords || ['Python', 'SQL', 'LLMs']), sunset(n, r), harmonograph(n, r), words(n, r, opts.words || ['have a good', 'day :)'])];
    var seed = new Float32Array(n * 4);
    for (var i = 0; i < n * 4; i++) seed[i] = r();
    function attr(name, data, size) {
      var loc = gl.getAttribLocation(prog, name); if (loc < 0) return;
      var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
    for (var k = 0; k < 5; k++) attr('a' + k, shapes[k], 3);
    attr('aSeed', seed, 4);
    var U = {};
    ['uW', 'uTime', 'uAspect', 'uFit', 'uScatter', 'uSize', 'uMouse', 'uOff', 'uColA', 'uColB', 'uAdd', 'uAlpha'].forEach(function (u) { U[u] = gl.getUniformLocation(prog, u); });
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0);
    var dpr = 1, aspect = 1;
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h); aspect = w / h;
    }
    resize();
    return {
      ok: true, count: n, resize: resize,
      /* s: {w:[5 weights], time, scatter, size, alpha, add, colA:[r,g,b], colB:[r,g,b], off:[x,y,z], mouse:[x,y], fit} */
      draw: function (s) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1fv(U.uW, new Float32Array(s.w));
        gl.uniform1f(U.uTime, s.time || 0); gl.uniform1f(U.uAspect, aspect);
        gl.uniform1f(U.uFit, s.fit != null ? s.fit : Math.min(1, aspect / 1.3));
        gl.uniform1f(U.uScatter, s.scatter || 0); gl.uniform1f(U.uSize, (s.size || 2) * dpr * (canvas.height / dpr / 800));
        gl.uniform2f(U.uMouse, s.mouse ? s.mouse[0] : 0, s.mouse ? s.mouse[1] : 0);
        gl.uniform3f(U.uOff, s.off ? s.off[0] : 0, s.off ? s.off[1] : 0, s.off ? s.off[2] : 0);
        gl.uniform3f(U.uColA, s.colA[0], s.colA[1], s.colA[2]); gl.uniform3f(U.uColB, s.colB[0], s.colB[1], s.colB[2]);
        gl.uniform1f(U.uAdd, s.add == null ? 1 : s.add); gl.uniform1f(U.uAlpha, s.alpha == null ? 0.6 : s.alpha);
        gl.drawArrays(gl.POINTS, 0, n);
      },
      aspect: function () { return aspect; },
      info: function () { // for checking: is the drawing context alive, and are the shapes sane
        var out = { lost: gl.isContextLost(), err: gl.getError(), w: canvas.width, h: canvas.height, dpr: dpr, n: n, shapes: [] };
        for (var k = 0; k < shapes.length; k++) {
          var a = shapes[k], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], bad = 0;
          for (var i = 0; i < a.length; i++) { var v = a[i]; if (v !== v) { bad++; continue; } if (v < lo[i % 3]) lo[i % 3] = v; if (v > hi[i % 3]) hi[i % 3] = v; }
          out.shapes.push(lo.map(function (x) { return x.toFixed(2); }).join(',') + ' .. ' + hi.map(function (x) { return x.toFixed(2); }).join(',') + (bad ? ' NaN:' + bad : ''));
        }
        return out;
      }
    };
  };
})();
