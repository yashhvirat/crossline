import { makeRenderer } from './renderer.js?v=third-person';

const $ = id => document.getElementById(id);
const keys = new Set();
const touch = matchMedia('(pointer: coarse)').matches;
const camera = { yaw: 0, pitch: -.08 };
const local = { x: 0, z: 0, y: 0, vy: 0 };
const correction = { x: 0, z: 0 };
const others = new Map();
const tracers = new Map();
const movement = { forward: 0, side: 0 };
let code = new URLSearchParams(location.search).get('room') || '';
let joined = null, maps, teams, renderer, state, me, shownArena;
let firing = false, tapShot = false, reload = false, lastFrame = 0;
let jump = false, lastJump = -Infinity;
let hitUntil = 0, hurtUntil = 0, recoilUntil = 0, audioContext;
let lastFeed = '';
let lastRoster = '', lastScore = '';
let teamPending = '', starting = false;
let session = 0;
let admin = { required: false, authenticated: false };
let configuring = false, setupReady = false, teamChosen = false;

async function api(path, data) {
  const response = await fetch('/api/' + path, data ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(3500)
  } : { signal: AbortSignal.timeout(3500) });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

function showArena(name) {
  if (name === shownArena) return;
  renderer.arena(maps[name]);
  shownArena = name;
  $('map-name').textContent = name;
}

function shortTime(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function colorize(element, team) {
  element.style.setProperty('--team-color', teams[team].color);
  element.classList.add('team-color');
  return element;
}

function roomRoster(next) {
  const occupied = new Map(Object.keys(teams).map(team => [team, []]));
  for (const player of next.players) occupied.get(player.team).push(player);
  const key = JSON.stringify(next.players.map(({ id, name, team, host }) => [id, name, team, host]));
  if (key !== lastRoster) {
    $('roster').replaceChildren(...Array.from(occupied, ([team, players]) => {
      const card = colorize(document.createElement('section'), team);
      const heading = document.createElement('h3');
      heading.textContent = teams[team].name;
      const count = document.createElement('span');
      count.textContent = players.length;
      heading.append(count);
      card.append(heading);
      if (players.length) {
        const list = document.createElement('ul');
        for (const player of players) {
          const entry = document.createElement('li');
          entry.textContent = player.name + (player.id === me.id ? ' (you)' : '');
          if (player.host) {
            const label = document.createElement('small');
            label.textContent = 'Host';
            entry.append(label);
          }
          list.append(entry);
        }
        card.append(list);
      }
      return card;
    }));
    lastRoster = key;
  }
  $('waiting-details').textContent = next.arena + ' · ' + next.duration / 60 + ' min · ' +
    next.players.length + '/12 players';
  if (teamPending === me.team) teamPending = '';
  const ready = [...occupied.values()].filter(players => players.length).length >= 2;
  $('start-match').hidden = !me.host;
  $('start-match').disabled = !ready || starting || !!teamPending;
  $('waiting-status').textContent = !ready ? 'At least two teams need a player.' :
    me.host ? 'Start when everyone has joined.' :
    next.players.some(player => player.host) ? 'Waiting for the host to start.' : 'Waiting for the host to rejoin.';
  if (!teamPending) $('waiting-team').value = me.team;
  colorize($('waiting-team'), teamPending || me.team);
  $('waiting-team').disabled = !!teamPending || starting;
  $('round-result').hidden = !next.round;
  if (next.round) {
    const ranking = [...next.roundTeams].sort((a, b) => next.score[b] - next.score[a]);
    const [first, second] = ranking;
    const result = next.score[first] === next.score[second] ? 'Draw' : teams[first].name + ' wins';
    $('round-result').textContent = 'Round ' + next.round + ' · ' + result + ' · ' +
      ranking.map(team => teams[team].name + ' ' + next.score[team]).join(' · ');
  }
}

function apply(next, sent) {
  const prior = me;
  const previous = state;
  state = next;
  me = next.players.find(p => p.id === next.self.id);
  const playing = next.phase === 'playing';
  const phaseChanged = previous?.phase !== next.phase;
  $('waiting').hidden = playing;
  $('combat').hidden = !playing;
  $('touch').hidden = !touch || !playing;
  showArena(next.arena);
  if (phaseChanged) {
    clearInput();
    others.clear();
    tracers.clear();
    if (!playing && document.pointerLockElement) document.exitPointerLock();
    $('waiting-error').textContent = '';
    teamPending = '';
    updatePause();
  }
  if (!playing) {
    roomRoster(next);
    return;
  }
  if (!prior || (!prior.hp && me.hp) || previous.round !== next.round) {
    Object.assign(local, { x: me.x, y: me.y, z: me.z, vy: 0 });
    correction.x = correction.z = 0;
    Object.assign(camera, { yaw: me.yaw, pitch: next.self.pitch });
  } else if (sent && me.hp) {
    const { forward, side } = motion();
    if (forward || side) {
      correction.x = Math.max(-.35, Math.min(.35, me.x - sent.x));
      correction.z = Math.max(-.35, Math.min(.35, me.z - sent.z));
    } else {
      correction.x = correction.z = 0;
      if (!sent.moving) Object.assign(local, { x: me.x, z: me.z });
    }
    if (!me.y && local.y && performance.now() - lastJump > 950) {
      local.y = local.vy = 0;
    }
  }
  $('hp').textContent = me.hp;
  $('health').value = me.hp;
  $('ammo').textContent = next.self.ammo;
  $('reserve').textContent = ' / ' + next.self.reserve;
  $('gun-name').textContent = me.weapon;
  $('your-team').textContent = teams[me.team].name + ' team';
  colorize($('your-team'), me.team);
  const scoreKey = JSON.stringify(next.roundTeams.map(team => [team, next.score[team]]));
  if (scoreKey !== lastScore) {
    $('scores').replaceChildren(...next.roundTeams.map(team => {
      const entry = colorize(document.createElement('span'), team);
      entry.textContent = teams[team].name + ' ' + next.score[team];
      return entry;
    }));
    lastScore = scoreKey;
  }
  $('timer').textContent = shortTime(next.time);
  $('ammo-status').textContent = next.self.reload ? 'Reloading…' : next.self.ammo ? '' :
    next.self.reserve ? (touch ? 'Reload' : 'Press R to reload') : 'Out of ammo';
  $('notice').textContent = next.self.respawn ? 'Respawning in ' + Math.ceil(next.self.respawn) : '';
  const feed = JSON.stringify(next.feed);
  if (feed !== lastFeed) {
    $('feed').replaceChildren(...next.feed.slice(-4).reverse().map(([winnerName, victim, team]) => {
      const line = document.createElement('div');
      const name = document.createElement('span');
      name.textContent = winnerName;
      colorize(name, team);
      line.append(name, ' eliminated ' + victim);
      return line;
    }));
    lastFeed = feed;
  }
  const now = performance.now();
  if (previous) {
    if (next.self.shot && next.self.shot !== previous.self.shot) {
      recoilUntil = now + 105;
      sound(.1, .25, false);
    }
    if (next.self.hits !== previous.self.hits) {
      hitUntil = now + 185;
      sound(.075, .13, true);
    }
    if (next.self.hurt !== previous.self.hurt) hurtUntil = now + 230;
  }
  for (const [id, timestamp, points] of next.shots) {
    if (tracers.get(id)?.timestamp === timestamp) continue;
    tracers.set(id, { id, timestamp, points, until: now + 115 });
    const remote = others.get(id);
    if (remote) {
      const distance = Math.hypot(me.x - remote.x, me.z - remote.z);
      if (distance < 25) sound(.1, .10 * (1 - distance / 27), false);
    }
  }
  const alive = new Set();
  for (const player of next.players) {
    if (!player.hp || player.id === me.id) continue;
    alive.add(player.id);
    const current = others.get(player.id);
    if (current) {
      current.moving = Math.hypot(player.x-current.target.x, player.z-current.target.z) > .013;
      current.target = player;
    } else {
      others.set(player.id, { ...player, color: teams[player.team].color, target: player, moving: false });
    }
  }
  for (const id of others.keys()) {
    if (!alive.has(id)) others.delete(id);
  }
}

function enableSound() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  audioContext ??= new Audio();
  audioContext.resume().catch(() => {});
}

function sound(length, level, hit) {
  if (!audioContext || audioContext.state !== 'running') return;
  const ac = audioContext, start = ac.currentTime;
  const volume = ac.createGain();
  volume.gain.setValueAtTime(level, start);
  volume.gain.exponentialRampToValueAtTime(.001, start + length);
  volume.connect(ac.destination);
  if (hit) {
    const tone = ac.createOscillator();
    tone.frequency.setValueAtTime(740, start);
    tone.frequency.exponentialRampToValueAtTime(440, start + length);
    tone.connect(volume);
    tone.start();
    tone.stop(start + length);
  } else {
    const buffer = ac.createBuffer(1, Math.ceil(length * ac.sampleRate), ac.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const noise = ac.createBufferSource(), filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, start);
    filter.frequency.exponentialRampToValueAtTime(200, start + length);
    noise.buffer = buffer;
    noise.connect(filter).connect(volume);
    noise.start();
  }
}

function controlActive() {
  return joined && state?.phase === 'playing' && $('share').hidden &&
    (touch || document.pointerLockElement === $('scene'));
}

function motion() {
  if (!controlActive()) return { forward: 0, side: 0, sprint: false };
  const joystick = Math.hypot(movement.forward, movement.side) > .06 ? movement : { forward: 0, side: 0 };
  return {
    forward: Math.max(-1, Math.min(1, Number(keys.has('KeyW')) - Number(keys.has('KeyS')) + joystick.forward)),
    side: Math.max(-1, Math.min(1, Number(keys.has('KeyD')) - Number(keys.has('KeyA')) + joystick.side)),
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight')
  };
}

function input() {
  const result = {
    ...motion(), yaw: camera.yaw, pitch: camera.pitch,
    fire: !!controlActive() && (firing || tapShot), reload, jump, observed: state.sampled - .035
  };
  tapShot = reload = jump = false;
  return result;
}

function moveLocal(x, z) {
  const arena = maps[shownArena];
  const blocked = (a, b) => a <= .24 || a >= 23.76 || b <= .24 || b >= 20.76 ||
    arena.walls.some(box => overlaps(box, a, b)) || arena.cover.some(box => overlaps(box, a, b));
  if (!blocked(x, local.z)) local.x = x;
  if (!blocked(local.x, z)) local.z = z;
}

function overlaps([x, z, width, depth], a, b) {
  return x-.24 < a && a < x+width+.24 && z-.24 < b && b < z+depth+.24;
}

const cameraBoundary = [[-.23,-.24,24.46,.24], [-.23,21,24.46,.24],
  [-.23,0,.23,21], [24,0,.23,21]];

function cameraEntry(origin, offset, low, high) {
  let enter = 0, exit = 1;
  for (let axis = 0; axis < 3; axis++) {
    const o = origin[axis], d = offset[axis];
    if (Math.abs(d) < 1e-8) {
      if (o < low[axis] || o > high[axis]) return 1;
      continue;
    }
    const a = (low[axis]-o)/d, b = (high[axis]-o)/d;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return 1;
  }
  return enter;
}

function thirdPersonView(arena) {
  // The server uses the same shoulder offset and collision padding for shots.
  const { yaw, pitch } = camera;
  const s = Math.sin(yaw), c = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const anchor = [local.x, local.y + 1.58, local.z];
  const offset = [.68*c - 3.2*s*cp - .48*s*sp, .48*cp - 3.2*sp,
    -.68*s - 3.2*c*cp - .48*c*sp];
  const pad = .12;
  let limit = offset[1] < 0 ? Math.min(1, (pad-anchor[1])/offset[1]) : 1;
  for (const [boxes, height] of [[arena.walls, 3.35], [arena.cover, 1.24], [cameraBoundary, 2.45]]) {
    for (const [x, z, w, d] of boxes) {
      limit = Math.min(limit, cameraEntry(anchor, offset,
        [x-pad, -pad, z-pad], [x+w+pad, height+pad, z+d+pad]));
    }
  }
  for (const [axis, maximum] of [[0, 24], [2, 21]]) {
    if (offset[axis]) {
      const edge = offset[axis] > 0 ? maximum-pad : pad;
      limit = Math.min(limit, (edge-anchor[axis])/offset[axis]);
    }
  }
  limit = Math.max(0, limit-.015);
  return { x: anchor[0] + offset[0]*limit, y: anchor[1] + offset[1]*limit,
    z: anchor[2] + offset[2]*limit, yaw, pitch, showPlayer: limit > .27 };
}

async function sync(generation) {
  if (!joined || generation !== session) return;
  const start = performance.now();
  const command = state.phase === 'playing' ? input() : {};
  const sent = { x: local.x, z: local.z, moving: !!(command.forward || command.side) };
  try {
    const next = await api('play', { ...joined, ...command });
    if (generation !== session) return;
    apply(next, sent);
  } catch (error) {
    if (generation !== session) return;
    if (error.status === 401 || error.status === 404) {
      return leave(error.message);
    }
    $(state.phase === 'playing' ? 'notice' : 'waiting-status').textContent = 'Connection interrupted. Reconnecting…';
  }
  const interval = state.phase === 'playing' ? 45 : 350;
  setTimeout(() => sync(generation), Math.max(0, interval - (performance.now() - start)));
}

function render(now) {
  const dt = Math.min(.065, (now - lastFrame) / 1000);
  lastFrame = now;
  const time = now / 1000;
  if (joined && me && state.phase === 'playing') {
    const blend = 1 - Math.exp(-dt * 25);
    const { forward, side, sprint } = motion();
    const moving = !!(side || forward);
    if (me.hp) {
      if (moving) {
        const speed = (sprint ? 5.4 : 3.65) * dt / Math.max(1, Math.hypot(forward, side));
        const s = Math.sin(camera.yaw), c = Math.cos(camera.yaw);
        moveLocal(local.x + (s*forward + c*side)*speed, local.z + (c*forward - s*side)*speed);
        const smooth = 1 - Math.exp(-dt * 9);
        moveLocal(local.x + correction.x*smooth, local.z + correction.z*smooth);
        correction.x *= 1-smooth;
        correction.z *= 1-smooth;
      } else {
        correction.x = correction.z = 0;
      }
      local.y = Math.max(0, local.y + local.vy*dt - 6*dt*dt);
      local.vy = local.y ? local.vy - 12*dt : 0;
    }
    for (const avatar of others.values()) {
      avatar.x += (avatar.target.x - avatar.x) * blend;
      avatar.z += (avatar.target.z - avatar.z) * blend;
      avatar.y += (avatar.target.y - avatar.y) * blend;
      avatar.yaw += wrap(avatar.target.yaw - avatar.yaw) * blend;
      avatar.pitch += (avatar.target.pitch - avatar.pitch) * blend;
      avatar.recoil = Math.max(0, ((tracers.get(avatar.id)?.until || 0)-now)/115);
    }
    $('reticle').classList.toggle('hit', now < hitUntil);
    $('damage').classList.toggle('hit', now < hurtUntil);
    const view = thirdPersonView(maps[shownArena]);
    const players = [...others.values()];
    if (me.hp && view.showPlayer) {
      players.push({ ...me, ...local, yaw: camera.yaw, pitch: camera.pitch,
        color: teams[me.team].color, moving, sprint, recoil: Math.max(0, (recoilUntil-now)/105),
        reload: Math.min(1, state.self.reload * 4) });
    }
    const visibleShots = [...tracers.values()].filter(shot => shot.until > now);
    renderer.render(view, players, time, visibleShots);
  } else {
    renderer.render({ x: 12.2 + Math.sin(time*.21)*3, y: 6.3, z: 3.0,
      yaw: -.10 + Math.sin(time*.21)*.18, pitch: -.34 }, [], time);
  }
  requestAnimationFrame(render);
}

function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function aim(dx, dy, sensitivity) {
  camera.yaw = wrap(camera.yaw + dx * sensitivity);
  camera.pitch = Math.max(-1.25, Math.min(1.25, camera.pitch - dy * sensitivity));
}

function clearInput() {
  keys.clear();
  firing = tapShot = reload = jump = false;
  movement.forward = movement.side = 0;
  $('stick').firstElementChild.style.transform = '';
}

function startJump() {
  if (!controlActive() || !me?.hp || local.y || local.vy) return;
  local.vy = 4.8;
  lastJump = performance.now();
  jump = true;
}

function startFire() {
  firing = tapShot = true;
  if (me?.hp && state.self.ammo && !state.self.reload) {
    recoilUntil = performance.now() + 105;
  }
}

function updatePause() {
  $('pause').hidden = !joined || state?.phase !== 'playing' || touch ||
    !$('share').hidden || document.pointerLockElement === $('scene');
}

$('resume').addEventListener('click', async () => {
  enableSound();
  try {
    await $('scene').requestPointerLock();
  } catch {
    $('capture-status').textContent = 'Mouse capture was blocked. Click Capture mouse to try again.';
  }
});
document.addEventListener('pointerlockchange', () => {
  clearInput();
  $('capture-status').textContent = '';
  updatePause();
});
document.addEventListener('pointerlockerror', () => {
  $('capture-status').textContent = 'Mouse capture was blocked. Click Capture mouse to try again.';
});
document.addEventListener('mousemove', event => {
  if (!touch && controlActive()) aim(event.movementX, event.movementY, .00245);
});
document.addEventListener('mousedown', event => {
  if (!touch && controlActive() && event.button === 0) startFire();
});
document.addEventListener('mouseup', () => { firing = false; });
document.addEventListener('keydown', event => {
  if (!controlActive()) return;
  keys.add(event.code);
  if (event.code === 'Space') {
    event.preventDefault();
    if (!event.repeat) startJump();
  }
  if (event.code === 'KeyR' && !event.repeat) reload = true;
});
document.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', clearInput);
window.addEventListener('pagehide', clearInput);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearInput();
});

function drag(element, onMove, onRelease) {
  let pointer = null, lastX, lastY;
  element.addEventListener('pointerdown', event => {
    if (!controlActive() || pointer !== null) return;
    pointer = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
    element.setPointerCapture(pointer);
    onMove(lastX, lastY, 0, 0);
  });
  element.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return;
    onMove(event.clientX, event.clientY, event.clientX-lastX, event.clientY-lastY);
    lastX = event.clientX;
    lastY = event.clientY;
  });
  const release = event => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    onRelease();
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
  element.addEventListener('lostpointercapture', release);
}
drag($('stick'), (x, y) => {
  const bounds = $('stick').getBoundingClientRect();
  const dx = x - bounds.left - bounds.width / 2;
  const dy = y - bounds.top - bounds.height / 2;
  const scale = Math.max(34, Math.hypot(dx, dy));
  movement.side = dx / scale;
  movement.forward = -dy / scale;
  $('stick').firstElementChild.style.transform = 'translate(' + movement.side*34 + 'px,' + -movement.forward*34 + 'px)';
}, () => {
  movement.side = movement.forward = 0;
  $('stick').firstElementChild.style.transform = '';
});
drag($('look'), (_x, _y, dx, dy) => aim(dx, dy, .0047), () => {});
$('touch-fire').addEventListener('pointerdown', event => {
  if (!controlActive()) return;
  $('touch-fire').setPointerCapture(event.pointerId);
  startFire();
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  $('touch-fire').addEventListener(event, () => { firing = false; });
}
$('touch-reload').addEventListener('click', () => { reload = true; });
$('touch-jump').addEventListener('pointerdown', startJump);

function roomView() {
  const needsLogin = !code && admin.required && !admin.authenticated;
  const showSettings = !!code || configuring;
  $('admin-login').hidden = !needsLogin;
  $('sign-out').hidden = !!code || !admin.authenticated;
  $('create-room').hidden = needsLogin || showSettings;
  $('create-room').disabled = !setupReady;
  $('setup').hidden = needsLogin || !showSettings;
  $('setup-title').textContent = code ? 'Join private room' : 'Room settings';
  $('arena-field').hidden = !!code;
  $('arena').disabled = !!code;
  $('duration-field').hidden = !!code;
  $('clear-invite').textContent = code ? 'Back to home' : 'Back';
  $('enter').textContent = code ? 'Join waiting lobby' : 'Open waiting lobby';
}

$('create-room').addEventListener('click', () => {
  configuring = true;
  $('enter').disabled = !setupReady;
  $('lobby-status').textContent = '';
  roomView();
  $('arena').focus();
});

$('team').addEventListener('change', () => {
  teamChosen = true;
  colorize($('team'), $('team').value);
});

$('waiting-team').addEventListener('change', async event => {
  if (!joined || state.phase !== 'waiting' || teamPending || starting) return;
  const generation = session;
  teamPending = event.target.value;
  $('waiting-error').textContent = '';
  roomRoster(state);
  try {
    await api('team', { ...joined, team: teamPending });
  } catch (error) {
    if (generation !== session) return;
    teamPending = '';
    $('waiting-error').textContent = error.message;
    if (state.phase === 'waiting') roomRoster(state);
  }
});

$('start-match').addEventListener('click', async () => {
  if (!joined || state.phase !== 'waiting' || starting) return;
  const generation = session;
  starting = true;
  $('waiting-error').textContent = '';
  roomRoster(state);
  try {
    await api('start', joined);
  } catch (error) {
    if (generation !== session) return;
    $('waiting-error').textContent = error.message;
  } finally {
    if (generation === session) {
      starting = false;
      if (state.phase === 'waiting') roomRoster(state);
    }
  }
});

$('admin-login').addEventListener('submit', async event => {
  event.preventDefault();
  $('sign-in').disabled = true;
  $('admin-status').textContent = '';
  try {
    await api('admin/login', { username: $('admin-user').value, password: $('admin-password').value });
    $('admin-password').value = '';
    admin.authenticated = true;
    roomView();
    $(configuring ? 'arena' : 'create-room').focus();
  } catch (error) {
    $('admin-status').textContent = error.message;
  } finally {
    $('sign-in').disabled = false;
  }
});

$('sign-out').addEventListener('click', async () => {
  $('sign-out').disabled = true;
  try {
    await api('admin/logout', {});
    admin.authenticated = false;
    configuring = false;
    roomView();
  } catch (error) {
    $('lobby-status').textContent = error.message;
  } finally {
    $('sign-out').disabled = false;
  }
});

$('arena').addEventListener('change', () => showArena($('arena').value));
$('clear-invite').addEventListener('click', () => {
  code = '';
  configuring = false;
  history.replaceState(null, '', location.pathname);
  roomView();
  $('lobby-status').textContent = '';
  $('create-room').focus();
});

$('setup').addEventListener('submit', async event => {
  event.preventDefault();
  if (!setupReady || $('enter').disabled || (!code && (!configuring || (admin.required && !admin.authenticated)))) return;
  $('enter').disabled = true;
  $('lobby-status').textContent = '';
  enableSound();
  const arena = $('arena').value;
  try {
    if (!code) {
      const created = await api('create', { arena, minutes: Number($('duration').value) });
      code = created.code;
      configuring = false;
      sessionStorage.setItem('crossline-host-' + code, created.hostKey);
      history.replaceState(null, '', '?room=' + encodeURIComponent(code));
      roomView();
    }
    const data = await api('join', {
      code, name: $('name').value, team: $('team').value,
      hostKey: sessionStorage.getItem('crossline-host-' + code),
      body: $('body').value, outfit: $('outfit').value, weapon: $('weapon').value
    });
    joined = { code, token: data.token };
    $('lobby').hidden = true;
    $('hud').hidden = false;
    $('share').hidden = true;
    hitUntil = hurtUntil = recoilUntil = 0;
    lastRoster = '';
    apply(data.state);
    updatePause();
    sync(++session);
  } catch (error) {
    if (!code && error.status === 401) {
      admin = { required: true, authenticated: false };
      $('admin-status').textContent = error.message;
      roomView();
    } else {
      $('lobby-status').textContent = error.message;
    }
  } finally {
    $('enter').disabled = false;
  }
});

function leave(reason = '') {
  const previous = joined;
  joined = state = me = null;
  teamPending = '';
  starting = false;
  session += 1;
  if (previous) api('leave', previous).catch(() => {});
  if (document.pointerLockElement) document.exitPointerLock();
  clearInput();
  others.clear();
  tracers.clear();
  $('hud').hidden = $('share').hidden = true;
  $('lobby').hidden = false;
  $('lobby-status').textContent = reason;
}

$('leave').addEventListener('click', () => leave());
window.addEventListener('pagehide', () => {
  if (joined) navigator.sendBeacon('/api/leave', JSON.stringify(joined));
});

function setLink() {
  const url = new URL(location.href);
  url.search = '?room=' + encodeURIComponent(code);
  if ($('address').value) url.hostname = $('address').value;
  $('link').value = url.href;
  $('copy-status').textContent = '';
}

async function invite() {
  if (document.pointerLockElement) document.exitPointerLock();
  clearInput();
  $('share').hidden = false;
  updatePause();
  $('address').replaceChildren();
  $('address-field').hidden = true;
  setLink();
  if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
    try {
      const data = await api('host');
      const addresses = data.addresses;
      $('address').replaceChildren(...addresses.map(address => new Option(address, address)));
      $('address-field').hidden = addresses.length < 2;
      setLink();
      if (!addresses.length) $('copy-status').textContent = 'No LAN address was detected on this host.';
    } catch {
      $('copy-status').textContent = 'LAN address unavailable. Use a LAN URL printed by the server.';
    }
  }
}
$('invite').addEventListener('click', invite);
$('address').addEventListener('change', setLink);
$('close-share').addEventListener('click', () => {
  $('share').hidden = true;
  updatePause();
});
$('copy').addEventListener('click', async () => {
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText($('link').value);
    else {
      $('link').select();
      if (!document.execCommand('copy')) throw new Error();
    }
    $('copy-status').textContent = 'Room link copied.';
  } catch {
    $('link').select();
    $('copy-status').textContent = 'Select and copy the room link.';
  }
});

async function init() {
  roomView();
  try {
    renderer = makeRenderer($('scene'));
    [maps, admin] = await Promise.all([
      fetch('maps.json').then(response => response.json()),
      api('admin')
    ]);
    if (!admin.loadout?.teams || !Object.keys(admin.loadout.teams).length) {
      throw new Error('The server has not loaded the current room settings. Reload after the deployment finishes.');
    }
    teams = admin.loadout.teams;
    for (const select of [$('team'), $('waiting-team')]) {
      select.replaceChildren(...Object.entries(teams).map(([id, team]) => new Option(team.name, id)));
    }
    for (const [id, choices] of Object.entries({
      body: admin.loadout.characters, outfit: admin.loadout.outfits, weapon: admin.loadout.weapons
    })) {
      $(id).replaceChildren(...choices.map(choice => new Option(choice, choice)));
    }
    colorize($('team'), $('team').value);
    setupReady = true;
    roomView();
    showArena($('arena').value);
    requestAnimationFrame(render);
    if (code) {
      const requestedCode = code;
      const room = await api('room?code=' + encodeURIComponent(requestedCode));
      if (code !== requestedCode) return;
      $('arena').value = room.arena;
      showArena(room.arena);
      if (!teamChosen) {
        $('team').value = Object.keys(teams).reduce((fewest, team) =>
          room.teams[team] < room.teams[fewest] ? team : fewest);
      }
      colorize($('team'), $('team').value);
      $('lobby-status').textContent = room.arena + ' · ' + (room.phase === 'playing' ?
        'A match is in progress. The lobby opens again after the round.' :
        room.duration / 60 + ' min · ' + room.count + '/12 players in the lobby');
    }
    $('enter').disabled = false;
  } catch (error) {
    $('lobby-status').textContent = error.message;
  }
}

init();
