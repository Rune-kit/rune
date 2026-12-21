'use strict';

// Project path guard for symbol-hits.
//
// Tool output can name any path the agent could read: absolute, relative, with
// backslashes on Windows, or a symlink that points out of the workspace. The
// annotator only ever reports definitions from files the project actually owns,
// so every hit path goes through here first.

const fs = require('node:fs');
const path = require('node:path');

const IS_WIN = process.platform === 'win32';

/** realpath of project roots, memoized: the root is re-checked for every hit line. */
const rootCache = new Map();

function realpath(p) {
  // .native keeps the real casing on Windows; the JS version can normalize it.
  return fs.realpathSync.native ? fs.realpathSync.native(p) : fs.realpathSync(p);
}

function canonicalRoot(projectRoot) {
  const key = IS_WIN ? projectRoot.toLowerCase() : projectRoot;
  if (rootCache.has(key)) return rootCache.get(key);
  let root = null;
  try {
    root = realpath(projectRoot);
  } catch {
    root = null;
  }
  if (rootCache.size > 50) rootCache.clear();
  rootCache.set(key, root);
  return root;
}

function normalize(p) {
  const slashed = p.replace(/[\\/]+$/, '');
  return IS_WIN ? slashed.toLowerCase() : slashed;
}

/**
 * Absolute real path of a file inside projectRoot, or null.
 * Null for: missing/empty input, missing file, a directory, a path outside the
 * project, and a symlink whose target leaves the project.
 *
 * @param {string} file
 * @param {string} projectRoot
 * @returns {string | null} forward-slash absolute path
 */
function resolveInsideProject(file, projectRoot) {
  if (typeof file !== 'string' || !file.trim()) return null;
  if (typeof projectRoot !== 'string' || !projectRoot.trim()) return null;
  // Drive-relative (`C:foo`) resolves against a per-drive cwd, not the project.
  if (/^[A-Za-z]:(?![\\/])/.test(file)) return null;

  const root = canonicalRoot(projectRoot);
  if (!root) return null;

  let real;
  try {
    real = realpath(path.resolve(root, file));
    if (!fs.statSync(real).isFile()) return null;
  } catch {
    return null;
  }

  const normalizedRoot = normalize(root);
  const normalizedFile = normalize(real);
  if (normalizedFile !== normalizedRoot && !normalizedFile.startsWith(normalizedRoot + path.sep)) {
    return null;
  }
  return real.split(path.sep).join('/');
}

module.exports = { resolveInsideProject };
