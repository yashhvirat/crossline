"""Compare legacy and compact snapshot transport using eight local clients."""
import argparse
import concurrent.futures
from contextlib import closing
import gzip
import http.client
import json
import math
import statistics
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--compact', action='store_true')
    parser.add_argument('--gzip', action='store_true')
    parser.add_argument('--seconds', type=float, default=8)
    args = parser.parse_args()
    server.LOCAL_TEST = True
    service = getattr(server, 'GameServer', server.ThreadingHTTPServer)(('127.0.0.1', 0), server.Handler)
    threading.Thread(target=service.serve_forever, daemon=True).start()

    def connection():
        return http.client.HTTPConnection('127.0.0.1', service.server_port, timeout=4)

    def post(conn, path, data):
        headers = {'Content-Type': 'application/json'}
        if args.gzip:
            headers['Accept-Encoding'] = 'gzip'
        conn.request('POST', '/api/' + path, json.dumps(data), headers)
        response = conn.getresponse()
        payload = response.read()
        if response.status != 200:
            raise RuntimeError((response.status, payload))
        size = len(payload)
        if response.getheader('Content-Encoding') == 'gzip':
            payload = gzip.decompress(payload)
        return json.loads(payload), size

    with closing(connection()) as setup:
        room, _ = post(setup, 'create', dict(arena='Depot', minutes=10))
        players = []
        for index in range(8):
            team = 'blue' if index < 4 else 'red'
            data, _ = post(setup, 'join', dict(code=room['code'], name=f'Player {index+1}', team=team,
                body='Man', outfit='Field', weapon='Carbine', hostKey=room['hostKey'] if not index else None))
            players.append(data['token'])
        post(setup, 'start', dict(code=room['code'], token=players[0]))

    started = time.perf_counter()

    def play(index, token):
        delay, payloads = [], []
        roster = None
        with closing(connection()) as client:
            while time.perf_counter() - started < args.seconds:
                begin = time.perf_counter()
                seq = len(delay) + 1
                command = dict(code=room['code'], token=token, yaw=math.pi / 2 if index < 4 else -math.pi / 2,
                               pitch=-.08, forward=1, side=0.3, fire=seq % 3 == 0)
                if args.compact:
                    command.update(compact=1, roster=roster, seq=seq)
                result, size = post(client, 'play', command)
                roster = result.get('rosterKey')
                delay.append((time.perf_counter() - begin) * 1000)
                payloads.append(size)
                time.sleep(max(0, .05 - (time.perf_counter() - begin)))
        return delay, payloads

    cpu = time.process_time()
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(play, range(8), players))
    elapsed = time.perf_counter() - started
    cpu = time.process_time() - cpu
    latencies = [v for delays, _ in results for v in delays]
    payloads = [v for _, sizes in results for v in sizes]
    print(json.dumps(dict(requests=len(payloads), requestsPerSecond=round(len(payloads)/elapsed, 1),
        meanBodyBytes=round(statistics.mean(payloads)), bodyKiBPerSecond=round(sum(payloads)/elapsed/1024, 1),
        medianMs=round(statistics.median(latencies), 2), p95Ms=round(statistics.quantiles(latencies,n=20)[18], 2),
        combinedCpuSeconds=round(cpu, 2))))
    service.shutdown()
    service.server_close()


if __name__ == '__main__':
    main()


