# Crossline

Crossline is a free, browser-based private third-person team deathmatch game for up to 12 players per room. It runs on a LAN or on a hosted Python service. It includes three original 3D arenas, six color teams, two animated character models, three outfits, and three weapon loadouts. The host can set rounds to 2, 3, 5, 8, or 10 minutes.

## Start a match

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
| Fire | Left mouse button | Hold **Fire** |
| Reload | R | **Reload** |
| Jump | Space | **Jump** |
| Sprint | Hold Shift | |
| Release the mouse | Esc | |

Depot is an industrial container yard, Quarry uses stone barriers and low crates, and Courtyard mixes brick walls with open lanes. The HUD shows team scores, the round clock, health, magazine ammunition, reserve ammunition, reload and respawn status, and recent eliminations.

Empty magazines automatically reload when reserve ammo remains. Muzzle flashes and tracers show shots, and the crosshair flashes when the server confirms a hit. Players respawn after two seconds at a random clear spot. To test combat, join with two players on opposing colors.

The camera follows behind your character and moves in close near walls. Aim using the crosshair. Your shots still originate at the character, so cover can block them even when the camera gives you a view around a corner.

Geometry, materials, and audio are generated in code. The game has no external asset, package, or CDN dependencies. Character art is stylized 3D with tactical silhouettes and textured materials. Rooms live in server memory and reset when the server stops.
