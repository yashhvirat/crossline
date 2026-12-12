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

function truss(mesh, x, z, span, height, color) {
  for (const a of [x, x+span]) box(mesh, a, 0, z, .24, height, .26, color, 2);
  box(mesh, x, height-.23, z, span+.24, .26, .28, color, 2);
  for (const side of [-1, 1]) {
    const angle = side * Math.PI / 4;
    const transform = (a,b,c) => [x+span*.5+a*Math.cos(angle)-b*Math.sin(angle),
      height*.71+a*Math.sin(angle)+b*Math.cos(angle), z+c];
    box(mesh,-span*.32,-.075,-.025,span*.64,.15,.21,color,2,transform);
  }
}

function villageRoof(mesh, x, y, z, width, depth, wallTint) {
  box(mesh, x, 0, z, width, y, depth, wallTint, 4);
  for (const side of [-1, 1]) {
    const rise = 1.4, run = width*.5+.16;
    const angle = side * -Math.atan2(rise, run);
    const transform = (a,b,c) => [x+width*.5+a*Math.cos(angle)-b*Math.sin(angle),
      y+rise+a*Math.sin(angle)+b*Math.cos(angle), z+c];
    const length = Math.hypot(run, rise);
    box(mesh, side < 0 ? -length : 0, 0, -.18, length, .14, depth+.36, '#5d473e', 5, transform);
  }
  box(mesh, x+width*.70, y-.1, z+depth*.67, .45, 1.55, .43, '#827464', 4);
  box(mesh, x+width*.70-.048, y+1.44, z+depth*.67-.048, .55, .12, .53, '#bea58c', 3);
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
      if (material === 4 && d > 2) {
        for (const face of [z-.023, z+d]) {
          for (const slot of [.24,.67]) {
            box(mesh,x+w*slot,1.49,face,.50,.74,.024,'#453e35',5);
            box(mesh,x+w*slot-.045,1.42,face-.014,.59,.10,.054,'#9d8a73',3);
            box(mesh,x+w*slot+.225,1.49,face-.009,.04,.73,.04,'#877660',5);
          }
        }
      }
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
    truss(mesh, 25.5, 9.9, 7.3, 9.1, '#5f6b65');
    truss(mesh, 25.5, 15.4, 7.3, 9.1, '#5f6b65');
    box(mesh, 28.35, 5.4, 10.0, 3.1, 2.06, 5.4, '#87785b', 2);
    box(mesh, 27.95, 7.47, 10.2, .19, 1.53, .17, '#323e37');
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
  for (const [x, z, w, d] of map.roof ?? []) {
    box(mesh,x,4.15,z,w,.22,d,'#5f6d67',2);
    for (let a = x+.26; a < x+w; a += 1.65) {
      box(mesh,a,4.18,z-.04,.11,.25,d+.08,'#36443e',2);
    }
    for (const b of [z+.24,z+d-.41]) {
      box(mesh,x,4.15,b,w,.14,.17,'#3f4c44');
    }
    for (const a of [x+1.7,x+5.1,x+8.2]) {
      box(mesh,a,4.134,z+d*.5,.89,.018,.18,'#d5ceb0');
      groundShadow(mesh,a+.2,z+d*.44,2.7,2.95,.27);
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
    if (map.theme === 'brick') {
      villageRoof(mesh,-8,4.2,9.5,4.4,5.2,'#a57c61');
      villageRoof(mesh,26.6,4.6,4.3,5.1,4.8,'#9a725c');
      villageRoof(mesh,14.8,4.1,25.1,5.2,5.5,'#8f745d');
    }
  } else {
    truss(mesh, -11.1, 11.6, 6.1, 6.2, '#7c7053');
    box(mesh, -10.95, 5.92, 11.6, 6.2, .25, .66, '#696455', 2);
    box(mesh, -11.1, 6.15, 11.6, 6.4, .45, .51, '#98825c', 3);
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
const barrelLengths = { Carbine: .30, SMG: .17, Scout: .47, Breach: .41, Sidearm: .09 };

function avatar(mesh, player, time, detailed, pose) {
  const { x, y, z, yaw, body, outfit, color: band } = player;
  const weapon = player.weapon_slot === 2 ? 'Sidearm' : player.weapon;
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const world = (a, b, d) => {
    a += (player.lean || 0)*Math.max(0,b-.85)*.17;
    b -= Math.min(.48, b*.51)*pose.crouch;
    const height = Math.max(.06, .27 + d*.54 + Math.max(0,b-1.30)*.14);
    d += ((b-.90)*.83 + d*.23-d)*pose.prone;
    b += (height-b)*pose.prone;
    return [x + a*c + d*s, y + b, z - a*s + d*c];
  };
  const template = detailed ? closeMesh : farMesh;
  const oval = (point, size, color, mat = 0) => sculpt(mesh, point, size, color, mat, world, template);
  const joint = (a, b, w, d, color, mat = 7) => limb(mesh, a, b, w, d, color, mat, world, template);
  const fitted = body === 'Woman';
  const [shirt, pants, vest, trim] = outfits[outfit];
  const skin = fitted ? '#b68870' : '#9d7057';
  const shoulder = fitted ? .202 : .23;
  const hip = fitted ? .137 : .146;
  const pace = player.stance === 'prone' ? 5 : player.stance === 'crouch' ? 7 : player.sprint ? 16 : 11;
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
  oval([0,1.13+bob,-.235], [shoulder*.76,.195,.088], trim, 7);
  box(mesh,-.103,1.20+bob,-.326,.206,.052,.024,band,0,world);
  box(mesh,-.15,.873+bob,-.135,.30,.069,.264,'#3c3c31',7,world);
  for (const offset of [-.118,-.036,.046]) {
    box(mesh,offset,.998+bob,.10,.070,.122,.079,vest,7,world);
    box(mesh,offset,1.102+bob,.108,.070,.033,.084,trim,7,world);
  }
  for (const a of [-.1,.1]) {
    box(mesh,a-.015,1.034+bob,-.322,.03,.158,.023,vest,7,world);
    box(mesh,a-.024,.99+bob,-.289,.048,.052,.036,'#373d37',0,world);
  }
  oval([0,1.455+bob,0], [.064,.092,.066], skin);
  oval([0,1.605+bob,.01], [.108,.149,.111], skin);
  oval([0,1.706+bob,-.006], [.13,.102,.125], '#353a32', 7);
  oval([0,1.641+bob,-.043], [.122,.082,.10], '#3c4138');
  oval([0,1.659+bob,.021],[.136,.033,.122],'#53584c');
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
    const patchX = side < 0 ? upper[0]-.086 : upper[0]+.071;
    box(mesh,patchX,1.287+bob,-.071,.018,.046,.091,band,0,world);
    joint(elbow, hand, .067, .074, shirt);
    oval(hand, [.052,.049,.077], '#404139', 7);
  }
  const barrel = barrelLengths[weapon];
  gun(.103,-.041,.052,.103,.086,.21,'#404842');
  if (weapon !== 'Sidearm') gun(.093,-.043,.232,.119,.083,.229,weapon === 'Breach' ? '#584735' : '#333e3b');
  else gun(.111,-.043,.194,.081,.076,.195,'#333e3b');
  gun(.105,.041,.254,.089,.025,.156,'#676d62');
  gun(.113,-.154,.295,.075,.118,.066,'#252e2d');
  const muzzle = weapon === 'Sidearm' ? .34 : .44;
  gun(.132,-.015,muzzle,.053,.048,barrel,'#292e2b');
  gun(.125,-.025,muzzle-.008+barrel,.066,.066,.058,'#39413d');
  if (weapon === 'Scout') gun(.114,.066,.275,.071,.067,.15,'#242d2d');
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
    uniform vec3 sky, grade;
    uniform float quarry;
    uniform sampler2D asphaltTexture, concreteTexture, brickTexture, woodTexture, gravelTexture, pavingTexture, steelTexture;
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
      float grit = grain(floor(vUV * 95.0));
      float marks = noise(vUV*4.5) * .68 + noise(vUV*19.0) * .32;
      float shade = .94 + .06*grit + .07*marks;
      vec3 surface = vec3(.5);
      vec2 uv = vUV;
      if (vMat > 6.5) {
        vec2 pattern = floor(vUV * 12.0);
        float textile = smoothstep(.29,.74,noise(vUV*8.3) + .22*noise(vUV*17.7));
        shade *= .71 + .33*textile + .11*grain(pattern);
        surface = vec3(.43,.45,.41) + textile*.12;
      } else if (vMat > 5.5) {
        surface = texture2D(pavingTexture, uv*.53).rgb;
      } else if (vMat > 4.5) {
        surface = texture2D(woodTexture, vec2(uv.y, uv.x)*.63).rgb;
      } else if (vMat > 3.5) {
        surface = texture2D(brickTexture, uv*.64).rgb;
      } else if (vMat > 2.5) {
        surface = texture2D(concreteTexture, uv*.34).rgb;
      } else if (vMat > 1.5) {
        float rib = fract(vUV.x * 7.0);
        shade *= .65 + .33*smoothstep(.08,.29,rib) + .14*smoothstep(.72,.86,rib);
        float chipped = smoothstep(.47,.76,noise(uv*vec2(3.0,7.0)) + noise(uv*1.3)*.25);
        vec3 steel = texture2D(steelTexture,uv*.39).rgb;
        surface = mix(vec3(dot(steel,vec3(.31,.55,.14)))*1.24, vec3(.55,.34,.23), chipped*.29);
      } else if (vMat > 0.5) {
        surface = quarry > .5 ? texture2D(gravelTexture, uv*.39).rgb : texture2D(asphaltTexture, uv*.28).rgb;
      }
      vec3 color = vTint * shade * (.46 + surface*1.55);
      color = mix(color, sqrt(max(color,vec3(0.0)))*.79, .20) * grade;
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
  const uniforms = Object.fromEntries(['eye', 'right', 'up', 'forward', 'zoom', 'sky', 'grade', 'quarry'].map(name => [name, gl.getUniformLocation(program, name)]));
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
  for (const [unit, name] of ['asphalt', 'concrete', 'brick', 'wood', 'gravel', 'paving', 'steel'].entries()) {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array([128, 128, 128, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (anisotropy) {
      const limit = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
      gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(limit, 4));
    }
    gl.uniform1i(gl.getUniformLocation(program, name + 'Texture'), unit);
    const bitmap = new Image();
    bitmap.onload = () => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
    };
    bitmap.src = 'materials/' + name + '.jpg';
  }
  const world = gl.createBuffer(), moving = gl.createBuffer();
  let sky = rgb('#9facb2'), worldCount = 0;
  let grade = [1, 1, 1], quarry = false;
  let quality = 'Auto', adaptive = 1, previous = 0, average = 16, frames = 0, triangles = 0;
  const poses = new Map();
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
    setQuality(value) { quality = value; },
    get triangles() { return triangles; },
    arena(map) {
      sky = rgb(map.sky);
      quarry = map.theme === 'stone';
      grade = { industrial: [.99,1.02,1.06], stone: [1.14,1.04,.90], brick: [1.07,1.06,.97] }[map.theme];
      const mesh = arenaMesh(map);
      upload(world, mesh, gl.STATIC_DRAW);
      worldCount = mesh.length / 9;
    },
    render(view, players, time, shots = []) {
      const elapsed = time * 1000 - previous;
      previous = time * 1000;
      if (elapsed > 0 && elapsed < 160) average += (elapsed-average)*.05;
      if (++frames % 50 === 0 && quality === 'Auto') {
        adaptive = average > 24 ? Math.max(.58, adaptive-.09) :
          average < 17.2 ? Math.min(1.20, adaptive+.04) : adaptive;
      }
      const cap = { Auto: adaptive, Low: .65, Medium: .9, High: 1.18, Ultra: 1.55 }[quality] ?? 1;
      const scale = Math.min(1.55, cap, 1920 / Math.max(1, canvas.clientWidth));
      const width = Math.max(1, Math.round(canvas.clientWidth * scale));
      const height = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const aspect = width / height;
      const zoomY = Math.min(1.52, 2.05 * aspect) * (view.zoom || 1);
      gl.viewport(0, 0, width, height);
      gl.clearColor(...sky, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform3fv(uniforms.sky, sky);
      gl.uniform3fv(uniforms.grade, grade);
      gl.uniform1f(uniforms.quarry, Number(quarry));
      gl.uniform2f(uniforms.zoom, zoomY/aspect, zoomY);
      camera(view.x, view.y, view.z, view.yaw, view.pitch);
      draw(world, worldCount);
      const mesh = [];
      const visible = new Set();
      const animationBlend = 1-Math.exp(-Math.min(.075, elapsed/1000)*12);
      for (const player of players) {
        visible.add(player.id);
        const targets = { crouch: Number(player.stance === 'crouch'), prone: Number(player.stance === 'prone') };
        const pose = poses.get(player.id) ?? { ...targets };
        pose.crouch += (targets.crouch-pose.crouch)*animationBlend;
        pose.prone += (targets.prone-pose.prone)*animationBlend;
        poses.set(player.id, pose);
        avatar(mesh, player, time, Math.hypot(player.x-view.x, player.z-view.z) < 9, pose);
      }
      for (const id of poses.keys()) if (!visible.has(id)) poses.delete(id);
      for (const shot of shots) tracer(mesh, shot.points);
      if (mesh.length) {
        upload(moving, mesh, gl.DYNAMIC_DRAW);
        draw(moving, mesh.length / 9);
      }
      triangles = Math.round((worldCount + mesh.length / 9) / 3);
    }
  };
}
