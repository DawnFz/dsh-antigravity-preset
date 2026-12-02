/**
 * Opt-in `.agents/worktrees/<worker>` git worktree isolation for Swarm workers.
 *
 * Aligns with Antigravity `/swarm` default (`workspace: 'inherit'`), creating
 * git worktrees only when explicitly requested (`workspace: 'share' | 'branch'`)
 * or when `defaultWorktree` is enabled in Swarm config.
 * @module dsh-antigravity-preset/swarm-worktree
 */

import { execFile } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const WORKER_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,23}$/;

/**
 * Validate a Swarm worker roster name against Antigravity naming rules.
 * Rejects reserved names (`all`, `coordinator`, `coordinator-*`).
 * @param name - candidate worker name.
 * @returns validated trimmed worker name.
 */
export function validateWorkerName(name) {
  const normalized = typeof name === 'string' ? name.trim() : '';
  if (!normalized || !WORKER_NAME_RE.test(normalized)) {
    throw new Error(
      `Invalid worker name "${String(name ?? '')}". Expected 1-24 chars matching [a-z0-9_-], starting with [a-z0-9].`,
    );
  }
  if (normalized === 'all' || normalized === 'coordinator' || normalized.startsWith('coordinator-')) {
    throw new Error(`Worker name "${normalized}" is reserved.`);
  }
  return normalized;
}

function normalizeForContainment(targetPath) {
  const resolved = resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isContainedWorktreePath(repoRoot, worktreePath) {
  const base = normalizeForContainment(join(resolve(repoRoot), '.agents', 'worktrees')) + sep;
  const candidate = normalizeForContainment(worktreePath);
  return candidate.startsWith(base);
}

/**
 * Locate the enclosing git repository root for `cwd`, or `null` when absent.
 * @param cwd - working directory to inspect.
 * @returns resolved repository root path or `null`.
 */
export async function findGitRepoRoot(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) return null;
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      windowsHide: true,
    });
    const trimmed = stdout.trim();
    return trimmed ? resolve(trimmed) : null;
  } catch {
    return null;
  }
}

/**
 * Create an isolated git worktree under `<repoRoot>/.agents/worktrees/<workerName>`.
 * @param options - `{ cwd, workerName, mode }`.
 * @returns `{ repoRoot, worktreePath, branch }`.
 */
export async function createWorkerWorktree({ cwd, workerName, mode = 'share' }) {
  const validName = validateWorkerName(workerName);
  if (mode !== 'share' && mode !== 'branch') {
    throw new Error(`Worktree creation only applies to "share" or "branch" workspace modes (got "${mode}").`);
  }
  const repoRoot = await findGitRepoRoot(cwd);
  if (!repoRoot) {
    throw new Error(
      `Workspace mode "${mode}" requires a git repository. Omit workspace (defaults to "inherit") for non-git directories.`,
    );
  }

  const worktreesDir = join(repoRoot, '.agents', 'worktrees');
  const worktreePath = resolve(worktreesDir, validName);
  if (!isContainedWorktreePath(repoRoot, worktreePath)) {
    throw new Error(`Refused to create worktree outside ${worktreesDir}`);
  }

  await mkdir(worktreesDir, { recursive: true });
  const branch = `swarm/${validName}-${Date.now().toString(36)}`;
  await execFileAsync('git', ['worktree', 'add', '-b', branch, worktreePath, 'HEAD'], {
    cwd: repoRoot,
    windowsHide: true,
  });

  return { repoRoot, worktreePath, branch };
}

/**
 * Safely remove a Swarm worker's `.agents/worktrees/<worker>` directory and prune git state.
 * Uses lowercase `git branch -d` so unmerged work is never forcefully destroyed.
 * @param options - `{ repoRoot?, worktreePath, branch?, force? }`.
 * @returns `{ removed: boolean, error?: string }`.
 */
export async function removeWorkerWorktree({ repoRoot, worktreePath, branch, force = true }) {
  if (!worktreePath) return { removed: true };
  const resolvedWorktree = resolve(worktreePath);
  const effectiveRoot = repoRoot
    ? resolve(repoRoot)
    : await findGitRepoRoot(dirname(dirname(dirname(resolvedWorktree))));

  if (!effectiveRoot || !isContainedWorktreePath(effectiveRoot, resolvedWorktree)) {
    return {
      removed: false,
      error: `Refused to remove path outside .agents/worktrees: ${resolvedWorktree}`,
    };
  }

  try {
    const args = force ? ['worktree', 'remove', '--force', resolvedWorktree] : ['worktree', 'remove', resolvedWorktree];
    await execFileAsync('git', args, { cwd: effectiveRoot, windowsHide: true });
  } catch {
    try {
      await rm(resolvedWorktree, { recursive: true, force: true });
      await execFileAsync('git', ['worktree', 'prune'], { cwd: effectiveRoot, windowsHide: true });
    } catch (error) {
      return { removed: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  if (typeof branch === 'string' && branch.trim()) {
    try {
      await execFileAsync('git', ['branch', '-d', branch.trim()], {
        cwd: effectiveRoot,
        windowsHide: true,
      });
    } catch {
      // Preserve branch when commits remain unmerged.
    }
  }

  return { removed: true };
}
