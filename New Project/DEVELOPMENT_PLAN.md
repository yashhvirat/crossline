# Development plan

## Phase 1 ? Audit and stabilization

Completed the repository audit and measured the old transport before editing. The current release keeps the original WebGL renderer, server-authoritative Python simulation, room links, and HTTP transport. It adds eight-player defaults, a Red vs Blue 4v4 option, compact snapshots, input acknowledgments, HTTP compression, reload recovery, bounded connections, a health check, and client and server diagnostics.

Verification gates: test host permissions, invitation links, team changes, eight concurrent clients, reconnect and match reset. Compare accepted messages, response bytes, CPU time, and latency with the baseline.

## Phases 2?5 ? Gameplay, networking, and visual work

This release starts the next phases with ADS, adjustable look sensitivities, shoulder switching, adaptive graphics, a reload meter, and the original Warehouse arena. Next priorities are a licensed humanoid GLB and animation budget, stance-aware movement and hit volumes, secondary weapons, and a more detailed warehouse environment. Measure browser frame times and hosting traffic after each major addition. Consider WebSockets only after profiling HTTP overhead on Render.

## Phases 6?8 ? Audio, advanced features, and release testing

Prioritize positional audio, clearer match results, then bot navigation and spectator mode. Test on physical mobile and desktop devices, simulate latency and reconnects, and verify the free service before publishing. Check licensing and asset size before introducing any model or library. Keep in-memory data and publish no service or paid infrastructure automatically.

## Armory build status

Implemented: stance movement and hit heights, peeking, blended crouch, prone and fall poses, a shotgun and sidearm, separate ammo, spread and headshots, countdown and configurable respawns, optional practice bots, a scoreboard, assists, revenge, streaks, MVP, directional damage, and additional audio. The bots use a cached grid, line-of-sight checks, and a capped update rate.

Remaining from the full brief:

- Character and motion: licensed humanoid GLBs, skeletal blending and retargeting, authored upper-body clips, vaulting, acceleration and deceleration, and more precise prone hit volumes.
- Camera and controls: adjustable FOV, free look, camera kick, and a customizable mobile HUD.
- Armory: licensed weapon meshes, attachments, more sight modes, between-respawn loadout changes, impact particles and decals, and shell effects.
- Environments: walkable platforms and ramps, richer props, ambient occlusion, reflections, physically based lighting, and smoke.
- Match flow: readiness, spectator view, match history, richer results screens, and deeper bot tactics.
- Audio and optimization: directional remote footsteps, ambience, geometry compression and instancing where profiling justifies them.
- Networking and release: benchmark a WebSocket alternative, measure live Render resource use and physical-device FPS, and extend WAN, jitter, and long-session tests.
