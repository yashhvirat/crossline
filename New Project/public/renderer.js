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
  const concrete = '#8f9285';
  const walls = { industrial: '#526d70', stone: '#aa9678', brick: '#a4735d' };
  const material = { industrial: 2, stone: 3, brick: 4 }[map.theme];
  box(mesh, -53, -28, -53, 130, 83, 127, '#ffffff', 9);
  box(mesh, -24, -.23, -24, 72, .22, 69, map.floor, map.theme === 'brick' ? 6 : 1);
  for (const [x, z, w, d] of [[-.23, -.24, 24.46, .24], [-.23, 21, 24.46, .24], [-.23, 0, .23, 21], [24, 0, .23, 21]]) {
    box(mesh, x, 0, z, w, 2.45, d, concrete, map.theme === 'brick' ? 4 : 3);
    box(mesh, x-.025, 2.44, z-.025, w+.05, .12, d+.05, '#45504e', 1);
    box(mesh, x-.012, .26, z-.012, w+.024, .075, d+.024, '#686b62', 1);
  }
  for (const [i, [x, z, w, d]] of map.walls.entries()) {
    const color = map.theme === 'industrial' && i % 3 === 0 ? '#a27248' : walls[map.theme];
    box(mesh, x, 0, z, w, 3.35, d, color, material);
    groundShadow(mesh, x+w*.5+.23, z+d*.5+.24, w*.67+.30, d*.65+.30, .38);
    box(mesh, x-.009, 0, z-.009, w+.018, .24, d+.018, '#686054', 1);
    box(mesh, x-.018, 3.21, z-.018, w+.036, .14, d+.036, concrete, 1);
    if (material === 2) {
      for (const a of [x, x + w - .12]) {
        for (const b of [z, z + d - .12]) {
          box(mesh, a, .24, b, .12, 2.97, .12, '#505351');
        }
      }
      for (const door of [z-.013, z+d-.005]) {
        for (const bar of [.22, .50, .78]) {
          box(mesh, x+w*bar, .35, door, .043, 2.7, .018, '#303d39', 1);
          box(mesh, x+w*bar-.06, 1.10, door-.004, .19, .052, .025, '#b3a68c');
        }
        box(mesh, x+.17, 2.35, door-.005, .31, .18, .028, '#ad9666', 1);
      }
    } else {
      const column = material === 4 ? '#bcb19c' : '#94826d';
      for (const a of [x, x+w-.12]) {
        box(mesh, a, .23, z-.018, .105, 2.91, d+.036, column, 3);
      }
      box(mesh, x-.012, 2.64, z-.012, w+.024, .105, d+.024, column, 3);
    }
  }
  for (const [x, z, w, d] of map.cover) {
    groundShadow(mesh, x+w*.5+.14, z+d*.5+.18, w*.68+.20, d*.68+.20, .43);
    const crate = map.theme === 'industrial' ? '#82694d' : '#746149';
    box(mesh, x, 0, z, w, 1.24, d, crate, 5);
    for (const y of [.06, 1.08]) {
      box(mesh, x-.011, y, z-.011, w+.022, .10, d+.022, '#9d8667', 5);
    }
    for (const dx of [0, w-.09]) {
      for (const dz of [0, d-.09]) box(mesh, x+dx, .15, z+dz, .09, .93, .09, '#4c5049');
    }
  }
  if (map.theme === 'industrial') {
    for (const x of [2.5, 21.4]) {
      for (let z = 1; z < 20; z += 2) box(mesh, x, -.009, z, .11, .011, 1.13, '#baab79', 1);
    }
    for (const x of [-5, 28]) {
      box(mesh, x, 0, 4, .19, 7.3, .19, '#44514b', 2);
      box(mesh, x-.35, 7.18, 3.87, .90, .15, .48, '#363f3c');
      box(mesh, x-.23, 7.16, 3.92, .63, .025, .30, '#ded6b6');
      box(mesh, x, 0, 17, .23, 6.1, .23, '#5a635a', 2);
    }
  }
  const place = (x,y,z) => [x,y,z];
  const landscape = map.theme === 'stone' ? '#96846a' : '#6c7766';
  for (let i = 0; i < 24; i++) {
    const x = -21 + (i * 53 % 68), z = i % 2 ? 31 + i % 8 : -11 - i % 8;
    sculpt(mesh, [x,-.9,z], [4+i%5, 4+i%6, 3+i%4], landscape, 3, place, farMesh);
  }
  if (map.theme !== 'stone') {
    const foliage = ['#556246','#626b4e','#667358'];
    for (let i = 0; i < 13; i++) {
      const x = i % 2 ? -3 - i%4 : 27 + i%4, z = -5 + (i * 17 % 32);
      const h = 2.9 + (i % 4)*.29;
      box(mesh,x-.09,0,z-.09,.18,h,.18,'#615546',5);
      for (const a of [-.56,.45]) {
        sculpt(mesh,[x+a,h+.26,z+a*.4],[1.05,1.2,.96],foliage[i%3],7,place,farMesh);
      }
      sculpt(mesh,[x,h+.93,z],[.86,1.05,.88],foliage[(i+1)%3],7,place,farMesh);
    }
  } else {
    for (let i = 0; i < 16; i++) {
      const x = i % 2 ? -3 - i%6 : 27 + i%6, z = -3 + (i * 19 % 28);
      sculpt(mesh,[x,.23,z],[1.03+i%2,1.62+i%3*.43,1.12+i%2],'#8a7861',3,place,farMesh);
    }
  }
  return mesh;
}

function sphereTemplate(sides, rows) {
  const points = [];
  for (let row = 0; row < rows; row++) {
    for (let side = 0; side < sides; side++) {
      for (const [u, v] of [[0,0], [0,1], [1,1], [0,0], [1,1], [1,0]]) {
        const longitude = (side + u) * Math.PI * 2 / sides;
        const latitude = (row + v) * Math.PI / rows;
        const x = Math.sin(latitude) * Math.cos(longitude);
        const y = Math.cos(latitude);
        const z = Math.sin(latitude) * Math.sin(longitude);
        const light = .72 + .35*Math.max(0, x*.32 + y*.83 - z*.46);
        points.push(x, y, z, light);
      }
    }
  }
  return points;
}

const closeMesh = sphereTemplate(10, 6);
const farMesh = sphereTemplate(6, 3);

function sculpt(mesh, point, size, tint, material, transform, template) {
  const [x, y, z] = point, [rx, ry, rz] = size;
  const [red, green, blue] = rgb(tint);
  for (let i = 0; i < template.length; i += 4) {
    const a = template[i]*rx, b = template[i+1]*ry, c = template[i+2]*rz;
    const lit = template[i+3];
    mesh.push(...transform(x+a, y+b, z+c), red*lit, green*lit, blue*lit, x+a, y+b+z*.43, material);
  }
}

function limb(mesh, from, to, width, depth, color, material, world, template) {
  const delta = to.map((value, i) => value - from[i]);
  const length = Math.hypot(...delta);
  const [x, y, z] = delta.map(value => value / length);
  const norm = Math.hypot(y, z);
  const [sx, sy, sz] = norm > .0001 ? [0, z/norm, -y/norm] : [0, 0, 1];
  const [tx, ty, tz] = [sy*z-sz*y, sz*x-sx*z, sx*y-sy*x];
  const center = from.map((value, i) => (value + to[i])*.5);
  sculpt(mesh, [0, 0, 0], [width, length*.61, depth], color, material,
    (a, b, c) => world(center[0]+a*sx+b*x+c*tx, center[1]+a*sy+b*y+c*ty, center[2]+a*sz+b*z+c*tz),
    template);
}

function groundShadow(mesh, x, z, horizontal, vertical, opacity) {
  for (const [a, b] of [[-1,-1], [-1,1], [1,1], [-1,-1], [1,1], [1,-1]]) {
    mesh.push(x+a*horizontal, .014, z+b*vertical, opacity, 0, 0, a, b, 8);
  }
}

const outfits = {
  Field: ['#6c7453', '#535840', '#373e36', '#767353'],
  Urban: ['#68777d', '#434c51', '#30383d', '#899497'],
  Sand: ['#aa9270', '#796448', '#504334', '#c0a887']
};
const barrelLengths = { Carbine: .30, SMG: .17, Scout: .47 };

function avatar(mesh, player, time, detailed) {
  const { x, y, z, yaw, body, outfit, color: band } = player;
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const world = (a, b, d) => [x + a*c + d*s, y + b, z - a*s + d*c];
  const template = detailed ? closeMesh : farMesh;
  const oval = (point, size, color, mat = 0) => sculpt(mesh, point, size, color, mat, world, template);
  const joint = (a, b, w, d, color, mat = 7) => limb(mesh, a, b, w, d, color, mat, world, template);
  const fitted = body === 'Woman';
  const [shirt, pants, vest, trim] = outfits[outfit];
  const skin = fitted ? '#b68870' : '#9d7057';
  const shoulder = fitted ? .202 : .23;
  const hip = fitted ? .137 : .146;
  const pace = player.sprint ? 16 : 11;
  const gait = player.moving ? Math.sin(time * pace) : 0;
  const bob = player.moving && !player.y ? Math.abs(gait) * .027 : 0;
  const pitch = player.pitch * .75 - (player.reload || 0)*.46 + (player.recoil || 0)*.05;
  const ap = Math.sin(pitch), bp = Math.cos(pitch);
  const aim = (a, b, d) => [a, 1.37+b*bp+d*ap+bob, d*bp-b*ap];
  const gunWorld = (a, b, d) => world(...aim(a,b,d));
  const gun = (a,b,d,w,h,l,tint) => box(mesh,a,b,d,w,h,l,tint,0,gunWorld);

  groundShadow(mesh, x+.14, z+.09, .62+y*.12, .48+y*.12, .45/(1+y));
  oval([0,.89+bob,0], [hip+.04,.16,.128], pants, 7);
  oval([0,1.13+bob,0], [shoulder,.30,.148], shirt, 7);
  oval([0,1.23+bob,.029], [shoulder*.88,.21,.142], vest, 7);
  oval([0,1.16+bob,-.133], [shoulder*.81,.24,.108], vest, 7);
  oval([0,1.13+bob,-.215], [shoulder*.66,.18,.04], trim, 7);
  box(mesh,-.105,1.20+bob,-.258,.21,.079,.026,band,0,world);
  for (const a of [-.1,.1]) {
    box(mesh,a-.027,1.14+bob,-.254,.054,.12,.022,vest,7,world);
  }
  oval([0,1.455+bob,0], [.064,.092,.066], skin);
  oval([0,1.605+bob,.01], [.108,.149,.111], skin);
  oval([0,1.706+bob,-.006], [.13,.102,.125], '#353a32', 7);
  oval([0,1.641+bob,-.043], [.122,.082,.10], '#3c4138');
  box(mesh,-.102,1.626+bob,.086,.204,.038,.048,'#4c514a',0,world);
  if (fitted) oval([0,1.47+bob,-.126], [.057,.119,.054], '#3f342c');

  for (const side of [-1, 1]) {
    const stride = gait * side * (player.sprint ? .27 : .18);
    const foot = [side*hip,.094+Math.max(0,-stride)*.27+(y ? .13 : 0),stride+.042];
    const knee = [side*(hip+.015),.46+bob,stride*.50+(y ? .18 : .025)];
    joint([side*hip,.85+bob,0], knee, .097, .103, pants);
    joint(knee, foot, .074, .082, pants);
    oval([knee[0],knee[1],knee[2]+.057], [.072,.091,.057], vest);
    oval([foot[0],foot[1]-.027,foot[2]+.052], [.081,.075,.139], '#2c332f');
    const upper = [side*shoulder, 1.375+bob,-.014];
    const elbow = [side*(shoulder+.07),1.172+bob,.116];
    const hand = side > 0 ? aim(.155,-.058,.249) : aim(.155,-.07,.44);
    joint(upper, elbow, .092, .094, shirt);
    joint(upper, upper.map((value, i) => value+(elbow[i]-value)*.35), .094, .096, band, 0);
    joint(elbow, hand, .067, .074, shirt);
    oval(hand, [.052,.049,.077], '#404139', 7);
  }
  const barrel = barrelLengths[player.weapon];
  gun(.103,-.041,.052,.103,.086,.21,'#404842');
  gun(.093,-.043,.232,.119,.083,.229,'#333e3b');
  gun(.105,.041,.254,.089,.025,.156,'#676d62');
  gun(.113,-.154,.295,.075,.118,.066,'#252e2d');
  gun(.132,-.015,.44,.053,.048,barrel,'#292e2b');
  gun(.125,-.025,.432+barrel,.066,.066,.058,'#39413d');
  if (player.weapon === 'Scout') gun(.114,.066,.275,.071,.067,.15,'#242d2d');
  if (player.recoil > .48) {
    gun(.11,-.026,.48+barrel,.091,.082,.13,'#ffb642');
    gun(.128,.005,.49+barrel,.053,.035,.19,'#fff0ae');
  }
}

function tracer(mesh, [origin, end]) {
  const [x, y, z] = origin;
  const [dx, dy, dz] = end.map((coordinate, axis) => coordinate - origin[axis]);
  const length = Math.hypot(dx, dy, dz);
  const start = .49;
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
    varying vec3 vTint, vDirection;
    varying vec2 vUV;
    varying float vMat, depth;
    void main() {
      vec3 delta = position - eye;
      depth = dot(delta, forward);
      float clipDepth = material > 8.5 ? depth * .99998 : depth*1.001-0.060;
      gl_Position = vec4(dot(delta,right)*zoom.x, dot(delta,up)*zoom.y, clipDepth, depth);
      vTint = tint; vUV = uv; vMat = material; vDirection = delta;
    }
  `);
  shader(gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying vec3 vTint, vDirection;
    varying vec2 vUV;
    varying float vMat, depth;
    uniform vec3 sky;
    float grain(vec2 p) {
      vec2 h = fract(mod(p, 251.0) * vec2(.1031, .11369));
      h += dot(h, h.yx + 19.19);
      return fract(h.x * h.y);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), t = fract(p);
      t *= t * (3.0 - 2.0*t);
      return mix(mix(grain(i), grain(i+vec2(1,0)), t.x),
        mix(grain(i+vec2(0,1)), grain(i+vec2(1,1)), t.x), t.y);
    }
    void main() {
      if (vMat > 8.5) {
        vec3 dir = normalize(vDirection);
        float height = max(0.0, dir.y);
        vec3 color = mix(sky*1.16 + vec3(.03,.024,.012), sky*vec3(.62,.80,.99), smoothstep(0.0,.83,height));
        vec2 clouds = dir.xz / max(.17, height) * 3.6;
        float wisps = noise(clouds)*.68 + noise(clouds*2.2)*.32;
        color = mix(color, vec3(.94,.915,.858), smoothstep(.48,.82,wisps)*smoothstep(.04,.24,height)*.75);
        float sun = max(0.0, dot(dir, normalize(vec3(-.5,.74,.41))));
        color += vec3(.37,.245,.109)*pow(sun,22.0) + vec3(.42,.36,.24)*pow(sun,190.0);
        gl_FragColor = vec4(color, 1.0);
        return;
      }
      if (vMat > 7.5) {
        gl_FragColor = vec4(.06,.072,.061, (1.0-smoothstep(.21, 1.0, length(vUV)))*vTint.r);
        return;
      }
      float grit = grain(floor(vUV * 70.0));
      float marks = noise(vUV*4.5) * .68 + noise(vUV*19.0) * .32;
      float shade = .84 + .13*grit + .17*marks;
      if (vMat > 6.5) {
        vec2 pattern = floor(vUV * 12.0);
        shade *= .80 + .29*noise(vUV*14.0) + .05*grain(pattern);
      } else if (vMat > 5.5) {
        vec2 tile = vUV * 1.17;
        tile.x += .5*mod(floor(tile.y),2.0);
        vec2 seam = min(fract(tile), 1.0-fract(tile));
        shade *= .83 + .21*grain(floor(tile));
        shade *= mix(.73, 1.0, smoothstep(.008,.036,min(seam.x,seam.y)));
      } else if (vMat > 4.5) {
        shade *= 0.85 + 0.18 * grain(vec2(floor(vUV.x * 6.0), floor(vUV.y * 72.0)));
        if (fract(vUV.x * 5.0 + marks*.045) < 0.04) shade *= 0.72;
      } else if (vMat > 2.5) {
        vec2 masonry = vUV * (vMat > 3.5 ? vec2(2.6, 6.5) : vec2(1.3, 2.3));
        masonry.x += 0.5 * mod(floor(masonry.y), 2.0);
        shade *= 0.84 + 0.28 * grain(floor(masonry));
        if (min(fract(masonry.x), fract(masonry.y)) < 0.045) shade *= 0.62;
      } else if (vMat > 1.5) {
        float rib = fract(vUV.x * 7.0);
        shade *= .72 + .26*smoothstep(.07,.37,rib) + .10*smoothstep(.70,.87,rib);
        shade *= .87 + .20*noise(vec2(vUV.x*27.0,vUV.y*1.2));
      } else if (vMat > 0.5) {
        shade *= 0.78 + 0.23 * grain(floor(vUV * 3.0));
      }
      vec3 color = vTint * mix(shade, .99, smoothstep(9.0, 32.0, depth));
      color *= vec3(1.055,1.026,.975);
      gl_FragColor = vec4(mix(color, sky, clamp((depth-4.0)*.012, 0.0, .54)), 1.0);
    }
  `);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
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
    render(view, players, time, shots = []) {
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
      for (const player of players) {
        avatar(mesh, player, time, Math.hypot(player.x-view.x, player.z-view.z) < 9);
      }
      for (const shot of shots) tracer(mesh, shot.points);
      if (mesh.length) {
        upload(moving, mesh, gl.DYNAMIC_DRAW);
        draw(moving, mesh.length / 9);
      }
    }
  };
}
