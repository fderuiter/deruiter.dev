/* eslint-disable */
/**
 * Public source-map guard (#3130).
 *
 * `next.config.ts` has the Sentry build plugin generate source maps, upload
 * them and then delete them. Anything left under `.next/static/` is served
 * from `/_next/static/`, so a map that survives the build would publish the
 * original source of every client chunk. `scripts/build.js` runs this check
 * after `next build` and fails the build if a map is still there.
 */
const fs = require("fs");
const path = require("path");

/** Every `.map` file under `<cwd>/.next/static`, relative to `cwd`. */
function findPublicSourceMaps(cwd) {
  const root = path.join(cwd, ".next", "static");
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".map"))
    .map((entry) =>
      path.relative(cwd, path.join(entry.parentPath ?? entry.path, entry.name))
    )
    .sort();
}

module.exports = { findPublicSourceMaps };
