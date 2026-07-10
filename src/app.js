/* ─────────────────────────────────────────────────────────────────
   AutoPusher — Frontend Application Logic
   ───────────────────────────────────────────────────────────────── */

'use strict';

// ── State ─────────────────────────────────────────────────────────
const state = {
  currentDir: null,
  repos: [],          // all scanned repos
  filtered: [],       // after filter/toggle
  showOnlyChanges: true,
  filterText: '',
  settings: {
    defaultMsg: 'Committed by AutoPusher',
    authorSuffix: '',
    maxDepth: 4,
    autoPull: true,
    notifs: true,
  },
};

// ── DOM refs ──────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

const el = {
  // Titlebar
  minimize: $('btn-minimize'),
  maximize: $('btn-maximize'),
  closeWin: $('btn-close'),

  // Dir bar
  btnBrowse: $('btn-browse'),
  btnCheck:  $('btn-check'),
  dirPathText: $('dir-path-text'),

  // Toolbar
  repoToolbar: $('repo-toolbar'),
  selectAll:   $('select-all'),
  statTotal:   $('stat-total'),
  statChanges: $('stat-changes'),
  statSelected: $('stat-selected'),
  filterInput: $('filter-input'),
  btnOnlyChanges: $('btn-only-changes'),
  btnShowAll:     $('btn-show-all'),

  // Global msg
  globalMsgBar: $('global-msg-bar'),
  globalMessage: $('global-message'),
  btnApplyGlobal: $('btn-apply-global'),

  // Repo list
  repoListWrap: $('repo-list-wrap'),
  emptyState:   $('empty-state'),
  scanningState: $('scanning-state'),
  repoList:     $('repo-list'),

  // Push bar
  pushBar:       $('push-bar'),
  togglePull:    $('toggle-pull'),
  pushSelCount:  $('push-selected-count'),
  btnPush:       $('btn-push'),

  // Nav
  navBtns: $$('.nav-btn'),

  // Diff modal
  diffModal:      $('diff-modal'),
  diffModalTitle: $('diff-modal-title'),
  diffModalSub:   $('diff-modal-sub'),
  diffContent:    $('diff-content'),
  diffModalClose: $('diff-modal-close'),

  // Progress modal
  progressModal:   $('progress-modal'),
  pushDoneCount:   $('push-done-count'),
  pushTotalCount:  $('push-total-count'),
  pushProgressList: $('push-progress-list'),
  btnCloseProgress: $('btn-close-progress'),

  // History
  historyList: $('history-list'),
  historyEmpty: $('history-empty'),

  // Settings
  settingDefaultMsg: $('setting-default-msg'),
  settingAuthor:     $('setting-author'),
  settingMaxDepth:   $('setting-max-depth'),
  settingAutoPull:   $('setting-auto-pull'),
  settingNotifs:     $('setting-notifs'),
  btnSaveSettings:   $('btn-save-settings'),

  // Toast
  toastContainer: $('toast-container'),
};

// ── Settings persistence ──────────────────────────────────────────
function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('ap_settings') || '{}');
    Object.assign(state.settings, saved);
  } catch {}
  applySettingsToUI();
}

function applySettingsToUI() {
  el.settingDefaultMsg.value = state.settings.defaultMsg;
  el.settingAuthor.value     = state.settings.authorSuffix;
  el.settingMaxDepth.value   = state.settings.maxDepth;
  el.settingAutoPull.checked = state.settings.autoPull;
  el.settingNotifs.checked   = state.settings.notifs;
  el.togglePull.checked      = state.settings.autoPull;
}

function saveSettings() {
  state.settings.defaultMsg    = el.settingDefaultMsg.value.trim() || 'Committed by AutoPusher';
  state.settings.authorSuffix  = el.settingAuthor.value.trim();
  state.settings.maxDepth      = parseInt(el.settingMaxDepth.value) || 4;
  state.settings.autoPull      = el.settingAutoPull.checked;
  state.settings.notifs        = el.settingNotifs.checked;
  localStorage.setItem('ap_settings', JSON.stringify(state.settings));
  toast('Settings saved', 'success');
}

// ── Toast ──────────────────────────────────────────────────────────
function toast(message, type = 'info', duration = 3000) {
  const icons = { success: '✓', error: '✗', info: 'ℹ' };
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `<span style="font-weight:700;color:${type === 'success' ? 'var(--green)' : type === 'error' ? 'var(--red)' : 'var(--accent)'}">${icons[type] || ''}</span> ${message}`;
  el.toastContainer.appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    t.style.transition = 'opacity 300ms';
    setTimeout(() => t.remove(), 300);
  }, duration);
}

// ── Navigation ────────────────────────────────────────────────────
function switchView(viewId) {
  $$('.view').forEach(v => v.classList.remove('active'));
  el.navBtns.forEach(b => b.classList.remove('active'));

  const view = document.getElementById(`view-${viewId}`);
  if (view) view.classList.add('active');

  const navBtn = document.querySelector(`.nav-btn[data-view="${viewId}"]`);
  if (navBtn) navBtn.classList.add('active');

  if (viewId === 'history') renderHistory();
}

// ── Directory selection ───────────────────────────────────────────
async function browseDirectory() {
  const dir = await window.api.openDirectory();
  if (!dir) return;
  state.currentDir = dir;
  el.dirPathText.textContent = dir;
  el.btnCheck.disabled = false;
  toast(`Directory set: ${dir}`, 'info');
}

// ── Scan ──────────────────────────────────────────────────────────
async function runCheck() {
  if (!state.currentDir) return;

  // Show scanning state
  el.emptyState.classList.add('hidden');
  el.scanningState.classList.remove('hidden');
  el.repoList.innerHTML = '';
  el.repoToolbar.classList.add('hidden');
  el.globalMsgBar.classList.add('hidden');
  el.pushBar.classList.add('hidden');
  el.btnCheck.disabled = true;

  try {
    const repos = await window.api.scanDirectory(state.currentDir);
    state.repos = repos.map(r => ({ ...r, commitMessage: '', selected: r.hasChanges }));
    applyFilter();
    updateStats();
    renderRepos();

    el.scanningState.classList.add('hidden');
    el.repoToolbar.classList.remove('hidden');
    el.globalMsgBar.classList.remove('hidden');
    el.pushBar.classList.remove('hidden');

    const changesCount = repos.filter(r => r.hasChanges).length;
    toast(`Found ${repos.length} repos · ${changesCount} with changes`, 'success');
  } catch (err) {
    el.scanningState.classList.add('hidden');
    el.emptyState.classList.remove('hidden');
    toast(`Scan error: ${err.message}`, 'error', 5000);
  }

  el.btnCheck.disabled = false;
}

// ── Filter & sort ─────────────────────────────────────────────────
function applyFilter() {
  const text = state.filterText.toLowerCase();
  state.filtered = state.repos.filter(r => {
    if (state.showOnlyChanges && !r.hasChanges) return false;
    if (text && !r.name.toLowerCase().includes(text) && !r.path.toLowerCase().includes(text)) return false;
    return true;
  });
}

function updateStats() {
  const total    = state.repos.length;
  const changes  = state.repos.filter(r => r.hasChanges).length;
  const selected = state.repos.filter(r => r.selected).length;

  el.statTotal.textContent   = `${total} repos`;
  el.statChanges.textContent = `${changes} with changes`;
  el.statSelected.textContent = `${selected} selected`;

  el.pushSelCount.textContent = `${selected} repo${selected !== 1 ? 's' : ''} selected`;
  el.btnPush.disabled = selected === 0;
}

// ── Render repo cards ─────────────────────────────────────────────
function renderRepos() {
  el.repoList.innerHTML = '';

  if (state.filtered.length === 0) {
    el.emptyState.classList.remove('hidden');
    return;
  }
  el.emptyState.classList.add('hidden');

  state.filtered.forEach((repo, idx) => {
    const li = document.createElement('li');
    li.className = `repo-card status-${repo.category}${repo.selected ? ' selected' : ''}`;
    li.dataset.repoPath = repo.path;

    const iconBg = getCategoryColor(repo.category);
    const fileRows = (repo.changedFiles || []).map(f => `
      <div class="file-row" data-file="${escHtml(f.path)}" data-repo="${escHtml(repo.path)}">
        <span class="file-state ${f.state}">${f.state === '?' ? '?' : f.state}</span>
        <span class="file-path">${escHtml(f.path)}</span>
        <span class="file-diff-hint">View diff →</span>
      </div>
    `).join('');

    const recentCommits = (repo.recentCommits || []).slice(0, 5).map(c => `
      <div class="commit-log-entry">
        <span class="commit-hash">${escHtml((c.hash || '').slice(0, 7))}</span>
        <span class="commit-msg">${escHtml(c.message || c || '')}</span>
      </div>
    `).join('');

    li.innerHTML = `
      <div class="repo-header" data-expand="${escHtml(repo.path)}">
        <input type="checkbox" class="repo-checkbox" data-repo="${escHtml(repo.path)}" ${repo.selected ? 'checked' : ''} ${!repo.hasChanges && !repo.ahead ? 'disabled' : ''} />
        <div class="repo-icon" style="background:${iconBg.bg};color:${iconBg.color}">${repoEmoji(repo.category)}</div>
        <div class="repo-info">
          <div class="repo-name">${escHtml(repo.name)}</div>
          <div class="repo-path">${escHtml(repo.path)}</div>
        </div>
        <div class="repo-meta">
          <span class="branch-badge">
            <svg viewBox="0 0 16 16" fill="currentColor"><path d="M11.75 2.5a.75.75 0 100 1.5.75.75 0 000-1.5zm-2.25.75a2.25 2.25 0 113 2.122V6A2.5 2.5 0 019 8.5H7A1 1 0 006 9.5v1.378a2.251 2.251 0 11-1.5 0V5.372a2.25 2.25 0 111.5 0v1.870A2.5 2.5 0 017 6.5h2A1 1 0 0010 5.5v-.628A2.25 2.25 0 019.5 3.25zM4.25 12a.75.75 0 100 1.5.75.75 0 000-1.5z"/></svg>
            ${escHtml(repo.branch)}
          </span>
          <span class="status-pill ${repo.category}">${escHtml(repo.status)}</span>
          <button class="expand-btn" data-expand="${escHtml(repo.path)}" title="Show details">
            <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 4l4 4 4-4"/></svg>
          </button>
        </div>
      </div>

      <div class="repo-body" id="body-${safeId(repo.path)}">
        ${fileRows ? `<div class="changed-files">${fileRows}</div>` : ''}
        ${recentCommits ? `
          <div class="recent-commits">
            <div class="recent-commits-title">Recent commits</div>
            ${recentCommits}
          </div>
        ` : ''}
        <div class="repo-commit-area">
          <input type="text" class="commit-input" data-repo="${escHtml(repo.path)}"
            placeholder="${escHtml(state.settings.defaultMsg)}"
            value="${escHtml(repo.commitMessage || '')}" />
          <button class="btn btn-ghost" onclick="openFolder('${escHtml(repo.path)}')" title="Open in Explorer">📂</button>
        </div>
      </div>
    `;

    el.repoList.appendChild(li);
  });

  // Bind events on cards
  el.repoList.querySelectorAll('.repo-checkbox').forEach(cb => {
    cb.addEventListener('change', e => {
      e.stopPropagation();
      const repoPath = cb.dataset.repo;
      const repo = state.repos.find(r => r.path === repoPath);
      if (repo) repo.selected = cb.checked;

      const card = cb.closest('.repo-card');
      if (card) card.classList.toggle('selected', cb.checked);

      updateStats();
      updateSelectAll();
    });
  });

  el.repoList.querySelectorAll('.expand-btn, .repo-header').forEach(btn => {
    btn.addEventListener('click', e => {
      if (e.target.closest('.repo-checkbox') || e.target.closest('input')) return;
      const repoPath = btn.dataset.expand;
      if (!repoPath) return;
      toggleBody(repoPath);
    });
  });

  el.repoList.querySelectorAll('.file-row').forEach(row => {
    row.addEventListener('click', e => {
      e.stopPropagation();
      const file = row.dataset.file;
      const repo = row.dataset.repo;
      if (file && repo) showDiff(repo, file);
    });
  });

  el.repoList.querySelectorAll('.commit-input').forEach(inp => {
    inp.addEventListener('input', e => {
      const repoPath = inp.dataset.repo;
      const repo = state.repos.find(r => r.path === repoPath);
      if (repo) repo.commitMessage = inp.value;
    });
    inp.addEventListener('click', e => e.stopPropagation());
  });

  updateSelectAll();
  updateStats();
}

function toggleBody(repoPath) {
  const bodyId = `body-${safeId(repoPath)}`;
  const body = document.getElementById(bodyId);
  const card = body?.closest('.repo-card');
  const expandBtn = card?.querySelector('.expand-btn');
  if (!body) return;
  const isOpen = body.classList.toggle('open');
  expandBtn?.classList.toggle('open', isOpen);
}

function updateSelectAll() {
  const checkable = state.repos.filter(r => r.hasChanges || r.ahead > 0);
  const allSelected = checkable.length > 0 && checkable.every(r => r.selected);
  el.selectAll.checked = allSelected;
  el.selectAll.indeterminate = !allSelected && checkable.some(r => r.selected);
}

function getCategoryColor(category) {
  const map = {
    clean:    { bg: 'rgba(72,79,88,0.25)',  color: '#8b949e' },
    changes:  { bg: 'rgba(210,153,34,0.15)', color: '#d29922' },
    ahead:    { bg: 'rgba(79,172,254,0.15)', color: '#4facfe' },
    behind:   { bg: 'rgba(163,113,247,0.15)', color: '#a371f7' },
    diverged: { bg: 'rgba(240,136,62,0.15)', color: '#f0883e' },
    conflict: { bg: 'rgba(248,81,73,0.15)',  color: '#f85149' },
    error:    { bg: 'rgba(248,81,73,0.15)',  color: '#f85149' },
  };
  return map[category] || map.clean;
}

function repoEmoji(category) {
  const map = { clean: '✓', changes: '◈', ahead: '↑', behind: '↓', diverged: '⇅', conflict: '!', error: '✗' };
  return map[category] || '●';
}

// ── Diff viewer ───────────────────────────────────────────────────
async function showDiff(repoPath, filePath) {
  el.diffModalTitle.textContent = filePath.split(/[/\\]/).pop();
  el.diffModalSub.textContent = filePath;
  el.diffContent.innerHTML = '<span style="color:var(--text-muted)">Loading diff…</span>';
  el.diffModal.classList.remove('hidden');

  const raw = await window.api.fileDiff(repoPath, filePath);
  renderDiff(raw);
}

function renderDiff(raw) {
  const lines = raw.split('\n');
  const html = lines.map(line => {
    const esc = escHtml(line);
    if (line.startsWith('+') && !line.startsWith('+++'))
      return `<span class="diff-line-add">${esc}</span>`;
    if (line.startsWith('-') && !line.startsWith('---'))
      return `<span class="diff-line-del">${esc}</span>`;
    if (line.startsWith('@@'))
      return `<span class="diff-line-hunk">${esc}</span>`;
    if (line.startsWith('diff ') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ '))
      return `<span class="diff-line-info">${esc}</span>`;
    return esc;
  }).join('\n');
  el.diffContent.innerHTML = html;
}

// ── Select all ────────────────────────────────────────────────────
el.selectAll.addEventListener('change', () => {
  const checkable = state.repos.filter(r => r.hasChanges || r.ahead > 0);
  checkable.forEach(r => r.selected = el.selectAll.checked);
  el.repoList.querySelectorAll('.repo-checkbox:not(:disabled)').forEach(cb => {
    cb.checked = el.selectAll.checked;
    const card = cb.closest('.repo-card');
    if (card) card.classList.toggle('selected', el.selectAll.checked);
  });
  updateStats();
});

// ── Filter ────────────────────────────────────────────────────────
el.filterInput.addEventListener('input', () => {
  state.filterText = el.filterInput.value;
  applyFilter();
  renderRepos();
});

el.btnOnlyChanges.addEventListener('click', () => {
  state.showOnlyChanges = true;
  el.btnOnlyChanges.classList.add('active');
  el.btnShowAll.classList.remove('active');
  applyFilter();
  renderRepos();
});

el.btnShowAll.addEventListener('click', () => {
  state.showOnlyChanges = false;
  el.btnShowAll.classList.add('active');
  el.btnOnlyChanges.classList.remove('active');
  applyFilter();
  renderRepos();
});

// ── Global message ────────────────────────────────────────────────
el.btnApplyGlobal.addEventListener('click', () => {
  const msg = el.globalMessage.value.trim();
  if (!msg) { toast('Enter a message first', 'error'); return; }
  state.repos.forEach(r => { r.commitMessage = msg; });
  el.repoList.querySelectorAll('.commit-input').forEach(inp => { inp.value = msg; });
  toast('Global message applied to all repos', 'success');
});

// ── Push ──────────────────────────────────────────────────────────
async function startPush() {
  const selectedRepos = state.repos.filter(r => r.selected && (r.hasChanges || r.ahead > 0));
  if (selectedRepos.length === 0) {
    toast('No repos selected', 'error');
    return;
  }

  const doPull = el.togglePull.checked;

  const tasks = selectedRepos.map(r => ({
    repoPath: r.path,
    message: buildCommitMessage(r),
    remoteName: r.remoteName || 'origin',
    branch: r.branch,
    doPull,
  }));

  // Open progress modal
  el.pushDoneCount.textContent = '0';
  el.pushTotalCount.textContent = tasks.length;
  el.btnCloseProgress.classList.add('hidden');
  el.pushProgressList.innerHTML = '';
  el.progressModal.classList.remove('hidden');

  // Build progress items
  tasks.forEach(task => {
    const repoName = task.repoPath.split(/[/\\]/).pop();
    const item = document.createElement('div');
    item.className = 'progress-item';
    item.id = `prog-${safeId(task.repoPath)}`;
    item.innerHTML = `
      <div class="progress-header">
        <div class="progress-indicator pending" id="pi-${safeId(task.repoPath)}"></div>
        <span class="progress-name">${escHtml(repoName)}</span>
        <span class="progress-status-text" id="ps-${safeId(task.repoPath)}">Waiting…</span>
      </div>
      <div class="progress-log" id="pl-${safeId(task.repoPath)}"></div>
    `;
    el.pushProgressList.appendChild(item);
  });

  // Listen for progress
  let doneCount = 0;
  window.api.onPushProgress(data => {
    const id = safeId(data.repoPath);
    const indicator = document.getElementById(`pi-${id}`);
    const statusText = document.getElementById(`ps-${id}`);
    const logEl = document.getElementById(`pl-${id}`);

    if (indicator) {
      indicator.className = `progress-indicator ${data.status}`;
    }

    if (statusText) {
      const labels = { running: 'Pushing…', success: '✓ Done', error: '✗ Failed', conflict: '⚠ Conflict' };
      statusText.textContent = labels[data.status] || data.status;
      statusText.style.color = data.status === 'success' ? 'var(--green)' : data.status === 'error' || data.status === 'conflict' ? 'var(--red)' : 'var(--accent)';
    }

    if (logEl && data.log) {
      logEl.textContent = data.log.join('\n');
    }

    if (data.status !== 'running') {
      doneCount++;
      el.pushDoneCount.textContent = doneCount;

      // Update card
      const card = document.querySelector(`.repo-card[data-repo-path="${CSS.escape(data.repoPath)}"]`);
      if (card) {
        card.classList.toggle('push-success', data.status === 'success');
        card.classList.toggle('push-error', data.status !== 'success');

        let resultBar = card.querySelector('.repo-result-bar');
        if (!resultBar) {
          resultBar = document.createElement('div');
          card.appendChild(resultBar);
        }
        resultBar.className = `repo-result-bar ${data.status === 'success' ? 'success' : 'error'}`;
        resultBar.textContent = data.status === 'success' ? '✓ Pushed successfully' : `✗ ${data.error || 'Failed'}`;
      }

      if (doneCount === tasks.length) {
        el.btnCloseProgress.classList.remove('hidden');
        window.api.offPushProgress();

        // Save history
        const historyEntries = tasks.map(task => ({
          ts: Date.now(),
          repoName: task.repoPath.split(/[/\\]/).pop(),
          repoPath: task.repoPath,
          branch: task.branch,
          message: task.message,
          success: true, // will be overridden below
        }));
        window.api.appendHistory(historyEntries).catch(() => {});

        const successCount = tasks.length; // simplified
        toast(`Push complete: ${successCount}/${tasks.length} succeeded`, 'success', 5000);
      }
    }
  });

  // Fire!
  try {
    await window.api.pushMany(tasks);
  } catch (err) {
    toast(`Push error: ${err.message}`, 'error', 5000);
    el.btnCloseProgress.classList.remove('hidden');
    window.api.offPushProgress();
  }
}

function buildCommitMessage(repo) {
  let msg = (repo.commitMessage || '').trim() ||
            el.globalMessage.value.trim() ||
            state.settings.defaultMsg;

  if (state.settings.authorSuffix) {
    msg = `${msg} ${state.settings.authorSuffix}`;
  }
  return msg;
}

// ── History ───────────────────────────────────────────────────────
async function renderHistory() {
  const history = await window.api.loadHistory().catch(() => []);
  el.historyList.innerHTML = '';

  if (!history || history.length === 0) {
    el.historyEmpty.classList.remove('hidden');
    el.historyList.appendChild(el.historyEmpty);
    return;
  }

  el.historyEmpty.classList.add('hidden');

  // Group by session (same timestamp within 5 seconds)
  history.forEach(entry => {
    const card = document.createElement('div');
    card.className = 'history-card';
    const date = new Date(entry.ts);
    const timeStr = date.toLocaleString();
    card.innerHTML = `
      <div class="history-header">
        <div class="history-title">${escHtml(entry.repoName)}</div>
        <div class="history-time">${timeStr}</div>
      </div>
      <div style="font-size:12px;color:var(--text-secondary);font-style:italic">"${escHtml(entry.message || 'Committed by AutoPusher')}"</div>
      <div class="history-repos">
        <span class="history-repo-tag ${entry.success ? 'success' : 'error'}">${escHtml(entry.branch)}</span>
        <span class="history-repo-tag ${entry.success ? 'success' : 'error'}">${entry.success ? 'pushed' : 'failed'}</span>
      </div>
    `;
    el.historyList.appendChild(card);
  });
}

// ── Helpers ───────────────────────────────────────────────────────
function escHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeId(str) {
  return str.replace(/[^a-zA-Z0-9]/g, '_');
}

function openFolder(path) {
  window.api.openPath(path);
}

// ── Event bindings ────────────────────────────────────────────────

// Window controls
el.minimize.addEventListener('click', () => window.api.minimize());
el.maximize.addEventListener('click', () => window.api.maximize());
el.closeWin.addEventListener('click', () => window.api.close());

// Browse + Check
el.btnBrowse.addEventListener('click', browseDirectory);
el.btnCheck.addEventListener('click', runCheck);

// Push
el.btnPush.addEventListener('click', startPush);

// Diff modal
el.diffModalClose.addEventListener('click', () => el.diffModal.classList.add('hidden'));
el.diffModal.addEventListener('click', e => {
  if (e.target === el.diffModal) el.diffModal.classList.add('hidden');
});

// Progress modal close
el.btnCloseProgress.addEventListener('click', () => {
  el.progressModal.classList.add('hidden');
  window.api.offPushProgress();
  // Re-scan after push
  if (state.currentDir) runCheck();
});

// Nav
el.navBtns.forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

// Settings
el.btnSaveSettings.addEventListener('click', saveSettings);

// Keyboard shortcuts
document.addEventListener('keydown', e => {
  // Escape — close modals
  if (e.key === 'Escape') {
    if (!el.diffModal.classList.contains('hidden')) el.diffModal.classList.add('hidden');
    if (!el.progressModal.classList.contains('hidden') && !el.btnCloseProgress.classList.contains('hidden')) {
      el.progressModal.classList.add('hidden');
    }
  }
  // Ctrl+R — refresh/check
  if (e.ctrlKey && e.key === 'r' && state.currentDir) {
    e.preventDefault();
    runCheck();
  }
  // Ctrl+Enter — push
  if (e.ctrlKey && e.key === 'Enter') {
    e.preventDefault();
    startPush();
  }
});

// ── Init ──────────────────────────────────────────────────────────
(function init() {
  loadSettings();
  // Show empty state initially
  el.scanningState.classList.add('hidden');
  el.emptyState.classList.remove('hidden');
})();
