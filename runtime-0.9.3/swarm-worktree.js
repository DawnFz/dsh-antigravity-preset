/**
 * Opt-in `.agents/worktrees/<worker>` git worktree isolation for Swarm workers.
 *
 * Aligns with Antigravity `/swarm` default (`workspace: 'inherit'`), creating
 * git worktrees only when explicitly requested (`workspace: 'worktree' | 'share' | 'branch'`)
 * or when `defaultWorktree` is enabled in Swarm config.
 * @module dsh-antigravity-preset/swarm-worktree
 */

import { execFile } from 'node:child_process';
import { access, mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const WORKER_NAME_RE = /^[a-z][a-z0-9-]{0,23}$/;

/**
 * Validate a Swarm worker roster name against DSH `isAgentName` and Antigravity rules.
 * Rejects reserved names (`all`, `lead`, `coordinator`, `coordinator-*`).
 * @param name - candidate worker name.
 * @returns validated trimmed worker name.
 */
export function validateWorkerName(name) {
  const normalized = typeof name === 'string' ? name.trim() : '';
  if (!normalized || !WORKER_NAME_RE.test(normalized)) {
    throw new Error(
      `Invalid worker name "${String(name ?? '')}". Expected 1-24 chars matching [a-z0-9-], starting with [a-z].`,
    );
  }
  if (
    normalized === 'all'
    || normalized === 'lead'
    || normalized === 'coordinator'
    || normalized.startsWith('coordinator-')
  ) {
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
 * Inspect `worktreePath` for uncommitted changes via `git status --porcelain`.
 * Returns `null` when the path no longer exists, otherwise an array of dirty status lines.
 * @param worktreePath - directory path of the worker git worktree.
 * @returns dirty status lines or `null` if directory does not exist.
 */
export async function getWorktreeDirtyFiles(worktreePath) {
  if (typeof worktreePath !== 'string' || !worktreePath.trim()) return null;
  const resolved = resolve(worktreePath);
  try {
    await access(resolved);
  } catch {
    return null;
  }
  const { stdout } = await execFileAsync('git', ['status', '--porcelain'], {
    cwd: resolved,
    windowsHide: true,
  });
  return stdout
    .split(/\r?\n/)
    .filter((line) => line.length > 0);
}

async function getCurrentBranchName(repoRoot) {
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: repoRoot,
      windowsHide: true,
    });
    const trimmed = stdout.trim();
    return trimmed || 'HEAD';
  } catch {
    return 'HEAD';
  }
}

/**
 * Count commits on `branch` that have not yet been merged into the root repository `HEAD`.
 * Returns `0` when the branch is absent, already merged, or outside containment.
 * @param options - `{ repoRoot?, worktreePath?, branch }`.
 * @returns number of commits ahead of root `HEAD`.
 */
export async function getWorktreeAheadCommits({ repoRoot, worktreePath, branch }) {
  const targetBranch = typeof branch === 'string' ? branch.trim() : '';
  if (!targetBranch) return 0;
  const resolvedWorktree = worktreePath ? resolve(worktreePath) : null;
  const effectiveRoot = repoRoot
    ? resolve(repoRoot)
    : (resolvedWorktree ? await findGitRepoRoot(dirname(dirname(dirname(resolvedWorktree)))) : null);
  if (!effectiveRoot || (resolvedWorktree && !isContainedWorktreePath(effectiveRoot, resolvedWorktree))) {
    return 0;
  }
  try {
    const { stdout } = await execFileAsync('git', ['rev-list', '--count', `HEAD..${targetBranch}`], {
      cwd: effectiveRoot,
      windowsHide: true,
    });
    return Number.parseInt(stdout.trim(), 10) || 0;
  } catch {
    return 0;
  }
}

/**
 * Create an isolated git worktree under `<repoRoot>/.agents/worktrees/<workerName>`.
 * @param options - `{ cwd, workerName, mode, assertCurrent? }`.
 * @returns `{ repoRoot, worktreePath, branch }`.
 */
export async function createWorkerWorktree({ cwd, workerName, mode = 'worktree', assertCurrent }) {
  const validName = validateWorkerName(workerName);
  if (mode !== 'worktree' && mode !== 'share' && mode !== 'branch') {
    throw new Error(`Worktree creation only applies to "worktree", "share", or "branch" workspace modes (got "${mode}").`);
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

  assertCurrent?.();
  await mkdir(worktreesDir, { recursive: true });
  assertCurrent?.();
  const branch = `swarm/${validName}-${Date.now().toString(36)}`;
  await execFileAsync('git', ['worktree', 'add', '-b', branch, worktreePath, 'HEAD'], {
    cwd: repoRoot,
    windowsHide: true,
  });

  return { repoRoot, worktreePath, branch };
}

/**
 * Safely remove a Swarm worker's `.agents/worktrees/<worker>` directory and prune git state.
 * Defaults to `force = false` so uncommitted or unmerged worktree changes are never destroyed without explicit opt-in.
 * Uses lowercase `git branch -d` so unmerged commits stay preserved on the branch.
 * @param options - `{ repoRoot?, worktreePath, branch?, force?, assertCurrent? }`.
 * @returns `{ removed: boolean, dirty?: boolean, files?: string[], unmerged?: boolean, aheadCommits?: number, branch?: string, error?: string }`.
 */
export async function removeWorkerWorktree({ repoRoot, worktreePath, branch, force = false, assertCurrent }) {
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

  if (!force) {
    let dirtyFiles = null;
    try {
      dirtyFiles = await getWorktreeDirtyFiles(resolvedWorktree);
    } catch (error) {
      return { removed: false, error: error instanceof Error ? error.message : String(error) };
    }
    if (Array.isArray(dirtyFiles) && dirtyFiles.length > 0) {
      return {
        removed: false,
        dirty: true,
        files: dirtyFiles,
        error: `Worktree "${resolvedWorktree}" has ${dirtyFiles.length} uncommitted change(s). Commit and land changes first or pass force=true to discard.`,
      };
    }
    const aheadCommits = await getWorktreeAheadCommits({
      repoRoot: effectiveRoot,
      worktreePath: resolvedWorktree,
      branch,
    });
    if (aheadCommits > 0) {
      return {
        removed: false,
        unmerged: true,
        aheadCommits,
        branch: branch.trim(),
        error: `Worktree "${resolvedWorktree}" has ${aheadCommits} unmerged commit(s) on "${branch.trim()}" ahead of HEAD. Run swarm(action="land") first or pass force=true to discard.`,
      };
    }
    assertCurrent?.();
    try {
      if (dirtyFiles === null) {
        await execFileAsync('git', ['worktree', 'prune'], { cwd: effectiveRoot, windowsHide: true });
      } else {
        await execFileAsync('git', ['worktree', 'remove', resolvedWorktree], { cwd: effectiveRoot, windowsHide: true });
      }
    } catch (error) {
      return { removed: false, error: error instanceof Error ? error.message : String(error) };
    }
  } else {
    assertCurrent?.();
    try {
      await execFileAsync('git', ['worktree', 'remove', '--force', resolvedWorktree], { cwd: effectiveRoot, windowsHide: true });
    } catch {
      assertCurrent?.();
      try {
        await rm(resolvedWorktree, { recursive: true, force: true });
        await execFileAsync('git', ['worktree', 'prune'], { cwd: effectiveRoot, windowsHide: true });
      } catch (error) {
        return { removed: false, error: error instanceof Error ? error.message : String(error) };
      }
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

/**
 * Verify cleanliness and merge a Swarm worker's committed worktree branch into the root repository.
 * Aborts cleanly without leaving conflict markers if merge fails.
 * @param options - `{ repoRoot?, worktreePath?, branch, strategy?, assertCurrent? }`.
 * @returns `{ landed: boolean, commits?: number, branch?: string, targetBranch?: string, strategy?: string, dirty?: boolean, rootDirty?: boolean, conflict?: boolean, files?: string[], error?: string }`.
 */
export async function landWorkerWorktree({ repoRoot, worktreePath, branch, strategy = 'auto', assertCurrent }) {
  const targetBranch = typeof branch === 'string' ? branch.trim() : '';
  if (!targetBranch) {
    return { landed: false, error: 'Worker does not have a worktree branch to land.' };
  }
  if (!['auto', 'ff-only', 'no-ff'].includes(strategy)) {
    return { landed: false, error: `Unsupported land strategy "${strategy}". Expected auto, ff-only, or no-ff.` };
  }

  const resolvedWorktree = worktreePath ? resolve(worktreePath) : null;
  const effectiveRoot = repoRoot
    ? resolve(repoRoot)
    : (resolvedWorktree ? await findGitRepoRoot(dirname(dirname(dirname(resolvedWorktree)))) : null);
  if (!effectiveRoot || (resolvedWorktree && !isContainedWorktreePath(effectiveRoot, resolvedWorktree))) {
    return { landed: false, error: 'Could not verify a contained git repository root for landing.' };
  }

  if (resolvedWorktree) {
    const workerDirty = await getWorktreeDirtyFiles(resolvedWorktree);
    if (Array.isArray(workerDirty) && workerDirty.length > 0) {
      return {
        landed: false,
        dirty: true,
        files: workerDirty,
        error: `Worker worktree has ${workerDirty.length} uncommitted file(s). Commit changes in "${resolvedWorktree}" before landing.`,
      };
    }
  }

  const { stdout: rootStatus } = await execFileAsync('git', ['status', '--porcelain'], {
    cwd: effectiveRoot,
    windowsHide: true,
  });
  const rootDirty = rootStatus
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .filter((line) => {
      const rel = line.slice(3).replace(/^"/, '');
      return !rel.startsWith('.agents/') && !rel.startsWith('.agents\\') && rel !== '.agents';
    });
  if (rootDirty.length > 0) {
    return {
      landed: false,
      rootDirty: true,
      files: rootDirty,
      error: `Root repository has ${rootDirty.length} uncommitted change(s). Clean or commit root changes before landing "${targetBranch}".`,
    };
  }

  const targetHead = await getCurrentBranchName(effectiveRoot);
  const { stdout: aheadOut } = await execFileAsync('git', ['rev-list', '--count', `HEAD..${targetBranch}`], {
    cwd: effectiveRoot,
    windowsHide: true,
  });
  const commits = Number.parseInt(aheadOut.trim(), 10) || 0;
  if (commits === 0) {
    return {
      landed: true,
      commits: 0,
      branch: targetBranch,
      targetBranch: targetHead,
      strategy: 'noop',
    };
  }

  const mergeArgs = strategy === 'ff-only'
    ? ['merge', '--ff-only', targetBranch]
    : strategy === 'no-ff'
      ? ['merge', '--no-ff', '--no-edit', targetBranch]
      : ['merge', '--no-edit', targetBranch];

  assertCurrent?.();
  try {
    await execFileAsync('git', mergeArgs, {
      cwd: effectiveRoot,
      windowsHide: true,
    });
    return {
      landed: true,
      commits,
      branch: targetBranch,
      targetBranch: targetHead,
      strategy,
    };
  } catch (error) {
    await execFileAsync('git', ['merge', '--abort'], { cwd: effectiveRoot, windowsHide: true }).catch(() => {});
    const message = error instanceof Error ? error.message : String(error);
    return {
      landed: false,
      conflict: true,
      branch: targetBranch,
      error: `Failed to merge "${targetBranch}" (${strategy}): ${message}`,
    };
  }
}
