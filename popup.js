(() => {
  'use strict';

  const STORAGE_KEYS = {
    settings: 'fxYtDrcSettings',
    blocked: 'fxYtDrcBlocked'
  };

  const DEFAULT_SETTINGS = {
    showPlayerButton: true,
    confirmPrompt: true,
    autoSync: true,
    showThumbnailButton: false
  };

  const optPlayerBtn = document.getElementById('opt-player-btn');
  const optConfirm = document.getElementById('opt-confirm');
  const optAutoSync = document.getElementById('opt-auto-sync');
  const optThumbBtn = document.getElementById('opt-thumb-btn');
  const blockedList = document.getElementById('blocked-list');
  const blockedCount = document.getElementById('blocked-count');
  const emptyState = document.getElementById('empty-state');
  const btnExport = document.getElementById('btn-export');
  const btnImport = document.getElementById('btn-import');
  const importFile = document.getElementById('import-file');
  const statusMsg = document.getElementById('status-msg');

  let settings = { ...DEFAULT_SETTINGS };
  let blocked = [];

  function setStatus(text) {
    statusMsg.textContent = text;
    if (text) {
      setTimeout(() => {
        if (statusMsg.textContent === text) statusMsg.textContent = '';
      }, 3000);
    }
  }

  function renderSettings() {
    optPlayerBtn.checked = Boolean(settings.showPlayerButton);
    optConfirm.checked = Boolean(settings.confirmPrompt);
    optAutoSync.checked = Boolean(settings.autoSync);
    optThumbBtn.checked = Boolean(settings.showThumbnailButton);
  }

  function renderBlocked() {
    blockedList.textContent = '';
    blockedCount.textContent = String(blocked.length);
    emptyState.hidden = blocked.length > 0;

    for (const entry of blocked) {
      const li = document.createElement('li');
      li.className = 'blocked-item';

      const info = document.createElement('div');
      info.className = 'blocked-info';

      const name = document.createElement('div');
      name.className = 'blocked-name';
      name.textContent = entry.channelName || entry.channelHandle || entry.channelId || 'Unknown';

      const status = document.createElement('div');
      status.className = `blocked-status ${entry.synced ? 'synced' : ''}`;
      status.textContent = entry.synced ? 'Synced with YouTube' : 'Hidden locally';

      info.appendChild(name);
      info.appendChild(status);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'unblock-btn';
      btn.textContent = 'Unblock';
      btn.addEventListener('click', async () => {
        blocked = blocked.filter((b) => b.key !== entry.key);
        await browser.storage.local.set({ [STORAGE_KEYS.blocked]: blocked });
        renderBlocked();
        setStatus(`Unblocked ${name.textContent}`);
      });

      li.appendChild(info);
      li.appendChild(btn);
      blockedList.appendChild(li);
    }
  }

  async function saveSettings() {
    settings = {
      showPlayerButton: optPlayerBtn.checked,
      confirmPrompt: optConfirm.checked,
      autoSync: optAutoSync.checked,
      showThumbnailButton: optThumbBtn.checked
    };
    await browser.storage.local.set({ [STORAGE_KEYS.settings]: settings });
    setStatus('Settings saved');
  }

  [optPlayerBtn, optConfirm, optAutoSync, optThumbBtn].forEach((el) => {
    el.addEventListener('change', saveSettings);
  });

  btnExport.addEventListener('click', () => {
    const payload = JSON.stringify({ version: '3.0', settings, blocked }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fxYTdontRecommendBtn-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus('Exported backup JSON');
  });

  btnImport.addEventListener('click', () => importFile.click());

  importFile.addEventListener('change', async () => {
    const file = importFile.files && importFile.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed.settings && typeof parsed.settings === 'object') {
        settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
        await browser.storage.local.set({ [STORAGE_KEYS.settings]: settings });
      }
      if (Array.isArray(parsed.blocked)) {
        blocked = parsed.blocked;
        await browser.storage.local.set({ [STORAGE_KEYS.blocked]: blocked });
      }
      renderSettings();
      renderBlocked();
      setStatus('Imported successfully');
    } catch {
      setStatus('Invalid JSON file');
    } finally {
      importFile.value = '';
    }
  });

  browser.storage.local.get([STORAGE_KEYS.settings, STORAGE_KEYS.blocked]).then((res) => {
    settings = { ...DEFAULT_SETTINGS, ...(res[STORAGE_KEYS.settings] || {}) };
    blocked = Array.isArray(res[STORAGE_KEYS.blocked]) ? res[STORAGE_KEYS.blocked] : [];
    renderSettings();
    renderBlocked();
  });
})();
