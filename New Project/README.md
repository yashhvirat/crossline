# Crossline

Crossline is a browser-based private third-person team deathmatch game. The default match is Red vs Blue 4v4, first to 40 eliminations or ten minutes. It includes four original arenas, a six-team option, two procedural character models, three outfits, four primary weapons, and a sidearm. See [Deployment](DEPLOYMENT.md) and the [performance report](PERFORMANCE_REPORT.md) for free-hosting limits and measurements.

## Start a match

For a solo test without signing in, run `python server.py --local-test` and open `http://localhost:8000`. Create a room, then select **Start practice**. To test combat with a second player, open the invite link in another tab on this computer and pick a different team before starting. This mode only listens on this computer and is unavailable on Render. If port 8000 is busy, add `--port 8080` and use `http://localhost:8080`.

1. On the host computer, run `python server.py` from this folder. Python 3.10 or newer is sufficient. Leave the server running during play.
2. Open `http://localhost:8000` in a browser with WebGL enabled and select **Create room**. In **Room settings**, pick an arena, round length, call sign, team color, character, outfit, and weapon, then select **Open waiting lobby**.
3. In the waiting lobby, select **Invite** and share the room link. When hosting from localhost, choose the address on the same network as the other players if several are listed.
4. Friends open the invite on the same LAN, pick a team and gear, and select **Join waiting lobby**. The lobby shows each player's call sign. Players can switch teams with the color dropdown before the host starts.
5. Once at least two teams have players, the host selects **Start match**. Everyone on the same color plays together and friendly fire is disabled. The lobby opens again when the round ends, displays the result, and uses the same invite for the next match. Guests arriving during a match can join after the round.

If a second device cannot connect, try opening the LAN URL printed by the server directly on that device. The host's firewall must allow incoming TCP connections to the server port on the local network, and the network must allow devices to reach each other. To use a different port, run `python server.py --port 8080`.

## Deploy on Render

1. Push this folder to a Git repository that Render can access. In Render, select **New > Blueprint**, then connect that repository. The included `render.yaml` defines a free Python web service.
2. When prompted for `CROSSLINE_ADMIN_PASSWORD`, enter a unique password of at least 16 characters. Store it in Render's environment settings. The default username is `admin`; change it with `CROSSLINE_ADMIN_USERNAME` if desired.
3. Open your service's HTTPS address. Sign in as admin, choose the round duration, create a private room, and share its invite. Guests on any network can join from the room link without an account. Only the room creator can start its matches. Anyone who receives a forwarded invite link can join that waiting lobby.

The free service spins down after 15 minutes without traffic. The next visit can take about a minute to load. When the process restarts, active rooms and admin sessions are cleared. The admin credential stays in Render's environment settings.

If Render cannot open `server.py`, check that its configured branch contains both `server.py` and `public/`. Leave **Root Directory** blank when those are at the repository root. If they are under a folder such as `crossline/`, set **Root Directory** to `crossline` (or set `rootDir: crossline` in the Blueprint), then deploy the latest commit.

For a local admin-login test, set `CROSSLINE_ADMIN_PASSWORD` in the terminal before starting the server. Normal LAN hosting remains open when the password is unset. Hosted mode requires a configured password and uses an HTTPS-only admin cookie.

## Controls

| Action | Desktop | Touchscreen |
| --- | --- | --- |
| Move | WASD | Left joystick |
| Aim | Mouse after selecting **Capture mouse** | Drag on the right side |
| Aim down sights | Right mouse button | **Aim** |
| Switch shoulder | V | |
| Peek left or right | Q or E | |
| Crouch or lie prone | C or Z | **Stance** |
| Switch weapon | 1 or 2 | **Swap** |
| Scoreboard | Hold Tab | **Scores** |
| Fire | Left mouse button | Hold **Fire** |
| Reload | R | **Reload** |
| Jump | Space | **Jump** |
| Sprint | Hold Shift | |
| Release the mouse | Esc | |

Depot is an industrial container yard, Quarry uses stone barriers and low crates, and Courtyard mixes brick walls with open lanes. The HUD shows team scores, the round clock, health, magazine ammunition, reserve ammunition, reload and respawn status, and recent eliminations.

Empty magazines automatically reload when reserve ammo remains. Muzzle flashes and tracers show shots, and the crosshair flashes when the server confirms a hit. Players respawn after two seconds at a random clear spot. To test combat, join with two players on opposing colors.

The camera follows behind your character and moves in close near walls. Aim using the crosshair. Your shots still originate at the character, so cover can block them even when the camera gives you a view around a corner.

The team map shows arena cover, your facing direction, and live teammates. The host can set the score limit and respawn delay. Optional Easy, Normal, or Hard bots fill up to two empty seats for the round. The Breach shotgun joins the Carbine, SMG and Scout as primary choices. Every player also carries a Sidearm with its own magazine.

## Material credits

Crossline's arenas use [Worn Asphalt](https://polyhaven.com/a/worn_asphalt), [Concrete Layers](https://polyhaven.com/a/concrete_layers), [Brick Wall 005](https://polyhaven.com/a/brick_wall_005), [Wood Planks Dirt](https://polyhaven.com/a/wood_planks_dirt), [Sandy Gravel](https://polyhaven.com/a/sandy_gravel), and [Brick Pavement](https://polyhaven.com/a/brick_pavement) from [Poly Haven](https://polyhaven.com/license), provided under CC0. Copies are bundled in `public/materials/`.

Geometry, character art, and audio are generated in code. The photographic material files are bundled with the game, so it can run without external package or CDN dependencies. Rooms live in server memory and reset when the server stops.
