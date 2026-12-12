import { makeRenderer } from './renderer.js?v=armory';

const $ = id => document.getElementById(id);
const keys = new Set();
const touch = matchMedia('(pointer: coarse)').matches;
const camera = { yaw: 0, pitch: -.08, shoulder: 1, zoom: 1 };
const local = { x: 0, z: 0, y: 0, vy: 0 };
const correction = { x: 0, z: 0 };
const others = new Map();
const tracers = new Map();
const radar = $('minimap').getContext('2d');
let lastRadar = 0;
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
let rosterKey = null, profiles = new Map(), inputSeq = 0, failures = 0;
let ads = false;
let stance = 'stand', weaponSlot = 1, combatMessage = '', messageUntil = 0;
let noiseBuffer, steps = 0, scoreRows = '';
const eyeHeight = { stand: 1.58, crouch: 1.10, prone: .44 };
const shotTone = { Carbine: [1700,.10], SMG: [2300,.075], Scout: [955,.15], Breach: [660,.16], Sidearm: [2650,.085] };
const debug = new URLSearchParams(location.search).has('debug');
let lastDebug = 0, debugFrames = 0, ping = 0;

function readPreferences() {
  try { return JSON.parse(localStorage.getItem('crossline-preferences')) || {}; }
  catch { return {}; }
}

const prefs = readPreferences();
function rememberPreferences() {
  const values = Object.fromEntries(['name', 'body', 'outfit', 'weapon', 'graphics', 'sensitivity', 'ads-sensitivity',
    'combat-volume', 'steps-volume']
    .map(id => [id, $(id).value]));
  try { localStorage.setItem('crossline-preferences', JSON.stringify(values)); }
  catch { /* Storage can be unavailable in private or embedded browsers. */ }
}

function teamOptions(select, allowed) {
  if (select.dataset.teams === allowed.join(',')) return;
  const previous = select.value;
  select.replaceChildren(...allowed.map(id => new Option(teams[id].name, id)));
  if (allowed.includes(previous)) select.value = previous;
  select.dataset.teams = allowed.join(',');
}

function decodeSnapshot(frame) {
  if (!frame.poses) return frame;
  if (frame.roster) {
    profiles = new Map(frame.roster.map(([id, name, team, body, outfit, weapon, host]) =>
      [id, { id, name, team, body, outfit, weapon, host }]));
    rosterKey = frame.rosterKey;
  }
  frame.players = frame.poses.map(([id, x, y, z, yaw, pitch, hp, kills, deaths, stance, lean, weapon_slot, assists]) =>
    ({ ...profiles.get(id), x, y, z, yaw, pitch, hp, kills, deaths, stance, lean, weapon_slot, assists }));
  return frame;
}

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

function updateScoreboard() {
  const rows = [...state.players].sort((a, b) => b.kills-a.kills || b.assists-a.assists || a.deaths-b.deaths);
  const revision = JSON.stringify(rows.map(p => [p.id,p.name,p.team,p.kills,p.deaths,p.assists]));
  if (revision === scoreRows) return;
  scoreRows = revision;
  $('scoreboard-rows').replaceChildren(...rows.map(player => {
    const row = document.createElement('tr');
    for (const value of [player.name, teams[player.team].name, player.kills, player.deaths, player.assists]) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    return row;
  }));
}

function showScoreboard(open) {
  $('scoreboard').hidden = !open;
  if (open) updateScoreboard();
}

function roomRoster(next) {
  const occupied = new Map(next.allowedTeams.map(team => [team, []]));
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
    (next.scoreLimit ? next.scoreLimit + ' eliminations · ' : '') +
    next.players.length + '/' + next.capacity + ' players';
  if (teamPending === me.team) teamPending = '';
  const activeTeams = [...occupied.values()].filter(players => players.length).length;
  const practice = next.localTest && activeTeams < 2;
  const ready = activeTeams >= 2 || practice || Boolean(next.bots && next.players.length < next.capacity);
  $('start-match').textContent = practice ? 'Start practice' : 'Start match';
  $('start-match').hidden = !me.host;
  $('start-match').disabled = !ready || starting || !!teamPending;
  $('waiting-status').textContent = !ready ? 'At least two teams need a player.' :
    next.bots && me.host ? 'Up to two bots will fill open seats when you start.' :
    practice && me.host ? 'Practice movement and weapons, or join from another tab for combat.' :
    me.host ? 'Start when everyone has joined.' :
    next.players.some(player => player.host) ? 'Waiting for the host to start.' : 'Waiting for the host to rejoin.';
  teamOptions($('waiting-team'), next.allowedTeams);
  $('waiting-team').value = teamPending || me.team;
  colorize($('waiting-team'), teamPending || me.team);
  $('waiting-team').disabled = !!teamPending || starting;
  $('round-result').hidden = !next.round;
  if (next.round) {
    const ranking = [...next.roundTeams].sort((a, b) => next.score[b] - next.score[a]);
    const [first, second] = ranking;
    const result = !second ? 'Practice complete' :
      next.score[first] === next.score[second] ? 'Draw' : teams[first].name + ' wins';
    $('round-result').textContent = 'Round ' + next.round + ' · ' + result + ' · ' +
      ranking.map(team => teams[team].name + ' ' + next.score[team]).join(' · ') +
      (next.mvp ? ' · MVP ' + next.mvp : '');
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
    if (phaseChanged && previous?.phase === 'playing') sound(.24, .13, true);
    roomRoster(next);
    return;
  }
  if (!prior || (!prior.hp && me.hp) || previous.round !== next.round) {
    stance = me.stance;
    weaponSlot = me.weapon_slot;
    Object.assign(local, { x: me.x, y: me.y, z: me.z, vy: 0 });
    correction.x = correction.z = 0;
    Object.assign(camera, { yaw: me.yaw, pitch: next.self.pitch, shoulder: next.self.shoulder });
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
  $('gun-name').textContent = next.self.activeWeapon;
  $('other-weapon').textContent = me.weapon_slot === 1 ? '2 · Sidearm' : '1 · ' + me.weapon;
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
  $('ammo-status').textContent = next.self.switch ? 'Switching…' : next.self.reload ? 'Reloading…' : next.self.ammo ? '' :
    next.self.reserve ? (touch ? 'Reload' : 'Press R to reload') : 'Out of ammo';
  $('reload-progress').hidden = !next.self.reload;
  $('reload-progress').value = next.self.reload ? Math.max(0, 1-next.self.reload/next.self.reloadDuration) : 0;
  const clock = performance.now();
  if (prior && prior.kills < me.kills) {
    combatMessage = next.self.revenge > previous.self.revenge ? 'Revenge' :
      next.self.streak >= 3 ? next.self.streak + ' elimination streak' :
        me.kills-prior.kills > 1 ? 'Double elimination' : 'Elimination';
    messageUntil = clock + 1400;
  }
  $('notice').textContent = next.countdown ? 'Match starts in ' + next.countdown :
    next.self.respawn ? 'Respawning in ' + Math.ceil(next.self.respawn) :
      clock < messageUntil ? combatMessage : '';
  if (!$('scoreboard').hidden) updateScoreboard();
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
    if (next.countdown && next.countdown !== previous.countdown) sound(.08,.10,true);
    if (next.self.reload && !previous.self.reload) sound(.09, .07, false, 1700);
    if (next.self.shot && next.self.shot !== previous.self.shot) {
      recoilUntil = now + 105;
      const [tone, length] = shotTone[next.self.activeWeapon];
      sound(length, .25, false, tone);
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
      const weapon = remote.weapon_slot === 2 ? 'Sidearm' : remote.weapon;
      const [tone, length] = shotTone[weapon];
      if (distance < 25) sound(length, .15 * (1 - distance / 27), false, tone, remote);
    }
  }
  const alive = new Set();
  for (const player of next.players) {
    if (player.id === me.id) continue;
    alive.add(player.id);
    const current = others.get(player.id);
    if (current) {
      if (!current.target.hp && player.hp) {
        Object.assign(current, { x: player.x, y: player.y, z: player.z, yaw: player.yaw, moving: false });
      } else {
        current.moving = player.hp > 0 && Math.hypot(player.x-current.target.x, player.z-current.target.z) > .013;
      }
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

function sound(length, level, hit, cutoff = 1600, position = null, movementSound = false) {
  if (!audioContext || audioContext.state !== 'running') return;
  level *= Number($(movementSound ? 'steps-volume' : 'combat-volume').value)/100;
  if (level <= .001) return;
  const ac = audioContext, start = ac.currentTime;
  const volume = ac.createGain();
  volume.gain.setValueAtTime(level, start);
  volume.gain.exponentialRampToValueAtTime(.001, start + length);
  if (position && ac.createStereoPanner) {
    const pan = ac.createStereoPanner();
    const dx = position.x-local.x, dz = position.z-local.z;
    pan.pan.value = (dx*Math.cos(camera.yaw)-dz*Math.sin(camera.yaw))/Math.max(1, Math.hypot(dx,dz));
    volume.connect(pan).connect(ac.destination);
  } else {
    volume.connect(ac.destination);
  }
  if (hit) {
    const tone = ac.createOscillator();
    tone.frequency.setValueAtTime(740, start);
    tone.frequency.exponentialRampToValueAtTime(440, start + length);
    tone.connect(volume);
    tone.start();
    tone.stop(start + length);
  } else {
    if (!noiseBuffer) {
      noiseBuffer = ac.createBuffer(1, Math.ceil(.22*ac.sampleRate), ac.sampleRate);
      const samples = noiseBuffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    const noise = ac.createBufferSource(), filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, start);
    filter.frequency.exponentialRampToValueAtTime(200, start + length);
    noise.buffer = noiseBuffer;
    noise.connect(filter).connect(volume);
    noise.start();
    noise.stop(start+length);
  }
}

function controlActive() {
  return joined && !failures && state?.phase === 'playing' && !state.countdown && $('share').hidden &&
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
    shoulder: camera.shoulder, lean: peek(), ads, stance, slot: weaponSlot, tap: tapShot,
    fire: !!controlActive() && (firing || tapShot),
    reload, jump, observed: state.sampled - .035
  };
  tapShot = reload = jump = false;
  return result;
}

function peek() {
  return controlActive() ? Number(keys.has('KeyE'))-Number(keys.has('KeyQ')) : 0;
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
  const { yaw, pitch, shoulder } = camera;
  const s = Math.sin(yaw), c = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const anchor = [local.x, local.y + eyeHeight[stance], local.z];
  const lateral = .68*shoulder + .40*peek();
  const offset = [lateral*c - 3.2*s*cp - .48*s*sp, .48*cp - 3.2*sp,
    -lateral*s - 3.2*c*cp - .48*c*sp];
  const pad = .12;
  let limit = offset[1] < 0 ? Math.min(1, (pad-anchor[1])/offset[1]) : 1;
  for (const [boxes, height] of [[arena.walls, 3.35], [arena.cover, 1.24], [cameraBoundary, 2.45]]) {
    for (const [x, z, w, d] of boxes) {
      limit = Math.min(limit, cameraEntry(anchor, offset,
        [x-pad, -pad, z-pad], [x+w+pad, height+pad, z+d+pad]));
    }
  }
  for (const [x, z, w, d] of arena.roof ?? []) {
    limit = Math.min(limit, cameraEntry(anchor, offset,
      [x-pad, 4.15-pad, z-pad], [x+w+pad, 4.37+pad, z+d+pad]));
  }
  for (const [axis, maximum] of [[0, 24], [2, 21]]) {
    if (offset[axis]) {
      const edge = offset[axis] > 0 ? maximum-pad : pad;
      limit = Math.min(limit, (edge-anchor[axis])/offset[axis]);
    }
  }
  limit = Math.max(0, limit-.015);
  return { x: anchor[0] + offset[0]*limit, y: anchor[1] + offset[1]*limit,
    z: anchor[2] + offset[2]*limit, yaw, pitch, zoom: camera.zoom, showPlayer: limit > .27 };
}

function drawTeamMap(arena, position, allies) {
  if (!radar) return;
  const unit = 6;
  radar.fillStyle = '#131d1a';
  radar.fillRect(0, 0, 144, 126);
  radar.fillStyle = '#1f2a25';
  for (let x = 0; x < 144; x += 18) radar.fillRect(x, 0, 1, 126);
  for (let z = 0; z < 126; z += 18) radar.fillRect(0, z, 144, 1);
  for (const [group, color] of [[arena.walls, '#6b766c'], [arena.cover, '#424f46']]) {
    radar.fillStyle = color;
    for (const [x, z, width, length] of group) {
      radar.fillRect(x*unit, z*unit, width*unit, length*unit);
    }
  }
  radar.fillStyle = teams[me.team].color;
  for (const ally of allies) {
    if (ally.team !== me.team || !ally.target.hp) continue;
    radar.beginPath();
    radar.arc(ally.x*unit, ally.z*unit, 2.7, 0, 2*Math.PI);
    radar.fill();
  }
  radar.save();
  radar.translate(position.x*unit, position.z*unit);
  radar.rotate(-camera.yaw);
  radar.fillStyle = '#fff6d2';
  radar.beginPath();
  radar.moveTo(0, 5);
  radar.lineTo(-3.6, -3.3);
  radar.lineTo(3.6, -3.3);
  radar.closePath();
  radar.fill();
  radar.restore();
}

async function sync(generation) {
  if (!joined || generation !== session) return;
  const start = performance.now();
  const command = state.phase === 'playing' ? input() : {};
  const sent = { x: local.x, z: local.z, moving: !!(command.forward || command.side) };
  try {
    const next = await api('play', { ...joined, ...command, compact: 1, seq: ++inputSeq,
      roster: rosterKey, since: state.sampled });
    if (generation !== session) return;
    ping = performance.now() - start;
    failures = 0;
    apply(decodeSnapshot(next), sent);
  } catch (error) {
    if (generation !== session) return;
    if (error.status === 401 || error.status === 404) {
      return leave(error.message);
    }
    failures += 1;
    clearInput();
    $(state.phase === 'playing' ? 'notice' : 'waiting-status').textContent = 'Connection interrupted. Reconnecting…';
  }
  const interval = failures ? Math.min(5000, 250 * 2 ** Math.min(failures, 5)) :
    state.phase === 'playing' ? 50 : 350;
  setTimeout(() => sync(generation), Math.max(0, interval - (performance.now() - start)));
}

function render(now) {
  const dt = Math.min(.065, (now - lastFrame) / 1000);
  lastFrame = now;
  const time = now / 1000;
  debugFrames += 1;
  if (debug && now - lastDebug > 750) {
    const fps = Math.round(debugFrames * 1000 / (now-lastDebug));
    $('diagnostics').textContent = fps + ' FPS · ' + Math.round(ping) + ' ms RTT · ' +
      (state?.players.length ?? 0) + ' players · ' + renderer.triangles + ' tris';
    lastDebug = now;
    debugFrames = 0;
  }
  if (joined && me && state.phase === 'playing') {
    const blend = 1 - Math.exp(-dt * 25);
    const { forward, side, sprint } = motion();
    const aiming = Boolean(ads && me.hp && controlActive());
    const activeWeapon = state.self.activeWeapon;
    camera.zoom += ((aiming ? (activeWeapon === 'Scout' ? 2.3 : 1.47) : 1)-camera.zoom)*(1-Math.exp(-dt*15));
    $('combat').classList.toggle('aiming', aiming);
    $('combat').classList.toggle('scoped', aiming && activeWeapon === 'Scout');
    const moving = !!(side || forward);
    const ox = local.x, oy = local.y, oz = local.z;
    if (me.hp) {
      if (moving) {
        const speed = ({ crouch: 1.95, prone: .92 }[stance] ?? (aiming ? 2.5 : sprint ? 5.4 : 3.65)) *
          dt / Math.max(1, Math.hypot(forward, side));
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
    const surfaceTone = maps[shownArena].theme === 'stone' ? 1200 : 620;
    if (moving && !oy && !local.y && me.hp) {
      steps += Math.hypot(local.x-ox, local.z-oz);
      if (steps > .76) {
        steps = 0;
        sound(.06, stance === 'prone' ? .018 : .047, false, surfaceTone, null, true);
      }
    } else if (oy > .04 && !local.y) {
      sound(.10,.075,false,surfaceTone,null,true);
    }
    for (const avatar of others.values()) {
      avatar.x += (avatar.target.x - avatar.x) * blend;
      avatar.z += (avatar.target.z - avatar.z) * blend;
      avatar.y += (avatar.target.y - avatar.y) * blend;
      avatar.yaw += wrap(avatar.target.yaw - avatar.yaw) * blend;
      avatar.pitch += (avatar.target.pitch - avatar.pitch) * blend;
      avatar.stance = avatar.target.hp ? avatar.target.stance : 'prone';
      avatar.lean = avatar.target.lean;
      avatar.weapon_slot = avatar.target.weapon_slot;
      avatar.recoil = Math.max(0, ((tracers.get(avatar.id)?.until || 0)-now)/115);
    }
    $('reticle').classList.toggle('hit', now < hitUntil);
    $('damage').classList.toggle('hit', now < hurtUntil);
    const damageFrom = state.self.damageFrom;
    if (now < hurtUntil && damageFrom) {
      const angle = Math.atan2(damageFrom[0]-local.x, damageFrom[1]-local.z)-camera.yaw;
      $('damage-arrow').hidden = false;
      $('damage-arrow').style.setProperty('--hit-angle', angle + 'rad');
    } else {
      $('damage-arrow').hidden = true;
    }
    const arena = maps[shownArena];
    const view = thirdPersonView(arena);
    const players = [...others.values()];
    if (now - lastRadar > 75) {
      drawTeamMap(arena, local, players);
      lastRadar = now;
    }
    if (view.showPlayer && !(aiming && activeWeapon === 'Scout')) {
      players.push({ ...me, ...local, yaw: camera.yaw, pitch: camera.pitch,
        stance: me.hp ? stance : 'prone', lean: peek(), color: teams[me.team].color,
        moving: me.hp > 0 && moving, sprint: sprint && !aiming,
        recoil: Math.max(0, (recoilUntil-now)/105),
        reload: Math.min(1, state.self.reload * 4) });
    }
    const visibleShots = [...tracers.values()].filter(shot => shot.until > now);
    renderer.render(view, players, time, visibleShots);
  } else if (!joined && configuring && teams[$('team').value] && $('weapon').value) {
    const preview = {
      id: 'preview', x: 15.4, y: 0, z: 3.4, yaw: Math.PI+Math.sin(time*.85)*.38,
      pitch: -.12, outfit: $('outfit').value, body: $('body').value, weapon: $('weapon').value,
      weapon_slot: 1, stance: 'stand', lean: 0, color: teams[$('team').value].color
    };
    renderer.render({ x: 13.4, y: 2.03, z: .47, yaw: .11, pitch: -.24 }, [preview], time);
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
  sensitivity *= Number($(ads ? 'ads-sensitivity' : 'sensitivity').value)/100;
  camera.yaw = wrap(camera.yaw + dx * sensitivity);
  camera.pitch = Math.max(-1.25, Math.min(1.25, camera.pitch - dy * sensitivity));
}

function clearInput() {
  keys.clear();
  firing = tapShot = reload = jump = ads = false;
  $('touch-ads').setAttribute('aria-pressed', 'false');
  showScoreboard(false);
  movement.forward = movement.side = 0;
  $('stick').firstElementChild.style.transform = '';
}

function startJump() {
  if (!controlActive() || !me?.hp || local.y || local.vy || stance !== 'stand') return;
  local.vy = 4.8;
  lastJump = performance.now();
  jump = true;
}

function setStance(next) {
  if (controlActive() && me.hp && !local.y && !local.vy) stance = stance === next ? 'stand' : next;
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
  if (touch || !controlActive()) return;
  if (event.button === 0) startFire();
  if (event.button === 2) ads = true;
});
document.addEventListener('mouseup', event => {
  if (event.button === 0) firing = false;
  if (event.button === 2) ads = false;
});
document.addEventListener('contextmenu', event => {
  if (document.pointerLockElement === $('scene')) event.preventDefault();
});
document.addEventListener('keydown', event => {
  if (!controlActive()) return;
  keys.add(event.code);
  if (event.code === 'Space') {
    event.preventDefault();
    if (!event.repeat) startJump();
  }
  if (event.code === 'KeyR' && !event.repeat) reload = true;
  if (event.code === 'KeyV' && !event.repeat) camera.shoulder *= -1;
  if (event.code === 'KeyC' && !event.repeat) setStance('crouch');
  if (event.code === 'KeyZ' && !event.repeat) setStance('prone');
  if (event.code === 'Digit1') weaponSlot = 1;
  if (event.code === 'Digit2') weaponSlot = 2;
  if (event.code === 'Tab') {
    event.preventDefault();
    if (!event.repeat) showScoreboard(true);
  }
});
document.addEventListener('keyup', event => {
  keys.delete(event.code);
  if (event.code === 'Tab' && !$('scoreboard').hidden) showScoreboard(false);
});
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
$('touch-ads').addEventListener('click', () => {
  if (!controlActive()) return;
  ads = !ads;
  $('touch-ads').setAttribute('aria-pressed', String(ads));
});
$('touch-stance').addEventListener('click', () => {
  setStance({ stand: 'crouch', crouch: 'prone', prone: 'stand' }[stance]);
  $('touch-stance').textContent = { stand: 'Stance', crouch: 'Crouched', prone: 'Prone' }[stance];
});
$('touch-swap').addEventListener('click', () => {
  if (controlActive()) weaponSlot = 3-weaponSlot;
});
$('touch-score').addEventListener('click', () => {
  if (controlActive()) showScoreboard($('scoreboard').hidden);
});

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
  $('score-field').hidden = !!code;
  $('respawn-field').hidden = !!code;
  $('bots-field').hidden = !!code;
  $('format-field').hidden = !!code;
  $('clear-invite').textContent = code ? 'Back to home' : 'Back';
  $('enter').textContent = code ? 'Join waiting lobby' : 'Open waiting lobby';
}

$('create-room').addEventListener('click', () => {
  configuring = true;
  $('enter').disabled = !setupReady;
  $('lobby-status').textContent = '';
  roomView();
  teamOptions($('team'), $('format').value === '4v4' ? ['blue', 'red'] : Object.keys(teams));
  colorize($('team'), $('team').value);
  $('arena').focus();
});

$('format').addEventListener('change', () => {
  teamOptions($('team'), $('format').value === '4v4' ? ['blue', 'red'] : Object.keys(teams));
  colorize($('team'), $('team').value);
});

$('graphics').addEventListener('change', () => {
  renderer.setQuality($('graphics').value);
  rememberPreferences();
});
for (const id of ['sensitivity', 'ads-sensitivity', 'combat-volume', 'steps-volume']) {
  $(id).addEventListener('change', rememberPreferences);
}
$('fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    $('lobby-status').textContent = 'Fullscreen is unavailable in this browser.';
  }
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
$('weapon').addEventListener('change', updateWeaponPreview);

function updateWeaponPreview() {
  const gun = admin.loadout?.weaponStats[$('weapon').value];
  if (!gun) return;
  $('weapon-preview').textContent = (gun.automatic ? 'Automatic' : 'Single shot') + ' · ' + gun.mag +
    ' rounds · ' + gun.range + ' m range · Sidearm in slot 2';
}
$('clear-invite').addEventListener('click', () => {
  code = '';
  configuring = false;
  history.replaceState(null, '', location.pathname + (debug ? '?debug' : ''));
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
  rememberPreferences();
  const arena = $('arena').value;
  try {
    if (!code) {
      const created = await api('create', { arena, minutes: Number($('duration').value),
        scoreLimit: Number($('score-limit').value), format: $('format').value,
        respawnDelay: Number($('respawn-delay').value), bots: $('bots').value });
      code = created.code;
      configuring = false;
      sessionStorage.setItem('crossline-host-' + code, created.hostKey);
      history.replaceState(null, '', '?room=' + encodeURIComponent(code) + (debug ? '&debug' : ''));
      roomView();
    }
    const data = await api('join', {
      code, name: $('name').value, team: $('team').value,
      hostKey: sessionStorage.getItem('crossline-host-' + code),
      body: $('body').value, outfit: $('outfit').value, weapon: $('weapon').value
    });
    enterRoom(data.token, data.state);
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

function enterRoom(token, frame) {
  joined = { code, token };
  sessionStorage.setItem('crossline-seat-' + code, token);
  failures = 0;
  inputSeq = frame.ack || 0;
  rosterKey = null;
  profiles.clear();
  $('lobby').hidden = true;
  $('hud').hidden = false;
  $('share').hidden = true;
  hitUntil = hurtUntil = recoilUntil = 0;
  lastRoster = '';
  apply(frame);
  updatePause();
  sync(++session);
}

function leave(reason = '') {
  const previous = joined;
  joined = state = me = null;
  teamPending = '';
  starting = false;
  session += 1;
  if (previous) {
    sessionStorage.removeItem('crossline-seat-' + previous.code);
    api('leave', previous).catch(() => {});
  }
  if (document.pointerLockElement) document.exitPointerLock();
  clearInput();
  others.clear();
  tracers.clear();
  $('hud').hidden = $('share').hidden = true;
  $('lobby').hidden = false;
  $('lobby-status').textContent = reason;
}

$('leave').addEventListener('click', () => leave());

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
  if (!state?.localTest && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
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
    $('diagnostics').hidden = !debug;
    [maps, admin] = await Promise.all([
      fetch('maps.json?v=warehouse').then(response => response.json()),
      api('admin')
    ]);
    if (!admin.loadout?.teams || !Object.keys(admin.loadout.teams).length) {
      throw new Error('The server has not loaded the current room settings. Reload after the deployment finishes.');
    }
    teams = admin.loadout.teams;
    teamOptions($('team'), Object.keys(teams));
    for (const [id, choices] of Object.entries({
      body: admin.loadout.characters, outfit: admin.loadout.outfits, weapon: admin.loadout.weapons
    })) {
      $(id).replaceChildren(...choices.map(choice => new Option(choice, choice)));
    }
    for (const id of ['body', 'outfit', 'weapon', 'graphics']) {
      if ([...$(id).options].some(option => option.value === prefs[id])) $(id).value = prefs[id];
    }
    updateWeaponPreview();
    if (typeof prefs.name === 'string') $('name').value = prefs.name.slice(0, 20);
    for (const id of ['sensitivity', 'ads-sensitivity', 'combat-volume', 'steps-volume']) {
      if (Number(prefs[id]) >= Number($(id).min) && Number(prefs[id]) <= Number($(id).max)) $(id).value = prefs[id];
    }
    renderer.setQuality($('graphics').value);
    colorize($('team'), $('team').value);
    setupReady = true;
    roomView();
    showArena($('arena').value);
    requestAnimationFrame(render);
    if (code) {
      const requestedCode = code;
      const room = await api('room?code=' + encodeURIComponent(requestedCode));
      if (code !== requestedCode) return;
      const token = sessionStorage.getItem('crossline-seat-' + code);
      if (token) {
        try {
          const frame = await api('play', { code, token });
          if (code !== requestedCode) return;
          enterRoom(token, frame);
          $('enter').disabled = false;
          return;
        } catch (error) {
          if (error.status !== 401) throw error;
          sessionStorage.removeItem('crossline-seat-' + code);
        }
      }
      $('arena').value = room.arena;
      showArena(room.arena);
      teamOptions($('team'), room.allowedTeams);
      if (!teamChosen) {
        $('team').value = room.allowedTeams.reduce((fewest, team) =>
          room.teams[team] < room.teams[fewest] ? team : fewest);
      }
      colorize($('team'), $('team').value);
      $('lobby-status').textContent = room.arena + ' · ' + (room.phase === 'playing' ?
        'A match is in progress. The lobby opens again after the round.' :
        room.duration / 60 + ' min · ' + room.count + '/' + room.capacity + ' players in the lobby');
    }
    $('enter').disabled = false;
  } catch (error) {
    $('lobby-status').textContent = error.message;
  }
}

init();
