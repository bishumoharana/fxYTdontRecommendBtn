/* page-bridge.js (MAIN world, document_start)
 * Passively harvests YouTube "Don't recommend channel" feedback tokens from
 * /youtubei/v1/{browse,next,search} and ytInitialData, exposes watch-page
 * metadata, and executes /youtubei/v1/feedback with SAPISIDHASH.
 */
(function initPageBridge(globalScope) {
  'use strict';

  const MSG_PREFIX = 'FX_YT_DRC_';
  const MONITORED_PATHS = [
    '/youtubei/v1/browse',
    '/youtubei/v1/next',
    '/youtubei/v1/search'
  ];

  // Caches keyed by videoId, channelId, and lowercased @handle
  const tokenStore = {
    byVideoId: new Map(),
    byChannelId: new Map(),
    byChannelHandle: new Map()
  };

  function normalizeHandle(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    const match = trimmed.match(/\/(@[^/?#]+)/);
    if (match) return match[1].toLowerCase();
    if (trimmed.startsWith('@')) return trimmed.toLowerCase();
    return '';
  }

  function extractText(node) {
    if (!node) return '';
    if (typeof node === 'string') return node;
    if (typeof node.simpleText === 'string') return node.simpleText;
    if (typeof node.content === 'string') return node.content;
    if (Array.isArray(node.runs)) {
      return node.runs.map((r) => (r && typeof r.text === 'string' ? r.text : '')).join('');
    }
    return '';
  }

  function isDontRecommendText(text) {
    if (!text || typeof text !== 'string') return false;
    const t = text.trim().toLowerCase();
    return (
      t.includes("don't recommend channel") ||
      t.includes('dont recommend channel') ||
      t.includes('don’t recommend channel')
    );
  }

  function isDontRecommendIcon(iconName) {
    if (!iconName || typeof iconName !== 'string') return false;
    const upper = iconName.toUpperCase();
    return (
      upper === 'REMOVE' ||
      upper === 'NOT_INTERESTED' ||
      upper === 'BLOCK' ||
      upper === 'DO_NOT_DISTURB' ||
      upper === 'REMOVE_CIRCLE' ||
      upper === 'REMOVE_CIRCLE_OUTLINE'
    );
  }

  function saveToken(meta, token) {
    if (!token || typeof token !== 'string') return false;
    const entry = {
      token,
      videoId: meta.videoId || '',
      channelId: meta.channelId || '',
      channelHandle: normalizeHandle(meta.channelHandle || ''),
      channelName: meta.channelName || '',
      harvestedAt: Date.now()
    };
    let stored = false;
    if (entry.videoId) {
      tokenStore.byVideoId.set(entry.videoId, entry);
      stored = true;
    }
    if (entry.channelId) {
      tokenStore.byChannelId.set(entry.channelId, entry);
      stored = true;
    }
    if (entry.channelHandle) {
      tokenStore.byChannelHandle.set(entry.channelHandle, entry);
      stored = true;
    }
    return stored;
  }

  function findFeedbackTokenInLegacyMenu(menu) {
    const items = menu && menu.menuRenderer && Array.isArray(menu.menuRenderer.items)
      ? menu.menuRenderer.items
      : [];
    for (const item of items) {
      const msi = item && item.menuServiceItemRenderer;
      if (!msi) continue;
      const label = extractText(msi.text);
      const token = msi.serviceEndpoint && msi.serviceEndpoint.feedbackEndpoint
        ? msi.serviceEndpoint.feedbackEndpoint.feedbackToken
        : '';
      if (token && isDontRecommendText(label)) {
        return token;
      }
    }
    return '';
  }

  function findFeedbackTokenInModernObject(node, depth) {
    if (!node || typeof node !== 'object' || depth > 14) return '';
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = findFeedbackTokenInModernObject(item, depth + 1);
        if (found) return found;
      }
      return '';
    }

    if (node.listItemViewModel && typeof node.listItemViewModel === 'object') {
      const livm = node.listItemViewModel;
      const titleText = extractText(livm.title);
      const iconName =
        livm.leadingImage &&
        Array.isArray(livm.leadingImage.sources) &&
        livm.leadingImage.sources[0] &&
        livm.leadingImage.sources[0].clientResource
          ? livm.leadingImage.sources[0].clientResource.imageName
          : '';
      if (isDontRecommendText(titleText) || (isDontRecommendIcon(iconName) && titleText.toLowerCase().includes('recommend'))) {
        const token = extractFeedbackTokenFromCommand(livm.rendererContext && livm.rendererContext.commandContext);
        if (token) return token;
      }
    }

    if (node.menuServiceItemRenderer) {
      const msi = node.menuServiceItemRenderer;
      const label = extractText(msi.text);
      const token = msi.serviceEndpoint && msi.serviceEndpoint.feedbackEndpoint
        ? msi.serviceEndpoint.feedbackEndpoint.feedbackToken
        : '';
      if (token && isDontRecommendText(label)) {
        return token;
      }
    }

    for (const key of Object.keys(node)) {
      if (key === 'image' || key === 'thumbnail' || key === 'overlays') continue;
      const found = findFeedbackTokenInModernObject(node[key], depth + 1);
      if (found) return found;
    }
    return '';
  }

  function extractFeedbackTokenFromCommand(cmd) {
    if (!cmd || typeof cmd !== 'object') return '';
    if (cmd.feedbackEndpoint && cmd.feedbackEndpoint.feedbackToken) {
      return cmd.feedbackEndpoint.feedbackToken;
    }
    if (cmd.onTap) {
      const inner = extractFeedbackTokenFromCommand(cmd.onTap);
      if (inner) return inner;
    }
    if (cmd.innertubeCommand) {
      const inner = extractFeedbackTokenFromCommand(cmd.innertubeCommand);
      if (inner) return inner;
    }
    if (cmd.signalServiceEndpoint && Array.isArray(cmd.signalServiceEndpoint.actions)) {
      for (const act of cmd.signalServiceEndpoint.actions) {
        const inner = extractFeedbackTokenFromCommand(act);
        if (inner) return inner;
      }
    }
    if (cmd.commandExecutorCommand && Array.isArray(cmd.commandExecutorCommand.commands)) {
      for (const c of cmd.commandExecutorCommand.commands) {
        const inner = extractFeedbackTokenFromCommand(c);
        if (inner) return inner;
      }
    }
    return '';
  }

  function extractLegacyMeta(renderer) {
    const videoId = renderer.videoId || '';
    let channelName = '';
    let channelId = '';
    let channelHandle = '';

    const textSource = renderer.ownerText || renderer.longBylineText || renderer.shortBylineText;
    if (textSource) {
      channelName = extractText(textSource);
      const run = Array.isArray(textSource.runs) ? textSource.runs[0] : null;
      const nav = run && run.navigationEndpoint;
      if (nav) {
        if (nav.browseEndpoint) {
          channelId = nav.browseEndpoint.browseId || '';
          channelHandle = normalizeHandle(nav.browseEndpoint.canonicalBaseUrl || '');
        }
        if (!channelHandle && nav.commandMetadata && nav.commandMetadata.webCommandMetadata) {
          channelHandle = normalizeHandle(nav.commandMetadata.webCommandMetadata.url || '');
        }
      }
    }
    return { videoId, channelId, channelHandle, channelName };
  }

  function extractLockupMeta(lockup) {
    const videoId = lockup.contentId || '';
    let channelName = '';
    let channelId = '';
    let channelHandle = '';

    const meta = lockup.metadata && lockup.metadata.lockupMetadataViewModel;
    if (meta) {
      const rows = meta.metadata && meta.metadata.contentMetadataViewModel
        ? meta.metadata.contentMetadataViewModel.metadataRows
        : null;
      if (Array.isArray(rows) && rows[0] && Array.isArray(rows[0].metadataParts) && rows[0].metadataParts[0]) {
        channelName = extractText(rows[0].metadataParts[0].text);
      }

      const avatarCmd =
        meta.image &&
        meta.image.decoratedAvatarViewModel &&
        meta.image.decoratedAvatarViewModel.rendererContext &&
        meta.image.decoratedAvatarViewModel.rendererContext.commandContext &&
        meta.image.decoratedAvatarViewModel.rendererContext.commandContext.onTap &&
        meta.image.decoratedAvatarViewModel.rendererContext.commandContext.onTap.innertubeCommand;

      if (avatarCmd) {
        if (avatarCmd.browseEndpoint) {
          channelId = avatarCmd.browseEndpoint.browseId || '';
          channelHandle = normalizeHandle(avatarCmd.browseEndpoint.canonicalBaseUrl || '');
        }
        if (!channelHandle && avatarCmd.commandMetadata && avatarCmd.commandMetadata.webCommandMetadata) {
          channelHandle = normalizeHandle(avatarCmd.commandMetadata.webCommandMetadata.url || '');
        }
      }
    }

    return { videoId, channelId, channelHandle, channelName };
  }

  function harvestPayload(payload, onNewEntry) {
    const harvested = [];
    const seen = new WeakSet();

    function walk(node, depth) {
      if (!node || typeof node !== 'object' || depth > 28) return;
      if (seen.has(node)) return;
      seen.add(node);

      if (Array.isArray(node)) {
        for (const item of node) walk(item, depth + 1);
        return;
      }

      // Legacy renderers
      const legacy = node.videoRenderer || node.compactVideoRenderer;
      if (legacy && typeof legacy === 'object') {
        const token = findFeedbackTokenInLegacyMenu(legacy.menu);
        if (token) {
          const meta = extractLegacyMeta(legacy);
          if (saveToken(meta, token)) {
            const entry = { ...meta, token };
            harvested.push(entry);
            if (typeof onNewEntry === 'function') onNewEntry(entry);
          }
        }
      }

      // Modern lockupViewModel
      if (node.lockupViewModel && typeof node.lockupViewModel === 'object') {
        const lockup = node.lockupViewModel;
        const token = findFeedbackTokenInModernObject(lockup.metadata || lockup, 0);
        if (token) {
          const meta = extractLockupMeta(lockup);
          if (saveToken(meta, token)) {
            const entry = { ...meta, token };
            harvested.push(entry);
            if (typeof onNewEntry === 'function') onNewEntry(entry);
          }
        }
      }

      for (const key of Object.keys(node)) {
        if (key === 'playerOverlays' || key === 'responseContext' || key === 'trackingParams') continue;
        walk(node[key], depth + 1);
      }
    }

    walk(payload, 0);
    return harvested;
  }

  // Export for Node unit tests
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      harvestPayload,
      tokenStore,
      normalizeHandle,
      isDontRecommendText
    };
    return;
  }

  // Guard against double initialization in browser
  if (globalScope.__fxYtDrcBridgeLoaded) return;
  globalScope.__fxYtDrcBridgeLoaded = true;

  function notifyTokenHarvested(entry) {
    globalScope.postMessage(
      {
        type: MSG_PREFIX + 'TOKEN_HARVESTED',
        entry: {
          videoId: entry.videoId,
          channelId: entry.channelId,
          channelHandle: entry.channelHandle,
          channelName: entry.channelName
        }
      },
      '*'
    );
  }

  function isMonitoredUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return MONITORED_PATHS.some((p) => url.includes(p));
  }

  function handleJsonText(text) {
    if (!text || typeof text !== 'string') return;
    if (!text.includes('feedbackToken')) return;
    try {
      const data = JSON.parse(text);
      harvestPayload(data, notifyTokenHarvested);
    } catch {
      // Ignore non-JSON or malformed responses
    }
  }

  // Passive hook: window.fetch
  const origFetch = globalScope.fetch;
  if (typeof origFetch === 'function') {
    globalScope.fetch = function hookedFetch(input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const result = origFetch.apply(this, arguments);
      if (isMonitoredUrl(url)) {
        result
          .then((resp) => {
            if (!resp || !resp.ok || typeof resp.clone !== 'function') return;
            resp.clone().text().then(handleJsonText).catch(() => {});
          })
          .catch(() => {});
      }
      return result;
    };
  }

  // Passive hook: XMLHttpRequest
  if (globalScope.XMLHttpRequest && globalScope.XMLHttpRequest.prototype) {
    const origOpen = globalScope.XMLHttpRequest.prototype.open;
    const origSend = globalScope.XMLHttpRequest.prototype.send;
    globalScope.XMLHttpRequest.prototype.open = function hookedOpen(method, url) {
      this.__fxYtDrcUrl = typeof url === 'string' ? url : String(url || '');
      return origOpen.apply(this, arguments);
    };
    globalScope.XMLHttpRequest.prototype.send = function hookedSend() {
      if (isMonitoredUrl(this.__fxYtDrcUrl)) {
        this.addEventListener('load', () => {
          try {
            if (typeof this.responseText === 'string') {
              handleJsonText(this.responseText);
            }
          } catch {
            // Ignore access errors for non-text responseType
          }
        });
      }
      return origSend.apply(this, arguments);
    };
  }

  // Scan ytInitialData once available
  function scanInitialData() {
    if (globalScope.ytInitialData) {
      harvestPayload(globalScope.ytInitialData, notifyTokenHarvested);
    }
  }
  scanInitialData();
  globalScope.addEventListener('yt-navigate-finish', scanInitialData);
  globalScope.addEventListener('yt-page-data-updated', scanInitialData);

  function getCookie(name) {
    const prefix = name + '=';
    const parts = (document.cookie || '').split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return trimmed.slice(prefix.length);
      }
    }
    return '';
  }

  async function computeSapisidHash(origin) {
    const sapisid = getCookie('SAPISID') || getCookie('__Secure-3PAPISID');
    if (!sapisid || !globalScope.crypto || !globalScope.crypto.subtle) return '';
    const ts = Math.floor(Date.now() / 1000);
    const raw = `${ts} ${sapisid} ${origin}`;
    const buf = new TextEncoder().encode(raw);
    const hashBuf = await globalScope.crypto.subtle.digest('SHA-1', buf);
    const hashHex = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `SAPISIDHASH ${ts}_${hashHex}`;
  }

  function getYtcfgValue(key) {
    try {
      if (globalScope.ytcfg && typeof globalScope.ytcfg.get === 'function') {
        return globalScope.ytcfg.get(key);
      }
    } catch {
      // Ignore
    }
    return undefined;
  }

  function getCurrentWatchMeta() {
    let videoId = '';
    let channelId = '';
    let channelName = '';
    let channelHandle = '';

    try {
      const params = new URLSearchParams(globalScope.location.search);
      videoId = params.get('v') || '';
    } catch {
      // Ignore
    }

    const player = document.getElementById('movie_player');
    if (player && typeof player.getVideoData === 'function') {
      try {
        const vd = player.getVideoData();
        if (vd) {
          videoId = videoId || vd.video_id || '';
          channelName = channelName || vd.author || '';
          channelId = channelId || vd.channel_id || '';
        }
      } catch {
        // Ignore
      }
    }

    const ipr = globalScope.ytInitialPlayerResponse;
    if (ipr && ipr.videoDetails) {
      if (!videoId || ipr.videoDetails.videoId === videoId) {
        videoId = videoId || ipr.videoDetails.videoId || '';
        channelId = channelId || ipr.videoDetails.channelId || '';
        channelName = channelName || ipr.videoDetails.author || '';
      }
    }

    const ownerLink = document.querySelector('#owner ytd-channel-name a[href], #upload-info ytd-channel-name a[href]');
    if (ownerLink) {
      channelHandle = normalizeHandle(ownerLink.getAttribute('href') || '');
      if (!channelName) {
        channelName = (ownerLink.textContent || '').trim();
      }
    }

    return { videoId, channelId, channelHandle, channelName };
  }

  function lookupToken(meta) {
    if (meta.videoId && tokenStore.byVideoId.has(meta.videoId)) {
      return tokenStore.byVideoId.get(meta.videoId);
    }
    if (meta.channelId && tokenStore.byChannelId.has(meta.channelId)) {
      return tokenStore.byChannelId.get(meta.channelId);
    }
    const handle = normalizeHandle(meta.channelHandle || '');
    if (handle && tokenStore.byChannelHandle.has(handle)) {
      return tokenStore.byChannelHandle.get(handle);
    }
    return null;
  }

  async function sendFeedbackToken(feedbackToken) {
    if (!feedbackToken) {
      return { ok: false, processed: false, undoToken: '', error: 'Missing feedbackToken' };
    }
    const apiKey = getYtcfgValue('INNERTUBE_API_KEY');
    const context = getYtcfgValue('INNERTUBE_CONTEXT');
    if (!apiKey || !context) {
      return { ok: false, processed: false, undoToken: '', error: 'Missing ytcfg context' };
    }

    const origin = 'https://www.youtube.com';
    const auth = await computeSapisidHash(origin);
    const headers = {
      'Content-Type': 'application/json',
      'X-YouTube-Client-Name': String(getYtcfgValue('INNERTUBE_CONTEXT_CLIENT_NAME') || '1'),
      'X-YouTube-Client-Version': String(getYtcfgValue('INNERTUBE_CONTEXT_CLIENT_VERSION') || '')
    };
    if (auth) headers.Authorization = auth;
    const sessionIdx = getYtcfgValue('SESSION_INDEX');
    if (sessionIdx !== undefined && sessionIdx !== null && sessionIdx !== '') {
      headers['X-Goog-AuthUser'] = String(sessionIdx);
    }
    const delegated = getYtcfgValue('DELEGATED_SESSION_ID');
    if (delegated) {
      headers['X-Goog-PageId'] = String(delegated);
    }

    const url = `${origin}/youtubei/v1/feedback?key=${encodeURIComponent(apiKey)}`;
    const resp = await origFetch.call(globalScope, url, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        context,
        feedbackTokens: [feedbackToken],
        isFeedbackTokenUnencrypted: false,
        shouldMerge: false
      })
    });

    if (!resp.ok) {
      return { ok: false, processed: false, undoToken: '', error: `HTTP ${resp.status}` };
    }

    const data = await resp.json();
    const resItem = Array.isArray(data.feedbackResponses) ? data.feedbackResponses[0] : null;
    const processed = Boolean(resItem && resItem.isProcessed);
    const undoToken =
      (resItem &&
        resItem.feedbackResponse &&
        resItem.feedbackResponse.undoToken) ||
      '';

    return { ok: true, processed, undoToken };
  }

  // Handle RPC messages from ISOLATED content script
  globalScope.addEventListener('message', async (event) => {
    if (event.source !== globalScope || !event.data || typeof event.data.type !== 'string') return;
    const msg = event.data;
    if (!msg.type.startsWith(MSG_PREFIX) || !msg.requestId) return;

    const reply = (payload) => {
      globalScope.postMessage(
        {
          type: MSG_PREFIX + 'RESPONSE',
          requestId: msg.requestId,
          payload
        },
        '*'
      );
    };

    try {
      if (msg.type === MSG_PREFIX + 'GET_META') {
        const meta = getCurrentWatchMeta();
        const cached = lookupToken(meta);
        reply({ meta, hasToken: Boolean(cached && cached.token) });
      } else if (msg.type === MSG_PREFIX + 'SEND_FEEDBACK') {
        let token = msg.token || '';
        if (!token && msg.meta) {
          const cached = lookupToken(msg.meta);
          if (cached) token = cached.token;
        }
        if (!token) {
          reply({ ok: false, processed: false, undoToken: '', reason: 'no_token' });
          return;
        }
        const res = await sendFeedbackToken(token);
        reply(res);
      } else if (msg.type === MSG_PREFIX + 'UNDO_FEEDBACK') {
        if (!msg.undoToken) {
          reply({ ok: false, processed: false, reason: 'no_undo_token' });
          return;
        }
        const res = await sendFeedbackToken(msg.undoToken);
        reply(res);
      }
    } catch (err) {
      reply({ ok: false, processed: false, error: err ? String(err.message || err) : 'Unknown error' });
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
