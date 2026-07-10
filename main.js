const { app, BrowserWindow, ipcMain, dialog, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const simpleGit = require('simple-git');

// ─────────────────────────────────────────────
// Window management
// ─────────────────────────────────────────────
let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0d1117',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    icon: path.join(__dirname, 'assets', 'icon.png'),
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

/** Recursively find all directories containing a .git folder (max depth) */
function findGitRepos(rootDir, maxDepth = 4, currentDepth = 0) {
  const results = [];
  if (currentDepth > maxDepth) return results;

  let entries;
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return results;
  }

  const hasGit = entries.some(e => e.isDirectory() && e.name === '.git');
  if (hasGit) {
    results.push(rootDir);
    return results; // don't recurse into nested repos
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    results.push(...findGitRepos(path.join(rootDir, entry.name), maxDepth, currentDepth + 1));
  }

  return results;
}

/** Determine a readable status label and colour category */
function classifyStatus(status) {
  const { ahead, behind, conflicted, modified, not_added, created, deleted, renamed } = status;
  const changes = modified.length + not_added.length + created.length + deleted.length + renamed.length + conflicted.length;

  if (conflicted.length > 0) return { label: 'Conflicts', category: 'conflict' };
  if (changes === 0 && ahead === 0 && behind === 0) return { label: 'Clean', category: 'clean' };
  if (changes > 0 && ahead > 0) return { label: `${changes} changes · ${ahead} ahead`, category: 'changes' };
  if (changes > 0) return { label: `${changes} changes`, category: 'changes' };
  if (ahead > 0 && behind > 0) return { label: `${ahead} ahead · ${behind} behind`, category: 'diverged' };
  if (ahead > 0) return { label: `${ahead} ahead`, category: 'ahead' };
  if (behind > 0) return { label: `${behind} behind`, category: 'behind' };
  return { label: 'Clean', category: 'clean' };
}

// ─────────────────────────────────────────────
// IPC Handlers
// ─────────────────────────────────────────────

/** Open native folder picker */
ipcMain.handle('dialog:openDirectory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select project directory or workspace',
  });
  return result.canceled ? null : result.filePaths[0];
});

/** Scan directory for git repos and gather status */
ipcMain.handle('git:scanDirectory', async (_, rootDir) => {
  const repoPaths = findGitRepos(rootDir);
  const repos = [];

  for (const repoPath of repoPaths) {
    try {
      const git = simpleGit(repoPath);
      const [status, log, remotes] = await Promise.all([
        git.status(),
        git.log(['--oneline', '-10']).catch(() => ({ all: [] })),
        git.getRemotes(true).catch(() => []),
      ]);

      let branch = status.current || 'unknown';
      const { label, category } = classifyStatus(status);

      // Diff summary: list of changed files with status letter
      const changedFiles = [
        ...status.modified.map(f => ({ path: f, state: 'M' })),
        ...status.created.map(f => ({ path: f, state: 'A' })),
        ...status.not_added.map(f => ({ path: f, state: '?' })),
        ...status.deleted.map(f => ({ path: f, state: 'D' })),
        ...status.renamed.map(f => ({ path: f.to || f, state: 'R' })),
        ...status.conflicted.map(f => ({ path: f, state: 'C' })),
      ];

      const hasRemote = remotes.length > 0;
      const remoteName = hasRemote ? (remotes.find(r => r.name === 'origin') || remotes[0]).name : null;

      repos.push({
        path: repoPath,
        name: path.basename(repoPath),
        branch,
        status: label,
        category,
        ahead: status.ahead,
        behind: status.behind,
        changedFiles,
        recentCommits: log.all || [],
        hasRemote,
        remoteName,
        hasChanges: category !== 'clean',
      });
    } catch (err) {
      repos.push({
        path: repoPath,
        name: path.basename(repoPath),
        branch: '?',
        status: 'Error',
        category: 'error',
        ahead: 0,
        behind: 0,
        changedFiles: [],
        recentCommits: [],
        hasRemote: false,
        remoteName: null,
        hasChanges: false,
        error: err.message,
      });
    }
  }

  return repos;
});

/** Get full diff for a single file */
ipcMain.handle('git:fileDiff', async (_, repoPath, filePath) => {
  try {
    const git = simpleGit(repoPath);
    const diff = await git.diff([filePath]).catch(() => '');
    const diffStaged = await git.diff(['--cached', filePath]).catch(() => '');
    return diff || diffStaged || '(new/untracked file)';
  } catch (err) {
    return `Error: ${err.message}`;
  }
});

/** Pre-push pull: pull with rebase for a single repo */
ipcMain.handle('git:pullRebase', async (_, repoPath) => {
  try {
    const git = simpleGit(repoPath);
    const result = await git.pull(['--rebase', '--autostash']);
    return { success: true, summary: result.summary || 'Pulled successfully', result };
  } catch (err) {
    // Detect conflict
    const isConflict = err.message.includes('CONFLICT') || err.message.includes('conflict');
    return { success: false, conflict: isConflict, error: err.message };
  }
});

/** Stage all, commit and push a repo */
ipcMain.handle('git:commitAndPush', async (_, repoPath, message, remoteName, branch, doPull) => {
  const git = simpleGit(repoPath);
  const log = [];

  try {
    // 1. Pre-push pull
    if (doPull) {
      try {
        log.push('Pulling with rebase...');
        const pullResult = await git.pull(['--rebase', '--autostash']);
        log.push(`Pull OK — ${pullResult.summary?.changes ?? 0} changes`);
      } catch (pullErr) {
        const isConflict = pullErr.message.includes('CONFLICT') || pullErr.message.includes('conflict');
        if (isConflict) {
          return { success: false, conflict: true, log, error: 'Merge conflict after pull. Resolve manually.' };
        }
        // Non-conflict pull error — try to continue (might be no upstream yet)
        log.push(`Pull warning: ${pullErr.message}`);
      }
    }

    // 2. Stage all changes
    log.push('Staging all changes...');
    await git.add('.');
    log.push('All changes staged.');

    // 3. Commit
    const commitMessage = message?.trim() || 'Committed by AutoPusher';
    log.push(`Committing: "${commitMessage}"`);
    const commitResult = await git.commit(commitMessage);
    if (commitResult.summary.changes === 0 && commitResult.summary.insertions === 0 && commitResult.summary.deletions === 0) {
      log.push('Nothing new to commit (already staged?).');
    } else {
      log.push(`Committed ${commitResult.summary.changes} changes.`);
    }

    // 4. Push
    log.push(`Pushing to ${remoteName || 'origin'}/${branch}...`);
    await git.push(remoteName || 'origin', branch);
    log.push('Push successful! ✓');

    return { success: true, log };
  } catch (err) {
    log.push(`Error: ${err.message}`);
    return { success: false, log, error: err.message };
  }
});

/** Core push function — used by pushMany */
async function commitAndPushRepo(task, onProgress) {
  const git = simpleGit(task.repoPath);
  const log = [];
  let success = false;
  let conflict = false;
  let error = null;

  onProgress({ repoPath: task.repoPath, status: 'running', log: [] });

  try {
    if (task.doPull) {
      try {
        log.push('↓ Pulling (rebase)...');
        onProgress({ repoPath: task.repoPath, status: 'running', log: [...log] });
        await git.pull(['--rebase', '--autostash']);
        log.push('Pull OK');
      } catch (pullErr) {
        if (pullErr.message.includes('CONFLICT') || pullErr.message.includes('conflict')) {
          conflict = true;
          error = 'Merge conflict — resolve manually.';
          throw new Error(error);
        }
        log.push(`Pull warning: ${pullErr.message}`);
      }
    }

    log.push('↑ Staging all changes...');
    onProgress({ repoPath: task.repoPath, status: 'running', log: [...log] });
    await git.add('.');

    const msg = (task.message || '').trim() || 'Committed by AutoPusher';
    log.push(`✎ Committing: "${msg}"`);
    onProgress({ repoPath: task.repoPath, status: 'running', log: [...log] });
    await git.commit(msg);

    const remote = task.remoteName || 'origin';
    log.push(`→ Pushing to ${remote}/${task.branch}...`);
    onProgress({ repoPath: task.repoPath, status: 'running', log: [...log] });
    await git.push(remote, task.branch);

    log.push('✓ Done!');
    success = true;
  } catch (err) {
    error = error || err.message;
    log.push(`✗ ${error}`);
  }

  return { success, conflict, error, log };
}

/** Push multiple repos in sequence */
ipcMain.handle('git:pushMany', async (_, tasks) => {
  // tasks: Array<{ repoPath, message, remoteName, branch, doPull }>
  const results = {};

  for (const task of tasks) {
    const result = await commitAndPushRepo(task, (progressData) => {
      mainWindow.webContents.send('push:progress', progressData);
    });

    results[task.repoPath] = result;
    mainWindow.webContents.send('push:progress', {
      repoPath: task.repoPath,
      status: result.success ? 'success' : (result.conflict ? 'conflict' : 'error'),
      log: result.log,
      error: result.error,
    });
  }

  // Show system notification
  const successCount = Object.values(results).filter(r => r.success).length;
  const failCount = tasks.length - successCount;

  if (Notification.isSupported()) {
    new Notification({
      title: 'AutoPusher',
      body: failCount === 0
        ? `✓ ${successCount} repo${successCount !== 1 ? 's' : ''} pushed successfully!`
        : `${successCount} pushed, ${failCount} failed.`,
    }).show();
  }

  return results;
});

/** Open a folder in the OS file explorer */
ipcMain.handle('shell:openPath', async (_, filePath) => {
  await shell.openPath(filePath);
});

/** Window controls */
ipcMain.on('window:minimize', () => mainWindow.minimize());
ipcMain.on('window:maximize', () => {
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window:close', () => mainWindow.close());

// ─────────────────────────────────────────────
// Push history persistence
// ─────────────────────────────────────────────
const HISTORY_PATH = path.join(app.getPath('userData'), 'push_history.json');

function loadHistory() {
  try {
    return JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8'));
  } catch {
    return [];
  }
}

function saveHistory(history) {
  fs.writeFileSync(HISTORY_PATH, JSON.stringify(history, null, 2), 'utf8');
}

ipcMain.handle('history:load', () => loadHistory());

ipcMain.handle('history:append', (_, entries) => {
  const history = loadHistory();
  history.unshift(...entries);
  const trimmed = history.slice(0, 200); // keep last 200
  saveHistory(trimmed);
  return trimmed;
});
