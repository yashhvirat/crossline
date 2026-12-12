import argparse
import gzip
import json
import math
import os
import random
import secrets
import socket
import threading
import time
from collections import deque
from functools import lru_cache
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import CookieError, SimpleCookie
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

try:
    import resource
except ImportError:
    resource = None

PUBLIC = Path(__file__).resolve().parent / 'public'
MAPS = json.loads((PUBLIC / 'maps.json').read_text())
WEAPONS = {
    'Carbine': dict(mag=30, reserve=90, damage=24, delay=.13, reload=1.45, range=28, spread=.011, pellets=1, automatic=True),
    'SMG': dict(mag=24, reserve=96, damage=19, delay=.085, reload=1.15, range=18, spread=.023, pellets=1, automatic=True),
    'Scout': dict(mag=8, reserve=32, damage=55, delay=.55, reload=1.8, range=35, spread=.006, pellets=1, automatic=False),
    'Breach': dict(mag=6, reserve=24, damage=15, delay=.68, reload=2.0, range=12, spread=.062, pellets=7, automatic=False),
    'Sidearm': dict(mag=12, reserve=48, damage=25, delay=.22, reload=1.1, range=18, spread=.016, pellets=1, automatic=False),
}
PRIMARY_WEAPONS = tuple(name for name in WEAPONS if name != 'Sidearm')
STANCES = {'stand': (1.58, 1.82), 'crouch': (1.10, 1.34), 'prone': (.44, .65)}
BOTS = {'easy': (.34, .85), 'normal': (.18, .55), 'hard': (.09, .37)}
TEAMS = json.loads((PUBLIC / 'teams.json').read_text())
CHARACTERS = ('Woman', 'Man')
OUTFITS = ('Field', 'Urban', 'Sand')
SPAWNS = {
    'blue': (1.65, 10.5, 0, 1, math.pi / 2),
    'orange': (18.0, 1.4, 1, 0, 0),
    'green': (6.0, 1.4, 1, 0, 0),
    'purple': (18.0, 19.6, 1, 0, math.pi),
    'red': (22.35, 10.5, 0, 1, -math.pi / 2),
    'yellow': (6.0, 19.6, 1, 0, math.pi),
}
ROOM_CAPACITY = min(12, max(2, int(os.environ.get('CROSSLINE_PLAYER_LIMIT', '8'))))
ROOM_LIMIT = min(128, max(1, int(os.environ.get('CROSSLINE_ROOM_LIMIT', '16'))))
SPAWN_SLOTS = 12
MATCH_SECONDS = 300
ROUND_MINUTES = (2, 3, 5, 8, 10)
SCORE_LIMITS = (0, 15, 25, 40)
BOUNDARY = [(-.23, -.24, 24.46, .24), (-.23, 21, 24.46, .24),
            (-.23, 0, .23, 21), (24, 0, .23, 21)]
ROOMS = {}
LOCK = threading.Lock()
ADMIN_USERNAME = os.environ.get('CROSSLINE_ADMIN_USERNAME', 'admin')
ADMIN_PASSWORD = os.environ.get('CROSSLINE_ADMIN_PASSWORD', '')
HOSTED = os.environ.get('CROSSLINE_REQUIRE_ADMIN') == '1' or os.environ.get('RENDER') == 'true'
LOCAL_TEST = False
ADMIN_COOKIE = 'crossline_admin'
SESSION_SECONDS = 8 * 60 * 60
ADMIN_SESSIONS = {}
LOGIN_FAILURES = []
STATIC_GZIP = {'/game.js', '/renderer.js', '/style.css', '/maps.json', '/teams.json'}
STARTED = time.monotonic()
TRAFFIC = {'requests': 0, 'received': 0, 'sent': 0}


def reset_player(player, slot, now, location=None):
    x, z, dx, dz, yaw = SPAWNS[player['team']]
    offset = (slot - (SPAWN_SLOTS - 1) / 2) * .78
    player['x'], player['z'] = location or (x + dx*offset, z + dz*offset)
    player.update(yaw=yaw,
                  y=0, vy=0, pitch=-.08, shoulder=1, lean=0, stance='stand', hp=100,
                  reload_until=0, dead_until=0, last_shot=0, switch_until=0, weapon_slot=1, trigger=False,
                  protected_until=now + 1, updated=now)
    player['history'] = deque([(now, player['x'], 0, player['z'], STANCES['stand'][1])], maxlen=40)
    player['contributors'] = {}
    gun = WEAPONS[player['weapon']]
    player.update(ammo=gun['mag'], reserve=gun['reserve'], stored_ammo={2: (12, 48)})


def equipped(player):
    return player['weapon'] if player['weapon_slot'] == 1 else 'Sidearm'


def blocked(arena, x, z, radius=.24):
    if not radius < x < 24 - radius or not radius < z < 21 - radius:
        return True
    return any(a - radius < x < a + w + radius and b - radius < z < b + d + radius
               for a, b, w, d in arena['walls'] + arena['cover'])


def respawn_location(room, player):
    arena = MAPS[room['arena']]
    others = [p for p in room['players'].values() if p['hp']]
    best = None
    best_distance = -1
    for _ in range(80):
        x, z = random.uniform(.65, 23.35), random.uniform(.65, 20.35)
        if blocked(arena, x, z, .48) or math.hypot(x-player['x'], z-player['z']) < 2:
            continue
        distance = min((math.hypot(x-p['x'], z-p['z']) for p in others), default=24)
        if distance >= 3:
            return x, z
        if distance > best_distance:
            best, best_distance = (x, z), distance
    return best


def ray_box(origin, direction, lower, upper):
    entry, leave = 0, float('inf')
    for o, d, lo, hi in zip(origin, direction, lower, upper):
        if abs(d) < 1e-8:
            if not lo <= o <= hi:
                return float('inf')
            continue
        a, b = sorted(((lo - o) / d, (hi - o) / d))
        entry, leave = max(entry, a), min(leave, b)
        if entry > leave:
            return float('inf')
    return entry


def world_ray(arena, origin, direction, limit, padding=0):
    for boxes, height in ((arena['walls'], 3.35), (arena['cover'], 1.24), (BOUNDARY, 2.45)):
        for x, z, w, d in boxes:
            limit = min(limit, ray_box(origin, direction, (x-padding, -padding, z-padding),
                                       (x+w+padding, height+padding, z+d+padding)))
    for x, z, w, d in arena.get('roof', []):
        limit = min(limit, ray_box(origin, direction, (x-padding, 4.15-padding, z-padding),
                                   (x+w+padding, 4.37+padding, z+d+padding)))
    if direction[1] < 0:
        limit = min(limit, (padding-origin[1]) / direction[1])
    return limit


def shoulder_camera(arena, anchor, yaw, pitch, shoulder=1, lean=0):
    # Keep this geometry in sync with thirdPersonView in game.js.
    s, c = math.sin(yaw), math.cos(yaw)
    sp, cp = math.sin(pitch), math.cos(pitch)
    forward = (s*cp, sp, c*cp)
    lateral = .68*shoulder + .40*lean
    offset = (lateral*c - 3.2*forward[0] - .48*s*sp, .48*cp - 3.2*sp,
              -lateral*s - 3.2*forward[2] - .48*c*sp)
    limit = world_ray(arena, anchor, offset, 1, .12)
    for axis, maximum in ((0, 24), (2, 21)):
        if offset[axis]:
            edge = maximum - .12 if offset[axis] > 0 else .12
            limit = min(limit, (edge-anchor[axis])/offset[axis])
    fraction = max(0, limit - .015)
    return tuple(a + d*fraction for a, d in zip(anchor, offset)), forward


def target_position(player, observed):
    latest = (player['x'], player['y'], player['z'], STANCES[player['stance']][1])
    if observed is None:
        return latest
    previous = None
    for sample in player['history']:
        if sample[0] >= observed:
            if previous is None:
                return sample[1:]
            weight = (observed - previous[0]) / (sample[0] - previous[0])
            return tuple(a + (b-a)*weight for a, b in zip(previous[1:], sample[1:]))
        previous = sample
    return latest


def nearest_target(opponents, origin, direction, distance):
    target = None
    for other, (x, y, z, height) in opponents:
        hit = ray_box(origin, direction, (x-.34, y+.05, z-.34), (x+.34, y+height, z+.34))
        if hit < distance:
            head = ray_box(origin, direction, (x-.18, y+height-.24, z-.18), (x+.18, y+height, z+.18))
            target, distance = (other, head < float('inf') and head <= hit + .22), hit
    return target, distance


def shoot(room, player, now, observed, ads=False):
    gun = WEAPONS[equipped(player)]
    if not player['ammo'] or player['reload_until'] or now < player['switch_until'] or now - player['last_shot'] < gun['delay']:
        return
    player['last_shot'] = now
    player['ammo'] -= 1
    arena = MAPS[room['arena']]
    x, y, z = player['x'], player['y'], player['z']
    height = STANCES[player['stance']][0]
    origin = (x, height - .09 + y, z)
    eye, direction = shoulder_camera(arena, (x, height + y, z), player['yaw'], player['pitch'],
                                     player['shoulder'], player['lean'])
    opponents = [(other, target_position(other, observed)) for other in room['players'].values()
                 if other['hp'] and other['team'] != player['team'] and other['protected_until'] <= now]
    _, aim_distance = nearest_target(opponents, eye, direction, world_ray(arena, eye, direction, gun['range']+4))
    # The camera chooses a crosshair point; the shot still starts at the character.
    aim = [a + d*aim_distance - o for a, d, o in zip(eye, direction, origin)]
    length = math.hypot(*aim)
    if length > .01 and sum(a*d for a, d in zip(aim, direction)) > .05:
        direction = tuple(a / length for a in aim)
    dx, dy, dz = direction
    heading, tilt = math.atan2(dx, dz), math.atan2(dy, math.hypot(dx, dz))
    shots = []
    damage = {}
    for pellet in range(gun['pellets']):
        spread = gun['spread'] * (.34 if ads else 1)
        yaw = heading + (random.uniform(-spread, spread) if pellet or not ads else 0)
        pitch = tilt + (random.uniform(-spread, spread) if pellet or not ads else 0)
        ray = (math.sin(yaw)*math.cos(pitch), math.sin(pitch), math.cos(yaw)*math.cos(pitch))
        hit, distance = nearest_target(opponents, origin, ray, world_ray(arena, origin, ray, gun['range']))
        shots.append([o + d * distance for o, d in zip(origin, ray)])
        if hit:
            target, head = hit
            total, _ = damage.get(target['id'], (0, target))
            damage[target['id']] = total + round(gun['damage'] * (1.7 if head else 1)), target
    for amount, target in damage.values():
        target['hp'] = max(0, target['hp'] - amount)
        target['hurt'] += 1
        target['damage_from'] = (player['x'], player['z'])
        player['hits'] += 1
        dealt, last = target['contributors'].get(player['id'], (0, 0))
        target['contributors'][player['id']] = ((dealt if now-last < 8 else 0)+amount, now)
        if not target['hp']:
            target['deaths'] += 1
            target['streak'] = 0
            target['last_defeat'] = player['id']
            target['dead_until'] = now + room.get('respawn_delay', 2)
            player['kills'] += 1
            player['streak'] += 1
            if player.get('last_defeat') == target['id']:
                player['revenge'] += 1
                player['last_defeat'] = None
            for other in room['players'].values():
                credit, updated = target['contributors'].get(other['id'], (0, 0))
                if other is not player and other['team'] == player['team'] and credit >= 20 and now-updated < 8:
                    other['assists'] += 1
            room['score'][player['team']] += 1
            if room['score_limit'] and room['score'][player['team']] >= room['score_limit']:
                room['end'] = now
            room['feed'].append([player['name'], target['name'], player['team']])
            room['feed'] = room['feed'][-5:]
    player['tracer'] = [origin, shots[0]]
    if not player['ammo'] and player['reserve']:
        player['reload_until'] = now + gun['reload']


def advance(room, now):
    for token in list(room['players']):
        if not room['players'][token].get('bot') and now - room['players'][token]['seen'] > 45:
            del room['players'][token]
            room['roster_version'] += 1
    if room['end'] is None:
        return
    humans = any(not p.get('bot') for p in room['players'].values())
    if now >= room['end'] or not humans:
        mvp = max(room['players'].values(),
                  key=lambda p: (p['kills'], p['assists'], -p['deaths']), default=None)
        room['mvp'] = mvp['name'] if mvp and (mvp['kills'] or mvp['assists']) else ''
        room['end'] = None
        for token, p in list(room['players'].items()):
            if p.get('bot'):
                del room['players'][token]
                room['roster_version'] += 1
        return
    for p in room['players'].values():
        if p['dead_until'] and now >= p['dead_until']:
            reset_player(p, p['slot'], now, respawn_location(room, p))
        if p['reload_until'] and now >= p['reload_until']:
            amount = min(WEAPONS[equipped(p)]['mag'] - p['ammo'], p['reserve'])
            p['ammo'] += amount
            p['reserve'] -= amount
            p['reload_until'] = 0
    if now >= room.get('start_at', 0) and now - room.get('bot_tick', 0) >= .10:
        room['bot_tick'] = now
        for bot in list(room['players'].values()):
            if now < room['end'] and bot.get('bot') and bot['hp']:
                run_bot(room, bot, now)


def number(data, key, lo, hi):
    value = data.get(key, 0)
    return max(lo, min(hi, value)) if type(value) in (float, int) and math.isfinite(value) else 0


def input_player(room, p, data, now):
    dt = min(.35, now - p['updated'])
    p.update(updated=now, seen=now)
    if not p['hp']:
        return
    p['yaw'] = number(data, 'yaw', -math.pi, math.pi)
    p['pitch'] = number(data, 'pitch', -1.25, 1.25)
    p['shoulder'] = -1 if data.get('shoulder') == -1 else 1
    p['lean'] = number(data, 'lean', -1, 1)
    stance = data.get('stance')
    if not p['y'] and isinstance(stance, str) and stance in STANCES:
        p['stance'] = stance
    slot = data.get('slot')
    if type(slot) is int and slot in (1, 2) and slot != p['weapon_slot'] and now >= p['switch_until']:
        p['stored_ammo'][p['weapon_slot']] = p['ammo'], p['reserve']
        p['ammo'], p['reserve'] = p['stored_ammo'].pop(slot)
        p.update(weapon_slot=slot, reload_until=0, switch_until=now+.24, trigger=False)
    forward, side = number(data, 'forward', -1, 1), number(data, 'side', -1, 1)
    speed = {'crouch': 1.95, 'prone': .92}.get(p['stance'],
        2.5 if data.get('ads') is True else 5.4 if data.get('sprint') is True else 3.65)
    speed /= max(1, math.hypot(forward, side))
    s, c = math.sin(p['yaw']), math.cos(p['yaw'])
    arena = MAPS[room['arena']]
    if data.get('jump') is True and p['y'] == 0 and p['stance'] == 'stand':
        p['vy'] = 4.8
    while dt > 0:
        step = min(dt, .025)
        dt -= step
        x = p['x'] + (s * forward + c * side) * speed * step
        z = p['z'] + (c * forward - s * side) * speed * step
        if not blocked(arena, x, p['z']):
            p['x'] = x
        if not blocked(arena, p['x'], z):
            p['z'] = z
        p['y'] = max(0, p['y'] + p['vy'] * step - 6 * step * step)
        p['vy'] = p['vy'] - 12 * step if p['y'] else 0
    gun = WEAPONS[equipped(p)]
    p['history'].append((now, p['x'], p['y'], p['z'], STANCES[p['stance']][1]))
    if data.get('reload') is True and not p['reload_until'] and p['reserve'] and p['ammo'] < gun['mag']:
        p['reload_until'] = now + gun['reload']
    firing = data.get('fire') is True
    if firing and (gun['automatic'] or not p['trigger'] or data.get('tap') is True):
        observed = number(data, 'observed', now-.25, now) or None
        shoot(room, p, now, observed, data.get('ads') is True)
    p['trigger'] = firing


PUBLIC_FIELDS = ('id', 'name', 'team', 'body', 'outfit', 'weapon', 'host', 'x', 'y', 'z', 'yaw', 'pitch', 'hp', 'kills', 'deaths', 'stance', 'lean', 'weapon_slot', 'assists')
PROFILE_FIELDS = PUBLIC_FIELDS[:7]
POSITION_FIELDS = PUBLIC_FIELDS[7:12]


def team_slot(room, team):
    taken = {p['slot'] for p in room['players'].values() if p['team'] == team}
    return next(slot for slot in range(ROOM_CAPACITY) if slot not in taken)


def team_has_space(room, team):
    return room['format'] != '4v4' or sum(p['team'] == team for p in room['players'].values()) < 4


def new_player(room, team, name, host, body, outfit, weapon, now):
    slot = team_slot(room, team)
    player = dict(id=secrets.token_hex(5), name=name or 'Operator', team=team, slot=slot, host=host,
                  body=body, outfit=outfit, weapon=weapon, hits=0, hurt=0, kills=0, deaths=0,
                  assists=0, streak=0, revenge=0, seen=now, seq=0)
    reset_player(player, slot, now)
    return player


@lru_cache(maxsize=8)
def navigation_grid(arena_name):
    arena = MAPS[arena_name]
    return frozenset((x, z) for x in range(24) for z in range(21) if not blocked(arena, x+.5, z+.5, .35))


def route_to(arena_name, bot, target):
    grid = navigation_grid(arena_name)
    a = int(bot['x']), int(bot['z'])
    b = int(target['x']), int(target['z'])
    goal = min(grid, key=lambda cell: abs(cell[0]-b[0])+abs(cell[1]-b[1]))
    queue = deque([(a, None)])
    visited = {a}
    for_node = ((1,0), (-1,0), (0,1), (0,-1))
    while queue:
        (x, z), first = queue.popleft()
        if (x, z) == goal:
            return (first[0]+.5, first[1]+.5) if first else (target['x'], target['z'])
        for dx, dz in for_node:
            cell = x+dx, z+dz
            if cell in grid and cell not in visited:
                visited.add(cell)
                queue.append((cell, first or cell))
    return bot['x'], bot['z']


def run_bot(room, bot, now):
    enemies = [p for p in room['players'].values() if p['hp'] and p['team'] != bot['team']]
    if not enemies:
        bot['updated'] = now
        return
    x, z = bot['x'], bot['z']
    target = min(enemies, key=lambda p: (p['x']-x)**2+(p['z']-z)**2)
    arena = MAPS[room['arena']]
    goal = (target['x'], target['y']+STANCES[target['stance']][1]*.72, target['z'])
    origin = (x, 1.49, z)
    to_target = tuple(a-b for a, b in zip(goal, origin))
    seen = world_ray(arena, origin, to_target, 1) >= .999 and math.hypot(*to_target) < 17
    if seen:
        jitter, interval = BOTS[bot['bot']]
        yaw, pitch = bot['yaw'], bot['pitch']
        for _ in range(3):
            eye, _ = shoulder_camera(arena, (x, 1.58, z), yaw, pitch)
            dx, dy, dz = (a-b for a, b in zip(goal, eye))
            yaw, pitch = math.atan2(dx, dz), math.atan2(dy, math.hypot(dx,dz))
        fire = now >= bot.get('bot_fire', 0)
        if fire:
            bot['bot_fire'] = now + interval
        data = dict(yaw=yaw+random.uniform(-jitter,jitter), pitch=pitch+random.uniform(-jitter,jitter),
                    forward=.36 if math.hypot(*to_target) > 8 else 0, ads=True, fire=fire, tap=fire)
    else:
        if now >= bot.get('route_until', 0):
            bot['route'] = route_to(room['arena'], bot, target)
            bot['route_until'] = now+.40
        wx, wz = bot['route']
        data = dict(yaw=math.atan2(wx-x,wz-z), forward=1, sprint=True)
    data['reload'] = bot['ammo'] < 6
    input_player(room, bot, data, now)


def snapshot(room, p, now, compact=False, known_roster=None, since=0):
    playing = room['end'] is not None
    frame = dict(arena=room['arena'], score=room['score'], sampled=round(now, 4),
                time=min(room['duration'], max(0, math.ceil(room['end']-now))) if playing else room['duration'],
                phase='playing' if playing else 'waiting', round=room['round'],
                roundTeams=room['round_teams'], scoreLimit=room['score_limit'], localTest=LOCAL_TEST, ack=p['seq'],
                feed=room['feed'], duration=room['duration'], capacity=room['capacity'],
                allowedTeams=room['allowed_teams'], bots=room.get('bots', ''), mvp=room.get('mvp', ''),
                countdown=max(0, math.ceil(room.get('start_at', 0)-now)) if playing else 0,
                shots=[[q['id'], q['last_shot'], q['tracer']] for q in room['players'].values()
                       if q['last_shot'] and now - q['last_shot'] < .35 and q['last_shot'] > since],
                self=dict(id=p['id'], ammo=p['ammo'], reserve=p['reserve'], hits=p['hits'],
                          hurt=p['hurt'], shot=p['last_shot'], pitch=p['pitch'], shoulder=p['shoulder'],
                          activeWeapon=equipped(p), switch=max(0, p['switch_until']-now),
                          streak=p['streak'], revenge=p['revenge'], damageFrom=p.get('damage_from'),
                          reload=max(0, p['reload_until']-now), reloadDuration=WEAPONS[equipped(p)]['reload'],
                          respawn=max(0, p['dead_until']-now)))
    players = room['players'].values()
    if compact:
        frame['rosterKey'] = room['roster_version']
        if known_roster != room['roster_version']:
            frame['roster'] = [[q[key] for key in PROFILE_FIELDS] for q in players]
        frame['poses'] = [[q['id'], *(round(q[key], 3) for key in POSITION_FIELDS),
                           q['hp'], q['kills'], q['deaths'], q['stance'], round(q['lean'], 2), q['weapon_slot'], q['assists']]
                          for q in players]
        frame['shots'] = [[id_, round(when, 4), [[round(x, 3) for x in point] for point in points]]
                          for id_, when, points in frame['shots']]
        for key in ('shot', 'pitch', 'reload', 'respawn'):
            frame['self'][key] = round(frame['self'][key], 4)
    else:
        frame['players'] = [{k: q[k] for k in PUBLIC_FIELDS} for q in players]
    return frame


@lru_cache(maxsize=12)
def compressed_asset(path, modified):
    return gzip.compress(path.read_bytes(), compresslevel=6, mtime=0)


class GameServer(ThreadingHTTPServer):
    def __init__(self, *args, **kwargs):
        self.workers = threading.BoundedSemaphore(48)
        super().__init__(*args, **kwargs)

    def process_request(self, request, client_address):
        if not self.workers.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self.workers.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.workers.release()


class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def __init__(self, *args, **kwargs):
        args[0].setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        args[0].settimeout(15)
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def handle(self):
        try:
            super().handle()
        except ConnectionError:
            pass

    def log_message(self, format, *args):
        if not getattr(self, 'path', '').startswith('/api/'):
            super().log_message(format, *args)

    def accepts_gzip(self):
        for entry in self.headers.get('Accept-Encoding', '').lower().split(','):
            coding, _, options = entry.strip().partition(';')
            if coding == 'gzip':
                return options.replace(' ', '') not in ('q=0', 'q=0.0', 'q=0.00', 'q=0.000')
        return False

    def reply(self, data, status=200, cookie=None):
        body = data if isinstance(data, bytes) else json.dumps(data, allow_nan=False, separators=(',', ':')).encode()
        play = urlsplit(self.path).path == '/api/play'
        compressed = play and len(body) >= 650 and self.accepts_gzip()
        if compressed:
            body = gzip.compress(body, compresslevel=1, mtime=0)
        if play:
            with LOCK:
                TRAFFIC['sent'] += len(body)
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        if compressed:
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Vary', 'Accept-Encoding')
        if cookie is not None:
            self.send_header('Set-Cookie', cookie)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        path = urlsplit(self.path).path
        if path in ('/', '/index.html'):
            self.send_header('Cache-Control', 'no-cache')
        if path in STATIC_GZIP:
            self.send_header('Vary', 'Accept-Encoding')
            self.send_header('Cache-Control', 'public, max-age=86400' if urlsplit(self.path).query else 'no-cache')
        elif path.startswith('/materials/') and path.endswith('.jpg'):
            self.send_header('Cache-Control', 'public, max-age=86400')
        super().end_headers()

    def admin_token(self):
        try:
            cookie = SimpleCookie(self.headers.get('Cookie', ''))
        except CookieError:
            return ''
        return cookie[ADMIN_COOKIE].value if ADMIN_COOKIE in cookie else ''

    def admin_cookie(self, value, age):
        secure = '; Secure' if HOSTED else ''
        return f'{ADMIN_COOKIE}={value}; Path=/; Max-Age={age}; HttpOnly; SameSite=Strict{secure}'

    def admin_action(self, path, data, now):
        if path == '/api/admin/logout':
            ADMIN_SESSIONS.pop(self.admin_token(), None)
            return {}, 200, self.admin_cookie('', 0)
        if LOCAL_TEST or not ADMIN_PASSWORD:
            return dict(error='Admin sign-in is not configured.'), 404, None
        LOGIN_FAILURES[:] = [failure for failure in LOGIN_FAILURES if now - failure < 60]
        if len(LOGIN_FAILURES) >= 8:
            return dict(error='Too many sign-in attempts. Try again in a minute.'), 429, None
        username, password = data.get('username'), data.get('password')
        valid_user = isinstance(username, str) and secrets.compare_digest(
            username.encode('utf-8', errors='replace'), ADMIN_USERNAME.encode())
        valid_password = isinstance(password, str) and secrets.compare_digest(
            password.encode('utf-8', errors='replace'), ADMIN_PASSWORD.encode())
        if not (valid_user and valid_password):
            LOGIN_FAILURES.append(now)
            return dict(error='Invalid admin username or password.'), 401, None
        LOGIN_FAILURES.clear()
        for token, expiry in list(ADMIN_SESSIONS.items()):
            if expiry <= now:
                del ADMIN_SESSIONS[token]
        ADMIN_SESSIONS.pop(self.admin_token(), None)
        if len(ADMIN_SESSIONS) >= 32:
            del ADMIN_SESSIONS[min(ADMIN_SESSIONS, key=ADMIN_SESSIONS.get)]
        token = secrets.token_urlsafe(32)
        ADMIN_SESSIONS[token] = now + SESSION_SECONDS
        return dict(authenticated=True), 200, self.admin_cookie(token, SESSION_SECONDS)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == '/healthz':
            self.reply({'status': 'ok'})
            return
        if url.path == '/api/diagnostics':
            with LOCK:
                now = time.monotonic()
                granted = LOCAL_TEST or ADMIN_SESSIONS.get(self.admin_token(), 0) > now
                metrics = dict(TRAFFIC, rooms=len(ROOMS),
                               players=sum(len(r['players']) for r in ROOMS.values()),
                               uptime=round(now-STARTED, 1), cpuSeconds=round(time.process_time(), 2),
                               peakRssKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss if resource else None)
            self.reply(metrics if granted else {'error': 'Admin access required.'}, 200 if granted else 403)
            return
        if url.path in STATIC_GZIP and self.accepts_gzip():
            path = PUBLIC / url.path[1:]
            if path.is_file():
                modified = path.stat().st_mtime_ns
                tag = f'"gzip-{modified:x}"'
                if self.headers.get('If-None-Match') == tag:
                    self.send_response(304)
                    self.send_header('ETag', tag)
                    self.end_headers()
                    return
                body = compressed_asset(path, modified)
                self.send_response(200)
                self.send_header('Content-Type', self.guess_type(str(path)))
                self.send_header('Content-Encoding', 'gzip')
                self.send_header('ETag', tag)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
        if url.path == '/api/admin':
            with LOCK:
                authenticated = ADMIN_SESSIONS.get(self.admin_token(), 0) > time.monotonic()
            self.reply(dict(required=bool(ADMIN_PASSWORD) and not LOCAL_TEST,
                            authenticated=authenticated and not LOCAL_TEST,
                            loadout=dict(teams=TEAMS, characters=CHARACTERS,
                                         outfits=OUTFITS, weapons=PRIMARY_WEAPONS,
                                         weaponStats={name: {key: gun[key] for key in ('mag','reserve','damage','range','delay','automatic')}
                                                      for name, gun in WEAPONS.items()})))
            return
        if url.path == '/api/host':
            self.reply(dict(addresses=[] if HOSTED or LOCAL_TEST else lan_addresses()))
            return
        if url.path != '/api/room':
            return super().do_GET()
        code = parse_qs(url.query).get('code', [''])[0]
        with LOCK:
            room = ROOMS.get(code)
            if room:
                advance(room, time.monotonic())
                data = dict(arena=room['arena'], count=len(room['players']), duration=room['duration'],
                            capacity=room['capacity'], allowedTeams=room['allowed_teams'],
                            scoreLimit=room['score_limit'],
                            phase='playing' if room['end'] is not None else 'waiting',
                            teams={team: sum(p['team'] == team for p in room['players'].values())
                                   for team in TEAMS})
            else:
                data = dict(error='Room not found. Check the invitation link.')
        self.reply(data, 200 if room else 404)

    def do_POST(self):
        try:
            length = int(self.headers.get('Content-Length', 0))
            if not 0 < length <= 4096:
                raise ValueError
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError
            path = urlsplit(self.path).path
            admin_route = path in ('/api/admin/login', '/api/admin/logout')
            if (admin_route or path == '/api/create') and self.headers.get_content_type() != 'application/json':
                self.reply(dict(error='Expected an application/json request.'), 415)
                return
            with LOCK:
                now = time.monotonic()
                cookie = None
                if admin_route:
                    result, status, cookie = self.admin_action(path, data, now)
                else:
                    result, status = self.action(path, data, now)
                result = json.dumps(result, allow_nan=False, separators=(',', ':')).encode()
                if path == '/api/play':
                    TRAFFIC['requests'] += 1
                    TRAFFIC['received'] += length
            self.reply(result, status, cookie)
        except (ValueError, TypeError, OverflowError, UnicodeError):
            self.close_connection = True
            self.reply(dict(error='Invalid request.'), 400)
        except (ConnectionError, TimeoutError):
            pass

    def action(self, path, data, now):
        if path == '/api/create':
            if ADMIN_PASSWORD and not LOCAL_TEST and ADMIN_SESSIONS.get(self.admin_token(), 0) <= now:
                return dict(error='Sign in as admin to create a room.'), 401
            arena = data.get('arena')
            if not isinstance(arena, str) or arena not in MAPS:
                return dict(error='Choose a valid arena.'), 400
            minutes = data.get('minutes', MATCH_SECONDS // 60)
            if type(minutes) is not int or minutes not in ROUND_MINUTES:
                return dict(error='Choose a valid round duration.'), 400
            score_limit = data.get('scoreLimit', 0)
            if type(score_limit) is not int or score_limit not in SCORE_LIMITS:
                return dict(error='Choose a valid score limit.'), 400
            respawn_delay = data.get('respawnDelay', 2)
            if type(respawn_delay) is not int or respawn_delay not in (1, 2, 3, 5):
                return dict(error='Choose a valid respawn delay.'), 400
            bots = data.get('bots', '')
            if not isinstance(bots, str) or bots not in ('', *BOTS):
                return dict(error='Choose a valid bot difficulty.'), 400
            format_ = data.get('format', 'classic')
            if format_ not in ('classic', '4v4'):
                return dict(error='Choose a valid room format.'), 400
            allowed_teams = ['blue', 'red'] if format_ == '4v4' else list(TEAMS)
            for code, room in list(ROOMS.items()):
                advance(room, now)
                if not room['players'] and now - room['active'] > 1800:
                    del ROOMS[code]
            if len(ROOMS) >= ROOM_LIMIT:
                return dict(error='The server has reached its room limit.'), 503
            code = secrets.token_urlsafe(18)
            host_key = secrets.token_urlsafe(32)
            ROOMS[code] = dict(arena=arena, players={}, duration=minutes*60, score_limit=score_limit,
                               format=format_, allowed_teams=allowed_teams, respawn_delay=respawn_delay, bots=bots,
                               capacity=min(8, ROOM_CAPACITY) if format_ == '4v4' else ROOM_CAPACITY,
                               end=None, active=now, roster_version=0,
                               round=0, round_teams=[], host_key=host_key, score=dict.fromkeys(TEAMS, 0), feed=[])
            return dict(code=code, hostKey=host_key), 200
        code = data.get('code')
        room = ROOMS.get(code) if isinstance(code, str) else None
        if room is None:
            return dict(error='Room not found. Check the invitation link.'), 404
        advance(room, now)
        if path == '/api/join':
            team, body, outfit, weapon = (data.get(k) for k in ('team', 'body', 'outfit', 'weapon'))
            if not isinstance(team, str) or team not in room['allowed_teams']:
                return dict(error='Choose a team color before joining.'), 400
            if body not in CHARACTERS:
                return dict(error='Choose a character before joining.'), 400
            if outfit not in OUTFITS:
                return dict(error='Choose an outfit before joining.'), 400
            if not isinstance(weapon, str) or weapon not in PRIMARY_WEAPONS:
                return dict(error='Choose a weapon before joining.'), 400
            supplied_key = data.get('hostKey')
            host = isinstance(supplied_key, str) and secrets.compare_digest(
                supplied_key.encode('utf-8', errors='replace'), room['host_key'].encode())
            old_host = next((key for key, p in room['players'].items() if p['host']), None) if host else None
            token = secrets.token_urlsafe(24)
            if room['end'] is not None:
                if old_host is None:
                    return dict(error='A match is in progress. Try again after the round ends.'), 409
                p = room['players'].pop(old_host)
                p['seen'] = now
                room['players'][token] = p
                return dict(token=token, state=snapshot(room, p, now)), 200
            if len(room['players']) - bool(old_host) >= room['capacity']:
                return dict(error='This room is full.'), 409
            if not team_has_space(room, team) and (not old_host or room['players'][old_host]['team'] != team):
                return dict(error='That team is full. Choose another color.'), 409
            if old_host:
                del room['players'][old_host]
            name = data.get('name')
            name = name.strip()[:20] if isinstance(name, str) else ''
            p = new_player(room, team, name, host, body, outfit, weapon, now)
            room['players'][token] = p
            room['roster_version'] += 1
            p['seq'] = 0
            room['active'] = now
            return dict(token=token, state=snapshot(room, p, now)), 200
        token = data.get('token')
        p = room['players'].get(token) if isinstance(token, str) else None
        if not p or p.get('bot'):
            return dict(error='Session expired. Rejoin the room.'), 401
        room['active'] = now
        if path == '/api/leave':
            del room['players'][token]
            room['roster_version'] += 1
            return {}, 200
        if path == '/api/start':
            if not p['host']:
                return dict(error='Only the room host can start a match.'), 403
            if room['end'] is not None:
                return dict(error='A match is already in progress.'), 409
            if room['bots']:
                for i in range(min(2, room['capacity']-len(room['players']))):
                    team = min(room['allowed_teams'], key=lambda team: sum(p['team'] == team for p in room['players'].values()))
                    bot = new_player(room, team, f'Bot {i+1}', False, 'Man', 'Urban', 'Carbine', now)
                    bot['bot'] = room['bots']
                    room['players'][secrets.token_urlsafe(24)] = bot
                    room['roster_version'] += 1
            occupied = {player['team'] for player in room['players'].values()}
            if len(occupied) < 2 and not LOCAL_TEST:
                return dict(error='At least two teams need a player before starting.'), 409
            start_at = now + (0 if LOCAL_TEST else 4)
            room.update(end=start_at + room['duration'], start_at=start_at, round=room['round'] + 1,
                        round_teams=[team for team in TEAMS if team in occupied],
                        score=dict.fromkeys(TEAMS, 0), feed=[], mvp='')
            for player in room['players'].values():
                player.update(kills=0, deaths=0, assists=0, streak=0, revenge=0, last_defeat=None)
                reset_player(player, player['slot'], now)
                player['protected_until'] = start_at + 1
            return {}, 200
        if path == '/api/team':
            team = data.get('team')
            if not isinstance(team, str) or team not in room['allowed_teams']:
                return dict(error='Choose a valid team.'), 400
            if room['end'] is not None:
                return dict(error='Teams are locked during the match.'), 409
            if team != p['team']:
                if not team_has_space(room, team):
                    return dict(error='That team is full. Choose another color.'), 409
                p.update(team=team, slot=team_slot(room, team))
                room['roster_version'] += 1
            return {}, 200
        if path == '/api/play':
            compact = data.get('compact') == 1
            since = number(data, 'since', 0, now) if compact else 0
            seq = data.get('seq')
            if type(seq) is int and 0 < seq <= 2**53-1:
                if seq <= p['seq']:
                    return snapshot(room, p, now, compact, data.get('roster'), since), 200
                p['seq'] = seq
            if room['end'] is None or now < room.get('start_at', 0) or 'yaw' not in data:
                p['seen'] = now
                p['updated'] = now
            else:
                input_player(room, p, data, now)
            return snapshot(room, p, now, compact, data.get('roster'), since), 200
        return dict(error='Unknown endpoint.'), 404


def lan_addresses():
    addresses = set()
    try:
        addresses.update(socket.gethostbyname_ex(socket.gethostname())[2])
    except OSError:
        pass
    addresses = {address for address in addresses if not address.startswith(('127.', '169.254.'))}
    preferred = None
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as route:
            route.connect(('192.0.2.1', 9))
            preferred = route.getsockname()[0]
            addresses.add(preferred)
    except OSError:
        pass
    return sorted(addresses, key=lambda address: (address != preferred, address))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Host a local Crossline match.')
    parser.add_argument('--port', type=int, default=os.environ.get('PORT', '8000'))
    parser.add_argument('--bind', default='0.0.0.0')
    parser.add_argument('--local-test', action='store_true', help='Run a login-free test on this computer only.')
    args = parser.parse_args()
    if args.local_test and HOSTED:
        parser.error('--local-test is unavailable in hosted mode.')
    if HOSTED and len(ADMIN_PASSWORD) < 16:
        parser.error('Set CROSSLINE_ADMIN_PASSWORD to at least 16 characters for hosted mode.')
    LOCAL_TEST = args.local_test
    bind = '127.0.0.1' if LOCAL_TEST else args.bind
    server = GameServer((bind, args.port), Handler)
    print(f'Crossline is running at http://localhost:{server.server_port}', flush=True)
    for address in ([] if HOSTED or LOCAL_TEST else lan_addresses()):
        if bind in ('0.0.0.0', address):
            print(f'LAN  http://{address}:{server.server_port}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
