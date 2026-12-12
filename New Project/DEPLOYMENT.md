# Deployment

## Local validation

Run `python -B server.py --local-test` and open `http://localhost:8000/?debug`. Create a room, then use **Start practice**. For a private LAN match, run `python -B server.py` and use the host's LAN invite. A locally configured admin password remains required outside practice mode.

The debug overlay shows FPS, round-trip time, player count, and submitted triangles. `/api/diagnostics` shows process CPU time, peak RSS where supported, room and player counts, and gameplay body byte counters. It requires hosted admin sign-in or local practice mode. Use `/healthz` for readiness.

## Existing Render service

Keep the existing free Python web service. For the repository's known layout, use Root Directory `New Project`, Start Command `python -B server.py`, and Health Check Path `/healthz`. Keep your admin credential in the service's environment settings. The server binds to Render's assigned `PORT`. Leave the service on the Free plan. Use HTTPS for the public URL.

Optional environment variables are `CROSSLINE_ROOM_LIMIT` (default 16) and `CROSSLINE_PLAYER_LIMIT` (default 8). Competitive rooms retain the eight-seat cap even if the player limit is raised for classic rooms.

Render can suspend idle services and may charge for excess bandwidth or build use if a payment method is attached. Check the workspace's Monthly Included Usage and billing configuration before inviting players. Render documents suspension behavior for workspaces without a payment method. There is no paid service, storage, AI API, or background keepalive in this project. Review usage after a short match before planning long sessions. [Render free service limits](https://render.com/docs/free)

Verify the new commit locally before redeploying. A deploy or restart clears active rooms and invalidates old room invites. Create a new room after deployment.
