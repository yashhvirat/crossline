# Architecture

Crossline ships static HTML, CSS, and browser JavaScript from a Python standard-library HTTP service. The WebGL renderer owns graphics, procedural characters and scenery, texture uploads, and effects. Web Audio synthesizes the existing match sounds. No rendering runs on the server.

The custom movement model uses axis-aligned arena collision, bounded movement substeps, gravity, a collision-aware shoulder camera, and hitscan combat. The server validates movement, ammo, fire cadence, damage, teams and scores. The browser predicts its movement and interpolates remote players. The server can rewind a target pose by up to 250 ms for hit detection. No external physics engine is loaded.

Each browser uses one in-flight match poll. Active polling targets 20 Hz and lobby polling is slower. New clients send input sequence numbers and retain roster metadata by revision. Snapshots send quantized positions and a roster only when it changes. Legacy clients can still request full snapshots. Gzip is negotiated on larger gameplay responses. The latest version retains HTTP polling to preserve private links and deployment compatibility. A WebSocket migration would require its own comparison using realistic internet clients.

A room contains its private invite key, host capability, current round and player seats. Browser session storage holds a seat token for reload recovery. Seats expire after 45 seconds without a poll and expired rooms are reclaimed when new rooms are created. Browser local storage holds preferences and loadouts. Render restarts discard rooms and session state. No database or server-side disk persistence is required.

Default limits are 8 players, 16 rooms and 48 concurrent connection handlers. Only admins can create hosted rooms. The public health check exposes no room or player information, and server diagnostics require an admin session or loopback practice mode.
