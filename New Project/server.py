import argparse
import json
import math
import os
import random
import secrets
import socket
import threading
import time
from collections import deque
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import CookieError, SimpleCookie
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

PUBLIC = Path(__file__).resolve().parent / 'public'
MAPS = json.loads((PUBLIC / 'maps.json').read_text())
WEAPONS = {
    'Carbine': dict(mag=30, reserve=90, damage=24, delay=.13, reload=1.45, range=28),
    'SMG': dict(mag=24, reserve=96, damage=19, delay=.085, reload=1.15, range=18),
    'Scout': dict(mag=8, reserve=32, damage=55, delay=.55, reload=1.8, range=35),
}
TEAMS = json.loads((PUBLIC / 'teams.json').read_text())
CHARACTERS = ('Woman', 'Man')
OUTFITS = ('Field', 'Urban', 'Sand')
SPAWNS = {
    'blue': (1.65, 10.5, 0, 1, math.pi / 2),
    'orange': (22.35, 10.5, 0, 1, -math.pi / 2),
    'green': (6.0, 1.4, 1, 0, 0),
    'purple': (18.0, 19.6, 1, 0, math.pi),
    'red': (18.0, 1.4, 1, 0, 0),
    'yellow': (6.0, 19.6, 1, 0, math.pi),
}
ROOM_CAPACITY = 12
MATCH_SECONDS = 300
ROUND_MINUTES = (2, 3, 5, 8, 10)
BOUNDARY = [(-.23, -.24, 24.46, .24), (-.23, 21, 24.46, .24),
            (-.23, 0, .23, 21), (24, 0, .23, 21)]
ROOMS = {}
LOCK = threading.Lock()
ADMIN_USERNAME = os.environ.get('CROSSLINE_ADMIN_USERNAME', 'admin')
ADMIN_PASSWORD = os.environ.get('CROSSLINE_ADMIN_PASSWORD', '')
HOSTED = os.environ.get('CROSSLINE_REQUIRE_ADMIN') == '1' or os.environ.get('RENDER') == 'true'
ADMIN_COOKIE = 'crossline_admin'
SESSION_SECONDS = 8 * 60 * 60
ADMIN_SESSIONS = {}
LOGIN_FAILURES = []


def reset_player(player, slot, now, location=None):
    x, z, dx, dz, yaw = SPAWNS[player['team']]
    offset = (slot - (ROOM_CAPACITY - 1) / 2) * .78
    player['x'], player['z'] = location or (x + dx*offset, z + dz*offset)
    player.update(yaw=yaw,
                  y=0, vy=0, pitch=-.08, hp=100, reload_until=0, dead_until=0, last_shot=0,
                  protected_until=now + 1, updated=now)
    player['history'] = deque([(now, player['x'], 0, player['z'])], maxlen=40)
    gun = WEAPONS[player['weapon']]
    player.update(ammo=gun['mag'], reserve=gun['reserve'])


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
    if direction[1] < 0:
        limit = min(limit, (padding-origin[1]) / direction[1])
    return limit


def shoulder_camera(arena, anchor, yaw, pitch):
    # Keep this geometry in sync with thirdPersonView in game.js.
    s, c = math.sin(yaw), math.cos(yaw)
    sp, cp = math.sin(pitch), math.cos(pitch)
    forward = (s*cp, sp, c*cp)
    offset = (.68*c - 3.2*forward[0] - .48*s*sp, .48*cp - 3.2*sp,
              -.68*s - 3.2*forward[2] - .48*c*sp)
    limit = world_ray(arena, anchor, offset, 1, .12)
    for axis, maximum in ((0, 24), (2, 21)):
        if offset[axis]:
            edge = maximum - .12 if offset[axis] > 0 else .12
            limit = min(limit, (edge-anchor[axis])/offset[axis])
    fraction = max(0, limit - .015)
    return tuple(a + d*fraction for a, d in zip(anchor, offset)), forward


def target_position(player, observed):
    latest = (player['x'], player['y'], player['z'])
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
    for other, (x, y, z) in opponents:
        hit = ray_box(origin, direction, (x-.34, y+.05, z-.34), (x+.34, y+1.82, z+.34))
        if hit < distance:
            target, distance = other, hit
    return target, distance


def shoot(room, player, now, observed):
    gun = WEAPONS[player['weapon']]
    if not player['ammo'] or player['reload_until'] or now - player['last_shot'] < gun['delay']:
        return
    player['last_shot'] = now
    player['ammo'] -= 1
    arena = MAPS[room['arena']]
    x, y, z = player['x'], player['y'], player['z']
    origin = (x, 1.49 + y, z)
    eye, direction = shoulder_camera(arena, (x, 1.58 + y, z), player['yaw'], player['pitch'])
    opponents = [(other, target_position(other, observed)) for other in room['players'].values()
                 if other['hp'] and other['team'] != player['team'] and other['protected_until'] <= now]
    _, aim_distance = nearest_target(opponents, eye, direction, world_ray(arena, eye, direction, gun['range']+4))
    # The camera chooses a crosshair point; the shot still starts at the character.
    aim = [a + d*aim_distance - o for a, d, o in zip(eye, direction, origin)]
    length = math.hypot(*aim)
    if length > .01 and sum(a*d for a, d in zip(aim, direction)) > .05:
        direction = tuple(a / length for a in aim)
    target, distance = nearest_target(opponents, origin, direction, world_ray(arena, origin, direction, gun['range']))
    if target:
        target['hp'] = max(0, target['hp'] - gun['damage'])
        target['hurt'] += 1
        player['hits'] += 1
        if not target['hp']:
            target['deaths'] += 1
            target['dead_until'] = now + 2
            player['kills'] += 1
            room['score'][player['team']] += 1
            room['feed'].append([player['name'], target['name'], player['team']])
            room['feed'] = room['feed'][-5:]
    end = [o + d * distance for o, d in zip(origin, direction)]
    player['tracer'] = [origin, end]
    if not player['ammo'] and player['reserve']:
        player['reload_until'] = now + gun['reload']


def advance(room, now):
    for token in list(room['players']):
        if now - room['players'][token]['seen'] > 45:
            del room['players'][token]
    if room['end'] is None:
        return
    if now >= room['end']:
        room['end'] = None
        return
    for p in room['players'].values():
        if p['dead_until'] and now >= p['dead_until']:
            reset_player(p, p['slot'], now, respawn_location(room, p))
        if p['reload_until'] and now >= p['reload_until']:
            amount = min(WEAPONS[p['weapon']]['mag'] - p['ammo'], p['reserve'])
            p['ammo'] += amount
            p['reserve'] -= amount
            p['reload_until'] = 0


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
    forward, side = number(data, 'forward', -1, 1), number(data, 'side', -1, 1)
    speed = (5.4 if data.get('sprint') is True else 3.65) / max(1, math.hypot(forward, side))
    s, c = math.sin(p['yaw']), math.cos(p['yaw'])
    arena = MAPS[room['arena']]
    if data.get('jump') is True and p['y'] == 0:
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
    gun = WEAPONS[p['weapon']]
    p['history'].append((now, p['x'], p['y'], p['z']))
    if data.get('reload') is True and not p['reload_until'] and p['reserve'] and p['ammo'] < gun['mag']:
        p['reload_until'] = now + gun['reload']
    if data.get('fire') is True:
        observed = number(data, 'observed', now-.25, now) or None
        shoot(room, p, now, observed)


PUBLIC_FIELDS = ('id', 'name', 'team', 'body', 'outfit', 'weapon', 'host', 'x', 'y', 'z', 'yaw', 'pitch', 'hp', 'kills', 'deaths')


def team_slot(room, team):
    taken = {p['slot'] for p in room['players'].values() if p['team'] == team}
    return next(slot for slot in range(ROOM_CAPACITY) if slot not in taken)


def snapshot(room, p, now):
    playing = room['end'] is not None
    return dict(arena=room['arena'], score=room['score'], sampled=now,
                time=max(0, math.ceil(room['end']-now)) if playing else room['duration'],
                phase='playing' if playing else 'waiting', round=room['round'],
                roundTeams=room['round_teams'],
                feed=room['feed'], duration=room['duration'], players=[{k: q[k] for k in PUBLIC_FIELDS}
                                           for q in room['players'].values()],
                shots=[[q['id'], q['last_shot'], q['tracer']] for q in room['players'].values()
                       if q['last_shot'] and now - q['last_shot'] < .35],
                self=dict(id=p['id'], ammo=p['ammo'], reserve=p['reserve'], hits=p['hits'],
                          hurt=p['hurt'], shot=p['last_shot'], pitch=p['pitch'],
                          reload=max(0, p['reload_until']-now), respawn=max(0, p['dead_until']-now)))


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
        if not self.path.startswith('/api/'):
            super().log_message(format, *args)

    def reply(self, data, status=200, cookie=None):
        body = json.dumps(data, allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        if cookie is not None:
            self.send_header('Set-Cookie', cookie)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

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
        if not ADMIN_PASSWORD:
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
        if url.path == '/api/admin':
            with LOCK:
                authenticated = ADMIN_SESSIONS.get(self.admin_token(), 0) > time.monotonic()
            self.reply(dict(required=bool(ADMIN_PASSWORD), authenticated=authenticated,
                            loadout=dict(teams=TEAMS, characters=CHARACTERS,
                                         outfits=OUTFITS, weapons=list(WEAPONS))))
            return
        if url.path == '/api/host':
            self.reply(dict(addresses=[] if HOSTED else lan_addresses()))
            return
        if url.path != '/api/room':
            return super().do_GET()
        code = parse_qs(url.query).get('code', [''])[0]
        with LOCK:
            room = ROOMS.get(code)
            if room:
                advance(room, time.monotonic())
                data = dict(arena=room['arena'], count=len(room['players']), duration=room['duration'],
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
                result = json.loads(json.dumps(result))
            self.reply(result, status, cookie)
        except (ValueError, TypeError, OverflowError, UnicodeError):
            self.close_connection = True
            self.reply(dict(error='Invalid request.'), 400)
        except (ConnectionError, TimeoutError):
            pass

    def action(self, path, data, now):
        if path == '/api/create':
            if ADMIN_PASSWORD and ADMIN_SESSIONS.get(self.admin_token(), 0) <= now:
                return dict(error='Sign in as admin to create a room.'), 401
            arena = data.get('arena')
            if not isinstance(arena, str) or arena not in MAPS:
                return dict(error='Choose a valid arena.'), 400
            minutes = data.get('minutes', MATCH_SECONDS // 60)
            if type(minutes) is not int or minutes not in ROUND_MINUTES:
                return dict(error='Choose a valid round duration.'), 400
            for code, room in list(ROOMS.items()):
                advance(room, now)
                if not room['players'] and now - room['active'] > 1800:
                    del ROOMS[code]
            if len(ROOMS) >= 128:
                return dict(error='The server has reached its room limit.'), 503
            code = secrets.token_urlsafe(18)
            host_key = secrets.token_urlsafe(32)
            ROOMS[code] = dict(arena=arena, players={}, duration=minutes*60, end=None, active=now,
                               round=0, round_teams=[], host_key=host_key, score=dict.fromkeys(TEAMS, 0), feed=[])
            return dict(code=code, hostKey=host_key), 200
        code = data.get('code')
        room = ROOMS.get(code) if isinstance(code, str) else None
        if room is None:
            return dict(error='Room not found. Check the invitation link.'), 404
        advance(room, now)
        if path == '/api/join':
            team, body, outfit, weapon = (data.get(k) for k in ('team', 'body', 'outfit', 'weapon'))
            if not isinstance(team, str) or team not in TEAMS:
                return dict(error='Choose a team color before joining.'), 400
            if body not in CHARACTERS:
                return dict(error='Choose a character before joining.'), 400
            if outfit not in OUTFITS:
                return dict(error='Choose an outfit before joining.'), 400
            if not isinstance(weapon, str) or weapon not in WEAPONS:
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
            if old_host:
                del room['players'][old_host]
            if len(room['players']) >= ROOM_CAPACITY:
                return dict(error='This room is full.'), 409
            name = data.get('name')
            name = name.strip()[:20] if isinstance(name, str) else ''
            slot = team_slot(room, team)
            p = dict(id=secrets.token_hex(5), name=name or 'Operator', team=team, slot=slot, host=host,
                     body=body, outfit=outfit, weapon=weapon, hits=0, hurt=0, kills=0, deaths=0, seen=now)
            reset_player(p, slot, now)
            room['players'][token] = p
            room['active'] = now
            return dict(token=token, state=snapshot(room, p, now)), 200
        token = data.get('token')
        p = room['players'].get(token) if isinstance(token, str) else None
        if not p:
            return dict(error='Session expired. Rejoin the room.'), 401
        room['active'] = now
        if path == '/api/leave':
            del room['players'][token]
            return {}, 200
        if path == '/api/start':
            if not p['host']:
                return dict(error='Only the room host can start a match.'), 403
            if room['end'] is not None:
                return dict(error='A match is already in progress.'), 409
            occupied = {player['team'] for player in room['players'].values()}
            if len(occupied) < 2:
                return dict(error='At least two teams need a player before starting.'), 409
            room.update(end=now + room['duration'], round=room['round'] + 1,
                        round_teams=[team for team in TEAMS if team in occupied],
                        score=dict.fromkeys(TEAMS, 0), feed=[])
            for player in room['players'].values():
                player.update(kills=0, deaths=0)
                reset_player(player, player['slot'], now)
            return {}, 200
        if path == '/api/team':
            team = data.get('team')
            if not isinstance(team, str) or team not in TEAMS:
                return dict(error='Choose a valid team.'), 400
            if room['end'] is not None:
                return dict(error='Teams are locked during the match.'), 409
            if team != p['team']:
                p.update(team=team, slot=team_slot(room, team))
            return {}, 200
        if path == '/api/play':
            if room['end'] is None or 'yaw' not in data:
                p['seen'] = now
            else:
                input_player(room, p, data, now)
            return snapshot(room, p, now), 200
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
    args = parser.parse_args()
    if HOSTED and len(ADMIN_PASSWORD) < 16:
        parser.error('Set CROSSLINE_ADMIN_PASSWORD to at least 16 characters for hosted mode.')
    server = ThreadingHTTPServer((args.bind, args.port), Handler)
    print(f'Crossline is running at http://localhost:{server.server_port}', flush=True)
    for address in ([] if HOSTED else lan_addresses()):
        if args.bind in ('0.0.0.0', address):
            print(f'LAN  http://{address}:{server.server_port}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
