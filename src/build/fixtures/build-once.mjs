// One startup build, in its own process — used by src/build/rebuild.test.js to
// reproduce the 2026-12-12 incident: two server processes alive at once, each
// running the build rebuild.js starts on boot. Eleventy and the database come
// from the inherited environment (DB_PATH), like a real server's child build.

import { buildOnStartup, stopBuild } from "../rebuild.js";

// The same handlers src/server.js installs, so a SIGTERM mid-build kills the
// Eleventy child instead of leaving it writing into its directory after the
// process is gone.
for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130]]) {
  process.on(signal, () => {
    stopBuild();
    process.exit(code);
  });
}

await buildOnStartup();
process.exit(0);
