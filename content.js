/* content.js (ISOLATED world, document_idle)
 * Injects the monochrome watch-page player button inside #movie_player .ytp-right-controls,
 * renders Fullscreen-safe Confirm popover & Undo toast inside #movie_player, manages
 * local blocklist hiding in feeds, and optionally adds subtle monochrome thumbnail buttons.
 */
(() => {
  'use strict';

  const MSG_PREFIX = 'FX_YT_DRC_';
  const STORAGE_KEYS = {
    settings: 'fxYtDrcSettings',
    blocked: 'fxYtDrcBlocked'
  };

  const DEFAULT_SETTINGS = {
    showPlayerButton: true,
    confirmPrompt: true,
    autoSync: true,
    showThumbnailButton: true
  };

  const PLAYER_BTN_ID = 'fx-yt-drc-player-btn';
  const POPOVER_ID = 'fx-yt-drc-popover';
  const TOAST_ID = 'fx-yt-drc-toast';

  let settings = { ...DEFAULT_SETTINGS };
  let blockedChannels = [];
  let toastTimer = null;
  let reqCounter = 0;
  const pendingReqs = new Map();

  function bridgeRequest(type, extra = {}) {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}_${++reqCounter}`;
      const timer = setTimeout(() => {
        pendingReqs.delete(requestId);
        resolve({ ok: false, error: 'Bridge timeout' });
      }, 6000);

      pendingReqs.set(requestId, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });

      window.postMessage({ type: MSG_PREFIX + type, requestId, ...extra }, '*');
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || typeof event.data.type !== 'string') return;
    if (event.data.type === MSG_PREFIX + 'RESPONSE' && event.data.requestId) {
      const cb = pendingReqs.get(event.data.requestId);
      if (cb) {
        pendingReqs.delete(event.data.requestId);
        cb(event.data.payload);
      }
    } else if (event.data.type === MSG_PREFIX + 'TOKEN_HARVESTED' && event.data.entry) {
      handleAutoSyncCandidate(event.data.entry);
    }
  });

  function normalizeHandle(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    const match = trimmed.match(/\/(@[^/?#]+)/);
    if (match) return match[1].toLowerCase();
    if (trimmed.startsWith('@')) return trimmed.toLowerCase();
    return '';
  }

  function channelKey(meta) {
    if (meta.channelId) return `id:${meta.channelId}`;
    const handle = normalizeHandle(meta.channelHandle || '');
    if (handle) return `handle:${handle}`;
    if (meta.channelName) return `name:${meta.channelName.trim().toLowerCase()}`;
    return '';
  }

  function isChannelBlocked(meta) {
    const key = channelKey(meta);
    if (!key) return false;
    return blockedChannels.some((entry) => {
      if (entry.key === key) return true;
      if (meta.channelId && entry.channelId && entry.channelId === meta.channelId) return true;
      const h = normalizeHandle(meta.channelHandle || '');
      if (h && entry.channelHandle && normalizeHandle(entry.channelHandle) === h) return true;
      return false;
    });
  }

  async function loadState() {
    try {
      const res = await browser.storage.local.get([STORAGE_KEYS.settings, STORAGE_KEYS.blocked]);
      settings = { ...DEFAULT_SETTINGS, ...(res[STORAGE_KEYS.settings] || {}) };
      blockedChannels = Array.isArray(res[STORAGE_KEYS.blocked]) ? res[STORAGE_KEYS.blocked] : [];
    } catch {
      settings = { ...DEFAULT_SETTINGS };
      blockedChannels = [];
    }
  }

  async function saveBlocked() {
    await browser.storage.local.set({ [STORAGE_KEYS.blocked]: blockedChannels });
  }

  async function handleAutoSyncCandidate(entry) {
    if (!settings.autoSync) return;
    const match = blockedChannels.find((b) => {
      if (b.synced) return false;
      if (entry.channelId && b.channelId && b.channelId === entry.channelId) return true;
      const h = normalizeHandle(entry.channelHandle || '');
      if (h && b.channelHandle && normalizeHandle(b.channelHandle) === h) return true;
      return false;
    });
    if (!match) return;

    const res = await bridgeRequest('SEND_FEEDBACK', { meta: entry });
    if (res && res.ok && res.processed) {
      match.synced = true;
      match.syncedAt = Date.now();
      await saveBlocked();
    }
  }

  function createSvgIcon(size = 24) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '8.5');
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', '6');
    line.setAttribute('y1', '6');
    line.setAttribute('x2', '18');
    line.setAttribute('y2', '18');

    svg.appendChild(circle);
    svg.appendChild(line);
    return svg;
  }

  function stopPlayerEvent(event) {
    event.stopPropagation();
    event.preventDefault();
  }

  function dismissPopover() {
    const existing = document.getElementById(POPOVER_ID);
    if (existing) existing.remove();
  }

  function dismissToast() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    const existing = document.getElementById(TOAST_ID);
    if (existing) existing.remove();
  }

  function showToast(message, undoPayload) {
    dismissToast();
    const player = document.getElementById('movie_player');
    if (!player) return;

    const toast = document.createElement('div');
    toast.id = TOAST_ID;
    toast.className = 'fx-yt-drc-toast';
    toast.setAttribute('role', 'status');

    const text = document.createElement('span');
    text.className = 'fx-yt-drc-toast-text';
    text.textContent = message;
    toast.appendChild(text);

    if (undoPayload) {
      const undoBtn = document.createElement('button');
      undoBtn.type = 'button';
      undoBtn.className = 'fx-yt-drc-toast-undo';
      undoBtn.textContent = 'Undo';
      undoBtn.addEventListener('click', async (event) => {
        stopPlayerEvent(event);
        await performUndo(undoPayload);
        dismissToast();
      });
      toast.appendChild(undoBtn);
    }

    toast.addEventListener('click', (e) => e.stopPropagation());
    toast.addEventListener('keydown', (e) => e.stopPropagation());
    player.appendChild(toast);

    toastTimer = setTimeout(() => {
      dismissToast();
    }, 6000);
  }

  async function performUndo(undoPayload) {
    const { key, undoToken } = undoPayload;
    if (undoToken) {
      await bridgeRequest('UNDO_FEEDBACK', { undoToken });
    }
    blockedChannels = blockedChannels.filter((b) => b.key !== key);
    await saveBlocked();
    applyFeedHiding();
  }

  async function blockChannelAction(meta) {
    const key = channelKey(meta);
    if (!key) {
      showToast('Could not identify channel');
      return;
    }

    const fb = await bridgeRequest('SEND_FEEDBACK', { meta });
    const synced = Boolean(fb && fb.ok && fb.processed);
    const undoToken = (fb && fb.undoToken) || '';

    const record = {
      key,
      channelId: meta.channelId || '',
      channelHandle: normalizeHandle(meta.channelHandle || ''),
      channelName: meta.channelName || meta.channelHandle || meta.channelId || 'Unknown channel',
      synced,
      blockedAt: Date.now()
    };

    blockedChannels = blockedChannels.filter((b) => b.key !== key);
    blockedChannels.unshift(record);
    await saveBlocked();
    applyFeedHiding();

    const label = synced
      ? `Won't recommend "${record.channelName}"`
      : `Hidden "${record.channelName}" locally`;
    showToast(label, { key, undoToken });
  }

  function showConfirmPopover(anchorBtn, meta) {
    dismissPopover();
    const player = document.getElementById('movie_player');
    if (!player) return;

    const pop = document.createElement('div');
    pop.id = POPOVER_ID;
    pop.className = 'fx-yt-drc-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', "Confirm don't recommend channel");

    const title = document.createElement('div');
    title.className = 'fx-yt-drc-popover-title';
    title.textContent = "Don't recommend channel?";

    const desc = document.createElement('div');
    desc.className = 'fx-yt-drc-popover-desc';
    const name = meta.channelName || meta.channelHandle || 'this channel';
    desc.textContent = `Hide "${name}" from your YouTube recommendations.`;

    const actions = document.createElement('div');
    actions.className = 'fx-yt-drc-popover-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'fx-yt-drc-btn fx-yt-drc-btn-cancel';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', (event) => {
      stopPlayerEvent(event);
      dismissPopover();
    });

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'fx-yt-drc-btn fx-yt-drc-btn-confirm';
    confirmBtn.textContent = 'Confirm';
    confirmBtn.addEventListener('click', async (event) => {
      stopPlayerEvent(event);
      dismissPopover();
      await blockChannelAction(meta);
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    pop.appendChild(title);
    pop.appendChild(desc);
    pop.appendChild(actions);

    pop.addEventListener('click', (e) => e.stopPropagation());
    pop.addEventListener('mousedown', (e) => e.stopPropagation());
    pop.addEventListener('dblclick', (e) => e.stopPropagation());
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        stopPlayerEvent(e);
        dismissPopover();
      } else {
        e.stopPropagation();
      }
    });

    player.appendChild(pop);
    confirmBtn.focus();
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') dismissPopover();
  });

  document.addEventListener('click', (event) => {
    const pop = document.getElementById(POPOVER_ID);
    const btn = document.getElementById(PLAYER_BTN_ID);
    if (!pop) return;
    if (pop.contains(event.target) || (btn && btn.contains(event.target))) return;
    dismissPopover();
  });

  function isWatchPage() {
    return location.pathname === '/watch';
  }

  function injectPlayerButton() {
    const existing = document.getElementById(PLAYER_BTN_ID);
    if (!isWatchPage() || !settings.showPlayerButton) {
      if (existing) existing.remove();
      dismissPopover();
      return;
    }

    const controls = document.querySelector('#movie_player .ytp-right-controls');
    if (!controls) return;
    if (existing && controls.contains(existing)) return;
    if (existing) existing.remove();

    const btn = document.createElement('button');
    btn.id = PLAYER_BTN_ID;
    btn.type = 'button';
    btn.className = 'ytp-button fx-yt-drc-player-btn';
    btn.setAttribute('aria-label', "Don't recommend channel");
    btn.setAttribute('title', "Don't recommend channel");
    btn.appendChild(createSvgIcon(24));

    btn.addEventListener('click', async (event) => {
      stopPlayerEvent(event);
      if (document.getElementById(POPOVER_ID)) {
        dismissPopover();
        return;
      }
      const res = await bridgeRequest('GET_META');
      const meta = (res && res.meta) || {};
      if (settings.confirmPrompt) {
        showConfirmPopover(btn, meta);
      } else {
        await blockChannelAction(meta);
      }
    });

    btn.addEventListener('mousedown', (e) => e.stopPropagation());
    btn.addEventListener('dblclick', (e) => e.stopPropagation());

    const settingsBtn = controls.querySelector('.ytp-settings-button');
    if (settingsBtn && settingsBtn.parentNode === controls) {
      controls.insertBefore(btn, settingsBtn);
    } else {
      controls.prepend(btn);
    }
  }

  function extractCardMeta(card) {
    const link = card.querySelector('a[href*="/@"], a[href*="/channel/"]');
    const href = link ? link.getAttribute('href') || '' : '';
    const idMatch = href.match(/\/channel\/(UC[\w-]+)/);
    const channelId = idMatch ? idMatch[1] : '';
    const channelHandle = normalizeHandle(href);
    const nameEl = card.querySelector('ytd-channel-name #text, ytd-channel-name a, .yt-core-attributed-string');
    const channelName = nameEl ? (nameEl.textContent || '').trim() : '';
    const videoLink = card.querySelector('a[href*="watch?v="]');
    const vMatch = videoLink ? (videoLink.getAttribute('href') || '').match(/[?&]v=([\w-]+)/) : null;
    const videoId = vMatch ? vMatch[1] : '';
    return { videoId, channelId, channelHandle, channelName };
  }

  function applyFeedHiding() {
    const cards = document.querySelectorAll(
      'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, yt-lockup-view-model'
    );
    cards.forEach((card) => {
      const meta = extractCardMeta(card);
      if (isChannelBlocked(meta)) {
        card.classList.add('fx-yt-drc-hidden');
      } else {
        card.classList.remove('fx-yt-drc-hidden');
      }
    });
  }

  function updateThumbnailButtons() {
    const cards = document.querySelectorAll(
      'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, yt-lockup-view-model'
    );
    cards.forEach((card) => {
      const existing = card.querySelector('.fx-yt-drc-thumb-btn');
      if (!settings.showThumbnailButton) {
        if (existing) existing.remove();
        return;
      }
      if (existing) return;

      const host = card.querySelector(
        '#menu, ytd-menu-renderer, .yt-lockup-metadata-view-model__menu-button, yt-lockup-metadata-view-model button[aria-label]'
      );
      if (!host || !host.parentNode) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fx-yt-drc-thumb-btn';
      btn.setAttribute('aria-label', "Don't recommend channel");
      btn.setAttribute('title', "Don't recommend channel");
      btn.appendChild(createSvgIcon(16));
      btn.addEventListener('click', async (event) => {
        stopPlayerEvent(event);
        const meta = extractCardMeta(card);
        await blockChannelAction(meta);
      });
      host.parentNode.insertBefore(btn, host);
    });
  }

  function refreshAll() {
    injectPlayerButton();
    applyFeedHiding();
    updateThumbnailButtons();
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[STORAGE_KEYS.settings]) {
      settings = { ...DEFAULT_SETTINGS, ...(changes[STORAGE_KEYS.settings].newValue || {}) };
    }
    if (changes[STORAGE_KEYS.blocked]) {
      blockedChannels = Array.isArray(changes[STORAGE_KEYS.blocked].newValue)
        ? changes[STORAGE_KEYS.blocked].newValue
        : [];
    }
    refreshAll();
  });

  window.addEventListener('yt-navigate-finish', () => {
    dismissPopover();
    setTimeout(refreshAll, 150);
  });
  window.addEventListener('yt-page-data-updated', () => {
    setTimeout(refreshAll, 150);
  });

  let scanScheduled = false;
  const observer = new MutationObserver(() => {
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(() => {
      scanScheduled = false;
      refreshAll();
    });
  });

  loadState().then(() => {
    refreshAll();
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  });
})();
