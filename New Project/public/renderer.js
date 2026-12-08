const faces = [
  [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0], .76, 0],
  [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1], .88, 0],
  [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0], .69, 1],
  [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1], .94, 1],
  [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0], 1.13, 2],
  [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1], .55, 2]
];
const palette = new Map();
function rgb(hex) {
  if (!palette.has(hex)) {
    palette.set(hex, [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16) / 255));
  }
  return palette.get(hex);
}

function box(mesh, x, y, z, w, h, d, color, material = 0, transform = null) {
  const tint = rgb(color);
  for (const [a, b, c, e, light, axis] of faces) {
    for (const [u, v, t] of [a, b, c, a, c, e]) {
      const point = [x + u * w, y + v * h, z + t * d];
      const uv = axis === 2 ? [point[0], point[2]] : [point[axis === 0 ? 0 : 2], point[1]];
      mesh.push(...(transform ? transform(...point) : point), ...tint.map(value => value * light), ...uv, material);
    }
  }
}

function arenaMesh(map) {
  const mesh = [];
  const concrete = '#777c79';
  const walls = { industrial: '#526c70', stone: '#9a886e', brick: '#9f6653' };
  const material = { industrial: 2, stone: 3, brick: 4 }[map.theme];
  box(mesh, -12, -.23, -12, 48, .22, 45, map.floor, 1);
  for (const [x, z, w, d] of [[-.23, -.24, 24.46, .24], [-.23, 21, 24.46, .24], [-.23, 0, .23, 21], [24, 0, .23, 21]]) {
    box(mesh, x, 0, z, w, 2.45, d, concrete, 3);
    box(mesh, x-.025, 2.44, z-.025, w+.05, .12, d+.05, '#45504e', 1);
  }
  for (const [i, [x, z, w, d]] of map.walls.entries()) {
    const color = map.theme === 'industrial' && i % 3 === 0 ? '#a27248' : walls[map.theme];
    box(mesh, x, 0, z, w, 3.35, d, color, material);
    box(mesh, x, 0, z, w, .24, d, '#563f34', 1);
    box(mesh, x, 3.21, z, w, .14, d, concrete, 1);
    if (material === 2) {
      for (const a of [x, x + w - .12]) {
        for (const b of [z, z + d - .12]) {
          box(mesh, a, .24, b, .12, 2.97, .12, '#505351');
        }
      }
    }
  }
  for (const [x, z, w, d] of map.cover) {
    box(mesh, x, 0, z, w, 1.24, d, '#6b5742', 5);
    for (const y of [.06, 1.08]) {
      box(mesh, x, y, z, w, .10, d, '#9a8264');
    }
    for (const dx of [0, w-.09]) {
      for (const dz of [0, d-.09]) box(mesh, x+dx, .15, z+dz, .09, .93, .09, '#4c5049');
    }
  }
  for (const [x, color] of [[.85, '#4e87a3'], [22.95, '#b87349']]) {
    for (let z = 2; z < 19; z += 2) box(mesh, x, -.009, z, .16, .012, 1.03, color);
  }
  for (let i = 0; i < 20; i++) {
    const x = -9 + (i * 53 % 43), z = i % 2 ? 25 + i % 5 : -5 - i % 5;
    box(mesh, x, 0, z, 1.4 + i % 4, 3 + i % 5 * .8, 1.4 + i % 3, '#767b78', 3);
  }
  return mesh;
}

const outfits = {
  Field: ['#647050', '#444b35', '#303732'],
  Urban: ['#6c777e', '#454b57', '#282e37'],
  Sand: ['#a49173', '#675944', '#4a4035']
};
function avatar(mesh, player, time) {
  const { x, y, z, yaw, body, outfit, team } = player;
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const transform = (a, b, d) => [x + a*c + d*s, y + b, z - a*s + d*c];
  const add = (...args) => box(mesh, ...args, 0, transform);
  const [shirt, pants, vest] = outfits[outfit];
  const band = team === 'blue' ? '#48b8ff' : '#ff8f46';
  const skin = body === 'Woman' ? '#b98164' : '#a87459';
  const half = body === 'Woman' ? .19 : .225;
  const stride = Math.sin(time * 13) * (player.moving ? .11 : 0);
  for (const side of [-1, 1]) {
    const left = side < 0 ? -.19 : .038;
    const step = side * stride;
    add(left, .10, -.12 + step, .15, .64, .23, pants);
    add(left-.008, .055, -.13 + step, .17, .16, .29, '#292d29');
    add(left-.005, .32, .09 + step, .16, .17, .036, vest);
    const shoulder = side < 0 ? -half-.115 : half-.016;
    add(shoulder, 1.06, -.11, .135, .34, .216, shirt);
    add(shoulder-.006, 1.25, -.117, .147, .09, .23, band);
    add(shoulder, 1.025, .035, .112, .11, .30, shirt);
    add(shoulder+.005, 1.03, .31, .105, .09, .12, skin);
  }
  add(-.18, .69, -.13, .36, .21, .25, pants);
  add(-half, .88, -.126, half*2, .53, .25, shirt);
  add(-half+.022, .96, -.154, half*2-.044, .40, .30, vest);
  add(-half+.045, 1.02, .148, half*2-.09, .10, .032, band);
  add(-.12, 1.21, -.197, .24, .15, .05, band);
  add(-.070, 1.38, -.066, .14, .16, .14, skin);
  add(-.112, 1.49, -.103, .224, .254, .206, skin);
  add(-.123, 1.67, -.124, .246, .134, .238, '#333732');
  add(-.116, 1.52, -.121, .232, .17, .06, '#3b352c');
  if (body === 'Woman') add(-.052, 1.38, -.161, .104, .19, .078, '#382d25');
  add(-.11, 1.595, .103, .22, .046, .022, '#4c5049');
  add(.09, 1.07, .19, .105, .105, .34, '#353b3a');
  add(.123, 1.109, .51, .04, .044, .20, '#252c2b');
}

function tracer(mesh, [origin, end], own) {
  const [x, y, z] = origin;
  const [dx, dy, dz] = end.map((coordinate, axis) => coordinate - origin[axis]);
  const length = Math.hypot(dx, dy, dz);
  const start = own ? 1.35 : .42;
  if (length <= start) return;
  const yaw = Math.atan2(dx, dz);
  const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
  const transform = (a, b, d) => [x + a*rightX + dx*d/length,
    y + b + dy*d/length, z + a*rightZ + dz*d/length];
  box(mesh, -.016, -.016, start, .032, .032, length-start, '#ffe3a0', 0, transform);
  box(mesh, -.075, -.075, length-.07, .15, .15, .15, '#ffd279', 0, transform);
}

export function makeRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
  if (!gl) throw new Error('WebGL is unavailable. Enable hardware acceleration or try another browser.');
  const program = gl.createProgram();
  function shader(type, source) {
    const handle = gl.createShader(type);
    gl.shaderSource(handle, source);
    gl.compileShader(handle);
    if (!gl.getShaderParameter(handle, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(handle));
    gl.attachShader(program, handle);
  }
  shader(gl.VERTEX_SHADER, `
    attribute vec3 position, tint;
    attribute vec2 uv;
    attribute float material;
    uniform vec3 eye, right, up, forward;
    uniform vec2 zoom;
    varying vec3 vTint;
    varying vec2 vUV;
    varying float vMat, depth;
    void main() {
      vec3 delta = position - eye;
      depth = dot(delta, forward);
      gl_Position = vec4(dot(delta,right)*zoom.x, dot(delta,up)*zoom.y, depth*1.001-0.060, depth);
      vTint = tint; vUV = uv; vMat = material;
    }
  `);
  shader(gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying vec3 vTint;
    varying vec2 vUV;
    varying float vMat, depth;
    uniform vec3 sky;
    float grain(vec2 p) {
      return fract(sin(dot(mod(p, 251.0), vec2(12.9898, 78.233))) * 437.58);
    }
    void main() {
      float grit = grain(floor(vUV * 70.0));
      float shade = 0.94 + 0.11 * grit;
      if (vMat > 4.5) {
        shade *= 0.85 + 0.18 * grain(vec2(floor(vUV.x * 6.0), floor(vUV.y * 72.0)));
        if (fract(vUV.x * 5.0) < 0.04) shade *= 0.72;
      } else if (vMat > 2.5) {
        vec2 masonry = vUV * (vMat > 3.5 ? vec2(2.6, 6.5) : vec2(1.3, 2.3));
        masonry.x += 0.5 * mod(floor(masonry.y), 2.0);
        shade *= 0.84 + 0.28 * grain(floor(masonry));
        if (min(fract(masonry.x), fract(masonry.y)) < 0.045) shade *= 0.62;
      } else if (vMat > 1.5) {
        shade *= 0.79 + 0.27 * smoothstep(0.12, 0.48, fract(vUV.x * 7.0));
      } else if (vMat > 0.5) {
        shade *= 0.78 + 0.23 * grain(floor(vUV * 3.0));
      }
      vec3 color = vTint * mix(shade, 0.98, smoothstep(8.0, 28.0, depth));
      gl_FragColor = vec4(mix(color, sky, clamp((depth - 5.0) * 0.012, 0.0, 0.52)), 1.0);
    }
  `);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const attributes = ['position', 'tint', 'uv', 'material'].map(name => gl.getAttribLocation(program, name));
  attributes.forEach(index => gl.enableVertexAttribArray(index));
  const uniforms = Object.fromEntries(['eye', 'right', 'up', 'forward', 'zoom', 'sky'].map(name => [name, gl.getUniformLocation(program, name)]));
  const world = gl.createBuffer(), moving = gl.createBuffer();
  let sky = rgb('#9facb2'), worldCount = 0;
  function upload(buffer, mesh, usage) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), usage);
  }
  function draw(buffer, count) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let offset = 0;
    [3, 3, 2, 1].forEach((width, i) => {
      gl.vertexAttribPointer(attributes[i], width, gl.FLOAT, false, 36, offset);
      offset += width * 4;
    });
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }
  function camera(x, y, z, yaw, pitch) {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const sp = Math.sin(pitch), cp = Math.cos(pitch);
    gl.uniform3f(uniforms.eye, x, y, z);
    gl.uniform3f(uniforms.right, c, 0, -s);
    gl.uniform3f(uniforms.up, -s*sp, cp, -c*sp);
    gl.uniform3f(uniforms.forward, s*cp, sp, c*cp);
  }
  return {
    arena(map) {
      sky = rgb(map.sky);
      const mesh = arenaMesh(map);
      upload(world, mesh, gl.STATIC_DRAW);
      worldCount = mesh.length / 9;
    },
    render(view, players, time, gun, shots = [], ownId) {
      const scale = Math.min(devicePixelRatio || 1, 1.25, 1600 / Math.max(1, canvas.clientWidth));
      const width = Math.max(1, Math.round(canvas.clientWidth * scale));
      const height = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const aspect = width / height;
      const zoomY = Math.min(1.52, 2.05 * aspect);
      gl.viewport(0, 0, width, height);
      gl.clearColor(...sky, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform3fv(uniforms.sky, sky);
      gl.uniform2f(uniforms.zoom, zoomY/aspect, zoomY);
      camera(view.x, view.y, view.z, view.yaw, view.pitch);
      draw(world, worldCount);
      const mesh = [];
      for (const player of players) avatar(mesh, player, time);
      for (const shot of shots) tracer(mesh, shot.points, shot.id === ownId);
      if (mesh.length) {
        upload(moving, mesh, gl.DYNAMIC_DRAW);
        draw(moving, mesh.length / 9);
      }
      if (!gun) return;
      gl.clear(gl.DEPTH_BUFFER_BIT);
      camera(0, 0, 0, 0, 0);
      const model = [];
      const bob = gun.moving ? Math.sin(time * 11) * .012 : Math.sin(time * 2) * .0025;
      const add = (x,y,z,...rest) => box(model, x+.075/aspect, y+bob-gun.reload*.12, z-gun.recoil*.065, ...rest);
      const size = { Carbine: .25, SMG: .15, Scout: .37 }[gun.name];
      add(.04,-.17,.25,.105,.092,.33,'#343d3c');
      add(.038,-.102,.36,.111,.02,.24,'#596160');
      add(.053,-.207,.38,.084,.068,.075,'#252d2c');
      add(.065,-.131,.56,.063,.044,size,'#222827');
      add(.06,-.14,.56+size,.072,.06,.045,'#333a39');
      add(.077,-.083,.55,.031,.034,.037,'#2a302e');
      if (gun.name === 'Scout') add(.051,-.078,.36,.074,.069,.18,'#2d3533');
      add(.104,-.204,.28,.097,.073,.16,'#665243');
      add(.003,-.197,.46,.105,.067,.13,'#685243');
      if (gun.recoil > .45) {
        add(.035,-.153,.60+size,.12,.09,.15,'#ffb044');
        add(.063,-.128,.64+size,.066,.042,.18,'#fff2b1');
        add(.084,-.187,.62+size,.023,.16,.045,'#ffd27a');
      }
      upload(moving, model, gl.DYNAMIC_DRAW);
      draw(moving, model.length / 9);
    }
  };
}
