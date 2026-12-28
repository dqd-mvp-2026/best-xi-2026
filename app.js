/**
 * 2026足坛年度最佳阵容评选 · 前端核心交互引擎（黑金盛典版 · 对齐 2026年度MVP UI 与布局体系）
 * 规则配置：
 * - 固定 4-3-3 官方阵型：主帅5选1 + 前锋10选3 + 中场10选3 + 后卫10选4 + 门将5选1（共11球员+1主帅统一模块）
 * - 球员头像、队徽与国旗：对接懂球帝官方球员库同源高清素材包
 * - 计票排名：纯按球迷得票分位置实时排名，每个懂球帝账号限投 1 次
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'dqd_best_xi_2026_v2';
  const CLIENT_ID_KEY = 'dqd_best_xi_2026_cid';
  const DATA = window.BEST_XI_DATA;
  const DEPLOY_CFG = window.BEST_XI_DEPLOY_CONFIG || {};
  const CDN_BASE = String(DEPLOY_CFG.cdnBase || '').replace(/\/+$/, '');
  const API_BASE = String(DEPLOY_CFG.apiBase || '').replace(/\/+$/, '');
  const IS_IN_DQD_APP = /NewsApp/i.test(navigator.userAgent || '');
  const IS_PROD_VIEW =
    (document.body && document.body.dataset && document.body.dataset.mode === 'prod') ||
    /[?&]prod=1\b/.test(window.location.search || '');
  const IS_MOBILE_TOUCH = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || '');

  const PITCH_SLOTS = DATA.formation433.slots; // 11 slots
  const COACH_SLOT = DATA.formation433.coachSlot;
  const ALL_SLOTS = [COACH_SLOT, ...PITCH_SLOTS]; // 12 slots total (Coach at top)
  const LINE_ORDER = ['COACH', 'FW', 'MF', 'DF', 'GK'];
  const SLOTS_BY_LINE = {
    FW: ['LW', 'ST', 'RW'],
    MF: ['LCM', 'CDM', 'RCM'],
    DF: ['LB', 'LCB', 'RCB', 'RB'],
    GK: ['GK'],
    COACH: ['COACH']
  };
  const LINE_META = {
    FW: { name: '前锋', short: '锋', limit: 3 },
    MF: { name: '中场', short: '中', limit: 3 },
    DF: { name: '后卫', short: '卫', limit: 4 },
    GK: { name: '门将', short: '门', limit: 1 },
    COACH: { name: '主帅', short: '帅', limit: 1 }
  };

  const candidateMap = {};
  DATA.candidates.forEach((c) => {
    candidateMap[c.id] = c;
  });

  function resolveAssetUrl(relPath) {
    if (!relPath) return '';
    if (/^(https?:|data:|blob:)/i.test(relPath)) return relPath;
    return CDN_BASE ? `${CDN_BASE}/${String(relPath).replace(/^\.?\//, '')}` : relPath;
  }

  function resolveApiUrl(apiPath) {
    const host = String(window.location.hostname || '');
    if (
      !API_BASE ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /\.(lhr\.life|localhost\.run|trycloudflare\.com)$/i.test(host)
    ) {
      return apiPath;
    }
    return `${API_BASE}${apiPath}`;
  }

  function hasLocalPythonApi() {
    const host = String(window.location.hostname || '');
    return (
      Boolean(API_BASE) ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /\.(lhr\.life|localhost\.run|trycloudflare\.com)$/i.test(host)
    );
  }

  function hasCloudDatabase() {
    return Boolean(
      window.BEST_XI_CLOUD &&
        typeof window.BEST_XI_CLOUD.isConfigured === 'function' &&
        window.BEST_XI_CLOUD.isConfigured()
    );
  }

  function getCurrentVoterKey() {
    if (state.dqdUser.uid) return `dqd:${state.dqdUser.uid}`;
    if (state.dqdUser.username) return `dqd_name:${state.dqdUser.username}`;
    if (state.dqdAuth.authorization) return `dqd_auth:${state.dqdAuth.authorization.slice(0, 48)}`;
    return `device:${PREVIEW_CLIENT_ID}`;
  }

  function extractAssetStem(relPath) {
    if (!relPath) return '';
    const clean = String(relPath).split('?')[0];
    const base = clean.slice(clean.lastIndexOf('/') + 1);
    return base.replace(/\.[a-z0-9]+$/i, '');
  }

  function extractAssetFile(relPath) {
    if (!relPath) return '';
    const clean = String(relPath).split('?')[0];
    return clean.slice(clean.lastIndexOf('/') + 1);
  }

  // 记录已完成后台 C++ 线程预解码的 240x240 视网膜超清头像 URL（未预热完成前始终直连 59ms 懂球帝国内 CDN，零空白等待）
  const readyHdAvatarMap = {};

  function getHdLocalAvatarUrl(c) {
    if (!c || !c.localAvatarUrl) return '';
    const base = resolveAssetUrl(c.localAvatarUrl);
    return base.includes('?') ? base : `${base}?v=2.4`;
  }

  function getCandidateAvatarFallbackSrc(c) {
    if (!c) return '';
    return getHdLocalAvatarUrl(c);
  }

  function getCandidateAvatarSrc(c) {
    if (!c) return '';
    if (c.id && readyHdAvatarMap[c.id]) return readyHdAvatarMap[c.id];
    // 首屏优先直连懂球帝国内 59ms 高速 CDN (150x150)，后台预解码完成后无感升级至 240x240 视网膜锐化 WebP
    if (c.avatarUrl) return c.avatarUrl;
    return getHdLocalAvatarUrl(c);
  }

  function getCandidatePosterAvatarSrc(c) {
    if (!c) return '';
    // Canvas 海报导出直接使用同源免跨域 240x240 超清锐化 WebP
    const hd = getHdLocalAvatarUrl(c);
    if (hd) return hd;
    return c.avatarUrl || '';
  }

  function getCandidateClubLogoSrc(c) {
    if (!c) return '';
    const stem = extractAssetStem(c.localClubLogoUrl);
    if (stem && DATA.badgeDataUris && DATA.badgeDataUris[stem]) {
      return DATA.badgeDataUris[stem];
    }
    if (c.clubLogoUrl) return c.clubLogoUrl;
    return c.localClubLogoUrl ? resolveAssetUrl(c.localClubLogoUrl) : '';
  }

  function getCandidateNationLogoSrc(c) {
    if (!c) return '';
    const stem = extractAssetStem(c.localNationLogoUrl);
    if (stem && DATA.badgeDataUris && DATA.badgeDataUris[stem]) {
      return DATA.badgeDataUris[stem];
    }
    if (c.nationLogoUrl) return c.nationLogoUrl;
    return c.localNationLogoUrl ? resolveAssetUrl(c.localNationLogoUrl) : '';
  }

  function getTrophyIconSrc(honorName) {
    const rel = DATA.trophyIcons && DATA.trophyIcons[honorName];
    if (!rel) return '';
    const fname = extractAssetFile(rel);
    const pack = window.BEST_XI_MEDIA_PACK;
    if (fname && pack && pack.trophies && pack.trophies[fname]) {
      return pack.trophies[fname];
    }
    return resolveAssetUrl(rel);
  }

  function buildAvatarImgAttrs(c, extraAttrs) {
    if (!c) return '';
    const src = getCandidateAvatarSrc(c);
    const fb = getCandidateAvatarFallbackSrc(c);
    const stem = extractAssetStem(c.localAvatarUrl) || (c.personId ? `p_${c.personId}` : '');
    return `src="${escapeHtml(src)}" data-ava-key="${escapeHtml(stem)}" data-fallback-src="${escapeHtml(fb)}" data-raw-src="${escapeHtml(c.avatarUrl || '')}" alt="${escapeHtml(c.name)}" decoding="async" ${extraAttrs || ''} onerror="window.__onDqdImgErr(this)"`;
  }

  function buildFallbackAvatarSvg(name) {
    const ch = String(name || '球员').slice(0, 2);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="#20242E"/><text x="48" y="55" text-anchor="middle" fill="#E7AD52" font-family="PingFang SC, sans-serif" font-size="24" font-weight="600">${ch}</text></svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  window.__onDqdBadgeErr = function (imgEl) {
    if (!imgEl) return;
    const fb = imgEl.getAttribute('data-fallback-src') || '';
    if (!imgEl.getAttribute('data-fb-tried') && fb && imgEl.getAttribute('src') !== fb) {
      imgEl.setAttribute('data-fb-tried', '1');
      imgEl.src = fb;
      return;
    }
    imgEl.style.display = 'none';
  };

  window.__onDqdImgErr = function (imgEl) {
    if (!imgEl) return;
    const step = Number(imgEl.getAttribute('data-err-step') || '0');
    const avaKey = imgEl.getAttribute('data-ava-key') || '';
    const packed = avaKey && window.BEST_XI_MEDIA_PACK && window.BEST_XI_MEDIA_PACK.avatars && window.BEST_XI_MEDIA_PACK.avatars[avaKey];
    const fb = packed || imgEl.getAttribute('data-fallback-src') || '';
    const raw = imgEl.getAttribute('data-raw-src') || '';
    if (step === 0 && fb && imgEl.getAttribute('src') !== fb) {
      imgEl.setAttribute('data-err-step', '1');
      imgEl.src = fb;
      return;
    }
    if (step <= 1 && raw && imgEl.getAttribute('src') !== raw) {
      imgEl.setAttribute('data-err-step', '2');
      imgEl.src = raw;
      return;
    }
    if (step <= 2) {
      imgEl.setAttribute('data-err-step', '3');
      imgEl.src = buildFallbackAvatarSvg(imgEl.getAttribute('alt') || '');
    }
  };

  function getOrCreateClientId() {
    try {
      let cid = localStorage.getItem(CLIENT_ID_KEY);
      if (!cid) {
        cid = 'bxi_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
        localStorage.setItem(CLIENT_ID_KEY, cid);
      }
      return cid;
    } catch (_) {
      return 'bxi_guest';
    }
  }
  const PREVIEW_CLIENT_ID = getOrCreateClientId();

  function emptyLineupMap() {
    const m = {};
    ALL_SLOTS.forEach((s) => {
      m[s.slotId] = null;
    });
    return m;
  }

  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  const START_ZERO_OFFLINE = Boolean(DEPLOY_CFG.startFromZeroWhenOffline);
  const defaultVotes = {};
  DATA.candidates.forEach((c) => {
    defaultVotes[c.id] = START_ZERO_OFFLINE ? 0 : c.initialVotes;
  });

  const saved = loadSaved();
  const rawHash = (location.hash || '').replace('#', '');

  function sanitizeLineupObj(rawObj) {
    if (!rawObj || typeof rawObj !== 'object') return null;
    const clean = emptyLineupMap();
    ALL_SLOTS.forEach((s) => {
      const cid = rawObj[s.slotId];
      if (cid && candidateMap[cid] && candidateMap[cid].line === s.line) {
        clean[s.slotId] = cid;
      }
    });
    return clean;
  }

  const state = {
    theme: 'dark',
    activePage: rawHash === 'rank' ? 'rank' : 'vote',
    stage: IS_PROD_VIEW ? 'voting' : saved.stage || 'voting',
    env: IS_IN_DQD_APP ? 'app_guest' : 'app_logged',
    dqdAuth: { inApp: IS_IN_DQD_APP, authorization: '', uuid: '' },
    dqdUser: { uid: '', username: '', avatar: '', isLogged: false },
    lineFilter: 'ALL',
    leaderboardTab: 'FW',
    focusedSlotId: null,
    draftLineup: sanitizeLineupObj(saved.draftLineup) || emptyLineupMap(),
    votedLineup:
      saved.votedLineup && Object.values(sanitizeLineupObj(saved.votedLineup) || {}).every(Boolean)
        ? sanitizeLineupObj(saved.votedLineup)
        : null,
    myReviewerNo: saved.myReviewerNo || null,
    votesById: Object.assign({}, defaultVotes, saved.votesById || {}),
    participantCount:
      saved.participantCount != null
        ? saved.participantCount
        : START_ZERO_OFFLINE
        ? 0
        : DATA.meta.baseParticipantCount,
    danmaku: JSON.parse(JSON.stringify(DATA.initialDanmaku || [])),
    articleId: resolveBoundArticleId(),
    bgmPlaying: false
  };

  (function restoreLineupFromQuery() {
    if (state.votedLineup) return;
    try {
      const params = new URLSearchParams(window.location.search || '');
      const raw = params.get('lineup') || '';
      if (!raw) return;
      const next = emptyLineupMap();
      const used = new Set();
      raw.split(',').forEach((pair) => {
        const [slotId, cid] = pair.split(':');
        const c = candidateMap[cid];
        if (slotId && Object.prototype.hasOwnProperty.call(next, slotId) && c && !used.has(cid)) {
          const slotDef = ALL_SLOTS.find((s) => s.slotId === slotId);
          if (slotDef && slotDef.line === c.line) {
            next[slotId] = cid;
            used.add(cid);
          }
        }
      });
      if (used.size > 0) {
        state.draftLineup = next;
        params.delete('lineup');
        const qs = params.toString();
        history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + (window.location.hash || ''));
      }
    } catch (_) {}
  })();

  function resolveBoundArticleId() {
    try {
      const params = new URLSearchParams(window.location.search || '');
      const aid = params.get('article_id') || params.get('articleId') || params.get('aid');
      if (aid && /^\d+$/.test(aid.trim())) return aid.trim();
    } catch (_) {}
    return (DATA.articleCommentConfig && DATA.articleCommentConfig.articleId) || '';
  }

  function persistState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          stage: state.stage,
          draftLineup: state.draftLineup,
          votedLineup: state.votedLineup,
          myReviewerNo: state.myReviewerNo,
          votesById: state.votesById,
          participantCount: state.participantCount
        })
      );
    } catch (_) {}
  }

  /* ==================== 工具函数 ==================== */
  function formatNumber(n) {
    return Number(n || 0).toLocaleString('en-US');
  }

  function formatWanVotes(n) {
    const v = Number(n || 0);
    if (v >= 10000) {
      return (v / 10000).toFixed(1) + '万票';
    }
    return formatNumber(v) + '票';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    const host = document.getElementById('toastContainer');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'dp-toast';
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 2200);
  }

  function getActiveLineup() {
    return state.votedLineup || state.draftLineup;
  }

  function hasVoted() {
    return Boolean(state.votedLineup);
  }

  function getPickedCount(lineCode) {
    const lineup = getActiveLineup();
    if (!lineCode) {
      return ALL_SLOTS.filter((s) => Boolean(lineup[s.slotId])).length;
    }
    return (SLOTS_BY_LINE[lineCode] || []).filter((sid) => Boolean(lineup[sid])).length;
  }

  function findCandidateSlot(candidateId, lineupObj) {
    const target = lineupObj || getActiveLineup();
    for (const s of ALL_SLOTS) {
      if (target[s.slotId] === candidateId) return s.slotId;
    }
    return null;
  }

  function getCandidatesByLineSorted(lineCode) {
    return DATA.candidates
      .filter((c) => c.line === lineCode)
      .slice()
      .sort((a, b) => (state.votesById[b.id] || 0) - (state.votesById[a.id] || 0));
  }

  function computeLiveFanBestXi() {
    const topFW = getCandidatesByLineSorted('FW').slice(0, 3);
    const topMF = getCandidatesByLineSorted('MF').slice(0, 3);
    const topDF = getCandidatesByLineSorted('DF').slice(0, 4);
    const topGK = getCandidatesByLineSorted('GK').slice(0, 1);
    const topCoach = getCandidatesByLineSorted('COACH').slice(0, 1);

    function assignSmartSlots(players, slotIds) {
      const assigned = {};
      const remaining = players.slice();
      remaining.slice().forEach((p) => {
        if (p.preferredSlot && slotIds.includes(p.preferredSlot) && !assigned[p.preferredSlot]) {
          assigned[p.preferredSlot] = p;
          remaining.splice(remaining.indexOf(p), 1);
        }
      });
      slotIds.forEach((sid) => {
        if (!assigned[sid] && remaining.length > 0) {
          assigned[sid] = remaining.shift();
        }
      });
      return assigned;
    }

    return {
      slots: {
        ...assignSmartSlots(topFW, SLOTS_BY_LINE.FW),
        ...assignSmartSlots(topMF, SLOTS_BY_LINE.MF),
        ...assignSmartSlots(topDF, SLOTS_BY_LINE.DF),
        GK: topGK[0] || null,
        COACH: topCoach[0] || null
      }
    };
  }

  /* ==================== 懂球帝官方球员库实时头像同步 ==================== */
  async function syncLiveDqdAvatars(forceRefresh = false) {
    if (!hasLocalPythonApi()) return;
    try {
      const url = resolveApiUrl(`/api/dqd/roster${forceRefresh ? '?refresh=1' : ''}`);
      const resp = await fetch(url, { cache: 'no-store' });
      if (!resp.ok) return;
      const payload = await resp.json();
      const map = (payload && payload.players) || {};
      let updated = 0;
      DATA.candidates.forEach((c) => {
        const remote = map[String(c.personId)] || map[String(c.rawPersonId)];
        if (!remote) return;
        if (remote.avatarUrl) c.avatarUrl = remote.avatarUrl;
        if (remote.clubLogoUrl) c.clubLogoUrl = remote.clubLogoUrl;
        if (remote.nationLogoUrl) c.nationLogoUrl = remote.nationLogoUrl;
        updated++;
      });
      if (forceRefresh) {
        renderAll();
        showToast(`已从懂球帝球员库刷新 ${updated} 位候选头像`);
      } else if (updated > 0) {
        renderAll();
      }
    } catch (_) {}
  }

  /* ==================== 懂球帝端内 JSBridge 账号识别与投票服务通信 ==================== */
  function buildAuthHeaders() {
    const h = {
      'Content-Type': 'application/json',
      'X-Preview-Client-Id': PREVIEW_CLIENT_ID
    };
    if (state.dqdAuth.authorization) h['X-DQD-Authorization'] = state.dqdAuth.authorization;
    if (state.dqdAuth.uuid) h['X-DQD-UUID'] = state.dqdAuth.uuid;
    if (state.dqdUser.uid) h['X-DQD-UID'] = String(state.dqdUser.uid);
    if (state.dqdUser.username) h['X-DQD-Username'] = encodeURIComponent(state.dqdUser.username);
    return h;
  }

  function applyBridgeUser(detail) {
    if (!detail) return;
    state.dqdUser.uid = detail.uid || '';
    state.dqdUser.username = detail.username || '';
    state.dqdUser.avatar = detail.avatar || '';
    state.dqdUser.isLogged = Boolean(detail.isLogged);
    if (detail.authorization) state.dqdAuth.authorization = detail.authorization;
    if (detail.uuid) state.dqdAuth.uuid = detail.uuid;
    if (state.dqdUser.isLogged) {
      state.env = 'app_logged';
    }
    renderHeaderMeta();
    fetchRemoteVoteState();
  }

  window.addEventListener('dqd:user-info', (ev) => {
    if (ev && ev.detail) applyBridgeUser(ev.detail);
  });
  if (window.__dqd_user) {
    applyBridgeUser(window.__dqd_user);
  }

  async function fetchRemoteVoteState() {
    if (hasCloudDatabase()) {
      try {
        const data = await window.BEST_XI_CLOUD.fetchState(getCurrentVoterKey());
        if (data && data.ok) {
          if (data.votesById && typeof data.votesById === 'object') {
            Object.keys(data.votesById).forEach((cid) => {
              if (candidateMap[cid]) {
                state.votesById[cid] = Number(data.votesById[cid] || 0);
              }
            });
          }
          if (typeof data.participantCount === 'number') {
            state.participantCount = data.participantCount;
          }
          if (data.votingClosed) {
            state.stage = 'finale';
          }
          if (data.myLineup && typeof data.myLineup === 'object') {
            const cleanVoted = sanitizeLineupObj(data.myLineup);
            if (cleanVoted && Object.values(cleanVoted).every(Boolean)) {
              state.votedLineup = cleanVoted;
              state.draftLineup = Object.assign(emptyLineupMap(), cleanVoted);
              if (data.reviewerNo) state.myReviewerNo = data.reviewerNo;
            }
          }
          persistState();
          renderAll();
          return;
        }
      } catch (_) {}
    }

    if (!hasLocalPythonApi()) return;
    try {
      const resp = await fetch(resolveApiUrl('/api/vote-state'), {
        method: 'GET',
        headers: buildAuthHeaders(),
        cache: 'no-store'
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (!data || !data.ok) return;
      if (data.votesById && typeof data.votesById === 'object') {
        Object.keys(data.votesById).forEach((cid) => {
          if (candidateMap[cid]) {
            state.votesById[cid] = Number(data.votesById[cid] || 0);
          }
        });
      }
      if (typeof data.participantCount === 'number') {
        state.participantCount = data.participantCount;
      }
      if (data.votingClosed) {
        state.stage = 'finale';
      }
      if (data.myLineup && typeof data.myLineup === 'object') {
        const cleanVoted = sanitizeLineupObj(data.myLineup);
        if (cleanVoted && Object.values(cleanVoted).every(Boolean)) {
          state.votedLineup = cleanVoted;
          state.draftLineup = Object.assign(emptyLineupMap(), cleanVoted);
          if (data.reviewerNo) state.myReviewerNo = data.reviewerNo;
        }
      }
      persistState();
      renderAll();
    } catch (_) {}
  }

  /* ==================== 渲染引擎 ==================== */
  function renderHeaderMeta() {
    const partEl = document.getElementById('statParticipants');
    if (partEl) partEl.textContent = formatNumber(state.participantCount);

    const bindChip = document.getElementById('btnUserBindChip');
    if (bindChip) {
      if (state.dqdUser.isLogged && state.dqdUser.username) {
        bindChip.className = 'dp-user-bind-chip is-bound';
        bindChip.textContent = `✓ 已绑定 @${state.dqdUser.username}`;
      } else if (IS_IN_DQD_APP || (!IS_PROD_VIEW && state.env === 'app_guest')) {
        bindChip.className = 'dp-user-bind-chip is-unlogged';
        bindChip.textContent = '登录懂球帝账号 ›';
      } else {
        bindChip.className = 'dp-user-bind-chip hidden';
      }
    }

    const totalPicked = getPickedCount();
    const badge = document.getElementById('navPickBadge');
    if (badge) {
      if (hasVoted()) {
        badge.className = 'dp-badge-red din-num';
        badge.textContent = '已投';
      } else if (totalPicked > 0) {
        badge.className = 'dp-badge-red din-num';
        badge.textContent = `${totalPicked}/12`;
      } else {
        badge.className = 'dp-badge-red din-num hidden';
      }
    }
  }

  function renderPitchStage() {
    const host = document.getElementById('pitchNodesHost');
    const coachHost = document.getElementById('coachSlotHost');
    if (!host || !coachHost) return;

    const lineup = getActiveLineup();
    const locked = hasVoted() || state.stage === 'finale';
    const pickedTotal = getPickedCount();

    const btnClr = document.getElementById('btnClearLineup');
    if (btnClr) btnClr.classList.toggle('hidden', locked || pickedTotal === 0);

    // 1. 模块内顶部：年度最佳主帅席（无右侧选主帅按钮、无已选计数）
    const coachId = lineup.COACH;
    const coach = coachId ? candidateMap[coachId] : null;
    if (!coach && pickedTotal === 0 && !state.focusedSlotId && coachHost.dataset.ssr === '1' && host.dataset.ssr === '1') {
      coachHost.removeAttribute('data-ssr');
      host.removeAttribute('data-ssr');
      return;
    }
    coachHost.removeAttribute('data-ssr');
    host.removeAttribute('data-ssr');
    coachHost.className = `dp-coach-bar${coach ? ' is-filled' : ''}`;
    if (!coach) {
      coachHost.innerHTML = `
        <div class="dp-coach-left">
          <div class="dp-coach-ava"><span class="dp-pnode-plus">+</span></div>
          <div class="dp-coach-info">
            <div class="dp-coach-role-tag">年度最佳主帅</div>
            <div class="dp-coach-empty-txt">点击选择年度最佳主帅</div>
          </div>
        </div>
      `;
    } else {
      coachHost.innerHTML = `
        <div class="dp-coach-left">
          <div class="dp-coach-ava">
            <div class="dp-coach-ava-clip">
              <img ${buildAvatarImgAttrs(coach)} />
            </div>
            ${!locked ? '<button type="button" class="dp-pnode-remove" data-remove-slot="COACH" aria-label="移除">✕</button>' : ''}
          </div>
          <div class="dp-coach-info">
            <div class="dp-coach-name">${escapeHtml(coach.name)}</div>
          </div>
        </div>
      `;
    }

    // 2. 模块内下方：11人战术球场（空头像框无小标注）
    host.innerHTML = PITCH_SLOTS.map((slot) => {
      const cid = lineup[slot.slotId];
      const player = cid ? candidateMap[cid] : null;
      const isFocused = state.focusedSlotId === slot.slotId;

      if (!player) {
        return `
          <div class="dp-pnode is-empty${isFocused ? ' is-focused' : ''}"
               style="left:${slot.x}%;top:${slot.y}%;"
               data-slot-id="${slot.slotId}">
            <div class="dp-pnode-circle">
              <span class="dp-pnode-plus">+</span>
            </div>
          </div>
        `;
      }

      return `
        <div class="dp-pnode is-filled${hasVoted() ? ' is-voted' : ''}${isFocused ? ' is-focused' : ''}"
             style="left:${slot.x}%;top:${slot.y}%;"
             data-slot-id="${slot.slotId}">
          <div class="dp-pnode-circle">
            <div class="dp-pnode-avatar-wrap">
              <img ${buildAvatarImgAttrs(player, 'class="dp-pnode-avatar"')} />
            </div>
            ${
              !locked
                ? `<button type="button" class="dp-pnode-remove" data-remove-slot="${slot.slotId}" aria-label="移除">✕</button>`
                : ''
            }
          </div>
          <span class="dp-pnode-label">${escapeHtml(player.name)}</span>
        </div>
      `;
    }).join('');
  }

  function renderFilterChipsAndDock() {
    LINE_ORDER.forEach((lc) => {
      const el = document.getElementById(`chipCount${lc}`);
      if (el) {
        el.textContent = `${getPickedCount(lc)}/${LINE_META[lc].limit}`;
      }
    });

    document.querySelectorAll('#positionFilters .dp-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.line === state.lineFilter);
    });

    const dockPills = document.getElementById('dockLinePills');
    if (dockPills) {
      dockPills.innerHTML = LINE_ORDER.map((lc) => {
        const cnt = getPickedCount(lc);
        const lim = LINE_META[lc].limit;
        const done = cnt >= lim;
        return `
          <button type="button" class="dp-line-pill${done ? ' done' : ''}" data-dock-line="${lc}">
            <span class="lp-name">${LINE_META[lc].name}</span>
            <span class="lp-cnt">${cnt}/${lim}</span>
          </button>
        `;
      }).join('');
    }

    const submitBtn = document.getElementById('btnSubmitBallot');
    const submitTxt = document.getElementById('submitMainText');
    if (submitBtn && submitTxt) {
      const total = getPickedCount();
      submitBtn.disabled = false;
      if (hasVoted()) {
        submitBtn.className = 'dp-primary-capsule is-poster-ready';
        submitTxt.textContent = '已投 · 查看海报';
      } else if (state.stage === 'finale') {
        submitBtn.className = 'dp-primary-capsule';
        submitTxt.textContent = '查看最终最佳阵';
      } else if (total < 12) {
        submitBtn.className = 'dp-primary-capsule is-incomplete';
        submitTxt.textContent = `还差 ${12 - total} 人 · 继续选`;
      } else {
        submitBtn.className = 'dp-primary-capsule';
        submitTxt.textContent = '提交我的最佳阵';
      }
    }
  }

  function computeCardBtnState(isPicked) {
    if (hasVoted()) {
      return {
        btnClass: isPicked ? 'dp-vote-btn picked' : 'dp-vote-btn voted',
        btnLabel: isPicked ? '✓ 已投' : '未选'
      };
    }
    if (state.stage === 'finale') {
      return { btnClass: 'dp-vote-btn voted', btnLabel: '已截止' };
    }
    if (isPicked) {
      return { btnClass: 'dp-vote-btn picked', btnLabel: '✓ 已选' };
    }
    return { btnClass: 'dp-vote-btn', btnLabel: '+ 选TA' };
  }

  function buildCandidateCardHtml(c, idx, locked) {
    const slotInLineup = findCandidateSlot(c.id);
    const isPicked = Boolean(slotInLineup);
    const votes = state.votesById[c.id] || 0;
    const clubSrc = getCandidateClubLogoSrc(c);
    const clubFb = c.localClubLogoUrl ? resolveAssetUrl(c.localClubLogoUrl) : '';
    const natSrc = getCandidateNationLogoSrc(c);
    const natFb = c.localNationLogoUrl ? resolveAssetUrl(c.localNationLogoUrl) : '';
    const aura = /^#[0-9a-f]{6}$/i.test(c.color || '') ? `${c.color}48` : 'rgba(231,173,82,0.22)';
    const { btnClass, btnLabel } = computeCardBtnState(isPicked);
    const lazyTail = idx >= 10 ? ' loading="lazy"' : '';
    const prioAttr =
      idx < 6
        ? 'class="dp-pcard-avatar-img" fetchpriority="high"'
        : `class="dp-pcard-avatar-img"${lazyTail}`;

    return `
      <article class="dp-player-card${isPicked ? ' is-picked' : ''}" data-cid="${c.id}">
        <div class="dp-pcard-stage" style="--club-aura:${aura};" data-open-detail="${c.id}">
          ${
            natSrc
              ? `<img src="${escapeHtml(natSrc)}" data-fallback-src="${escapeHtml(natFb)}" alt="" class="dp-pcard-flag-bg" decoding="async"${lazyTail} onerror="window.__onDqdBadgeErr(this)" />`
              : ''
          }
          ${
            clubSrc
              ? `<img src="${escapeHtml(clubSrc)}" data-fallback-src="${escapeHtml(clubFb)}" alt="" class="dp-pcard-crest-bg" decoding="async"${lazyTail} onerror="window.__onDqdBadgeErr(this)" />`
              : ''
          }
          <div class="dp-pcard-avatar-ring">
            <div class="dp-pcard-avatar-inner">
              <img ${buildAvatarImgAttrs(c, prioAttr)} />
            </div>
          </div>
        </div>

        <div class="dp-pcard-body" data-open-detail="${c.id}">
          <div class="dp-pcard-name-row">
            <h3 class="dp-pcard-name">${escapeHtml(c.name)}</h3>
          </div>
          <p class="dp-pcard-stat">${escapeHtml(c.statHeadline)}</p>
          <button type="button" class="dp-honor-btn" data-open-detail="${c.id}">
            <span>${c.line === 'COACH' ? '执教战绩及荣誉' : '全年数据及荣誉'}</span>
            <span class="dp-honor-arrow" aria-hidden="true">›</span>
          </button>
        </div>

        <div class="dp-pcard-foot">
          <div class="dp-vote-mainline">
            <span class="dp-vote-num din-num">${formatNumber(votes)}</span>
            <span class="dp-vote-unit">票</span>
          </div>
          <button type="button" class="${btnClass}" data-pick-btn="${c.id}" ${locked && !isPicked ? 'disabled' : ''}>
            ${btnLabel}
          </button>
        </div>
      </article>
    `;
  }

  function updateCardInPlace(card, c, locked) {
    const isPicked = Boolean(findCandidateSlot(c.id));
    const votes = state.votesById[c.id] || 0;
    const { btnClass, btnLabel } = computeCardBtnState(isPicked);
    card.classList.toggle('is-picked', isPicked);
    const voteEl = card.querySelector('.dp-vote-num');
    if (voteEl) voteEl.textContent = formatNumber(votes);
    const btnEl = card.querySelector('[data-pick-btn]');
    if (btnEl) {
      btnEl.className = btnClass;
      btnEl.textContent = btnLabel;
      btnEl.disabled = Boolean(locked && !isPicked);
    }
  }

  function renderCandidateGrid() {
    const grid = document.getElementById('candidateGrid');
    if (!grid) return;

    const list =
      state.lineFilter === 'ALL'
        ? DATA.candidates
        : DATA.candidates.filter((c) => c.line === state.lineFilter);

    const locked = hasVoted() || state.stage === 'finale';
    const renderKey = list.map((c) => c.id).join(',');

    // 1. 首屏 SSR 预渲染节点零抖动复用：保留首屏前 8 张卡片，分两小帧平滑挂载后续卡片（每帧 <2ms，确保打开与滑动零卡顿）
    if (grid.dataset.ssr === '1' && state.lineFilter === 'ALL' && grid.children.length > 0) {
      grid.removeAttribute('data-ssr');
      grid.dataset.renderKey = renderKey;
      const ssrCount = grid.children.length;
      for (let i = 0; i < ssrCount && i < list.length; i++) {
        updateCardInPlace(grid.children[i], list[i], locked);
      }
      if (ssrCount < list.length) {
        const mid = Math.min(list.length, ssrCount + 16);
        requestAnimationFrame(() => {
          if (grid.dataset.renderKey !== renderKey || grid.children.length !== ssrCount) return;
          const chunk1 = list
            .slice(ssrCount, mid)
            .map((c, idx) => buildCandidateCardHtml(c, ssrCount + idx, hasVoted() || state.stage === 'finale'))
            .join('');
          grid.insertAdjacentHTML('beforeend', chunk1);
          if (mid < list.length) {
            setTimeout(() => {
              if (grid.dataset.renderKey !== renderKey || grid.children.length !== mid) return;
              const chunk2 = list
                .slice(mid)
                .map((c, idx) => buildCandidateCardHtml(c, mid + idx, hasVoted() || state.stage === 'finale'))
                .join('');
              grid.insertAdjacentHTML('beforeend', chunk2);
            }, 60);
          }
        });
      }
      return;
    }

    // 2. 若候选顺序未变，仅原位更新票数与按钮状态，绝不销毁重建 <img> 节点
    if (grid.dataset.renderKey === renderKey && grid.children.length === list.length) {
      for (let i = 0; i < list.length; i++) {
        updateCardInPlace(grid.children[i], list[i], locked);
      }
      return;
    }

    grid.removeAttribute('data-ssr');
    grid.dataset.renderKey = renderKey;
    grid.innerHTML = list.map((c, idx) => buildCandidateCardHtml(c, idx, locked)).join('');
  }

  /* ==================== 模块 2：实时榜单渲染（年度MVP同款单行热评 + 金属三甲台 + 黑曜榜单） ==================== */
  let lastDanmakuSig = '';
  function renderDanmaku() {
    const vp = document.getElementById('danmakuViewport');
    if (!vp) return;
    const list = state.danmaku && state.danmaku.length ? state.danmaku : DATA.initialDanmaku;
    const sig = list.map((d) => `${d.id}:${d.text}`).join('|');
    if (vp.dataset.sig === sig && sig === lastDanmakuSig && vp.children.length > 0) {
      return;
    }
    lastDanmakuSig = sig;
    vp.dataset.sig = sig;

    const doubled = [...list, ...list];
    vp.innerHTML = `<div class="dm-track">${doubled
      .map(
        (d) => `
        <div class="dm-bubble">
          ${d.user ? `<span class="dm-user">@${escapeHtml(d.user)}</span>` : ''}
          <span>${escapeHtml(d.text)}</span>
        </div>`
      )
      .join('')}</div>`;
  }

  function renderRankPage() {
    const liveXi = computeLiveFanBestXi();
    const livePitch = document.getElementById('liveBestXiPitch');
    const liveCoachEl = document.getElementById('liveBestXiCoach');

    if (liveCoachEl) {
      const topCoach = liveXi.slots.COACH;
      if (topCoach) {
        const cv = state.votesById[topCoach.id] || 0;
        liveCoachEl.innerHTML = `
          <div style="display:flex;align-items:center;gap:10px;min-width:0;cursor:pointer;" data-open-detail="${topCoach.id}">
            <img ${buildAvatarImgAttrs(topCoach, 'style="width:36px;height:36px;border-radius:50%;object-fit:cover;border:1.5px solid #E7AD52;flex-shrink:0;"')} />
            <div style="font-size:13.5px;font-weight:600;color:#FFFFFF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(topCoach.name)}</div>
          </div>
          <span class="din-num" style="color:#E7AD52;font-weight:700;font-size:13.5px;flex-shrink:0;">${formatNumber(cv)} 票</span>
        `;
      }
    }

    if (livePitch) {
      const svgBg = `
        <svg class="dp-pitch-lines-svg" viewBox="0 0 340 336" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="168" x2="340" y2="168" stroke="rgba(231,173,82,0.14)" stroke-width="1"/>
          <circle cx="170" cy="168" r="34" fill="none" stroke="rgba(231,173,82,0.14)" stroke-width="1"/>
          <rect x="96" y="0" width="148" height="44" fill="none" stroke="rgba(231,173,82,0.13)" stroke-width="1"/>
          <rect x="96" y="292" width="148" height="44" fill="none" stroke="rgba(231,173,82,0.13)" stroke-width="1"/>
        </svg>
      `;
      const nodesHtml = PITCH_SLOTS.map((slot) => {
        const p = liveXi.slots[slot.slotId];
        if (!p) return '';
        const v = state.votesById[p.id] || 0;
        return `
          <div class="dp-live-node" style="left:${slot.x}%;top:${slot.y}%;" data-open-detail="${p.id}">
            <div class="dp-live-node-ava">
              <img ${buildAvatarImgAttrs(p)} />
            </div>
            <span class="dp-live-node-name">${escapeHtml(p.name)}</span>
            <span class="dp-live-node-votes">${formatWanVotes(v)}</span>
          </div>
        `;
      }).join('');
      livePitch.innerHTML = svgBg + nodesHtml;
    }

    document.querySelectorAll('#leaderboardTabs .dp-seg-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === state.leaderboardTab);
    });

    const tabLine = state.leaderboardTab;
    const cutoff = LINE_META[tabLine].limit;
    const sorted = getCandidatesByLineSorted(tabLine);
    const maxVotes = Math.max(1, state.votesById[sorted[0]?.id] || 1);

    const noticeEl = document.getElementById('rankCutoffNotice');
    if (noticeEl) {
      noticeEl.innerHTML = `
        <span><i class="dp-lg-dot"></i>${LINE_META[tabLine].name}得票前 <b class="din-num">${cutoff}</b> 名入选${tabLine === 'COACH' ? '年度最佳主帅' : '年度最佳阵容'}</span>
      `;
    }

    // 年度MVP同款金属质感三甲领奖台 (NO.2 | NO.1 | NO.3)
    const podiumEl = document.getElementById('podiumContainer');
    if (podiumEl && sorted.length >= 3) {
      const order = [
        { item: sorted[1], rk: 2 },
        { item: sorted[0], rk: 1 },
        { item: sorted[2], rk: 3 }
      ];
      podiumEl.innerHTML = order
        .map(({ item, rk }) => {
          const v = state.votesById[item.id] || 0;
          const isMyVote = Boolean(findCandidateSlot(item.id));
          return `
            <div class="dp-pod-card place-${rk}" data-open-detail="${item.id}">
              <div class="dp-pod-top-badges">
                <span class="dp-pod-badge">${state.stage === 'finale' && rk === 1 ? '👑 NO.1' : `NO.${rk}`}</span>
                ${isMyVote ? `<span class="dp-qualify-chip">已选</span>` : ''}
              </div>
              <div class="dp-pod-ava">
                <img ${buildAvatarImgAttrs(item)} />
              </div>
              <div class="dp-pod-name">${escapeHtml(item.name)}</div>
              <div class="dp-pod-score">${formatWanVotes(v)}</div>
              <div class="dp-pod-sub">${escapeHtml(item.club)}</div>
            </div>
          `;
        })
        .join('');
    }

    // 年度MVP同款 04 名起黑曜排行榜列表（不与三甲台重复）
    const listHost = document.getElementById('rankListContainer');
    if (listHost) {
      const rest = sorted.slice(3);
      listHost.innerHTML = rest
        .map((c, idx) => {
          const rk = idx + 4;
          const v = state.votesById[c.id] || 0;
          const pct = v > 0 ? Math.max(5, Math.round((v / maxVotes) * 100)) : 0;
          const inXi = rk <= cutoff;
          const isMyVote = Boolean(findCandidateSlot(c.id));
          const clubSrc = getCandidateClubLogoSrc(c);
          return `
            <div class="dp-rank-row${inXi ? ' is-qualify' : ''}" data-open-detail="${c.id}">
              <span class="dp-rank-no">${String(rk).padStart(2, '0')}</span>
              <div class="dp-rank-ava">
                <img ${buildAvatarImgAttrs(c)} />
              </div>
              <div class="dp-rank-main">
                <div class="dp-rank-top">
                  <div class="dp-rank-name-wrap">
                    <span class="dp-rank-name">${escapeHtml(c.name)}</span>
                    ${clubSrc ? `<img src="${escapeHtml(clubSrc)}" alt="" class="dp-rank-club-crest" decoding="async" onerror="this.style.display='none'" />` : ''}
                    ${inXi ? `<span class="dp-qualify-chip">入围</span>` : ''}
                    ${isMyVote ? `<span class="dp-qualify-chip">已选</span>` : ''}
                  </div>
                  <div class="dp-rank-votes-col">
                    <span class="dp-rank-votes">${formatNumber(v)} 票</span>
                  </div>
                </div>
                <div class="dp-rank-bar-track">
                  <div class="dp-rank-bar-fill${inXi ? '' : ' muted'}" style="width:${pct}%;"></div>
                </div>
              </div>
            </div>
          `;
        })
        .join('');
    }
  }

  function renderAll() {
    document.documentElement.setAttribute('data-theme', 'dark');
    renderHeaderMeta();
    if (state.activePage === 'rank') {
      renderDanmaku();
      renderRankPage();
    } else {
      renderPitchStage();
      renderFilterChipsAndDock();
      renderCandidateGrid();
    }

    document.querySelectorAll('#pageNavTabs .dp-top-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.page === state.activePage);
    });
    document.getElementById('pageVote')?.classList.toggle('hidden', state.activePage !== 'vote');
    document.getElementById('pageRank')?.classList.toggle('hidden', state.activePage !== 'rank');
    document.getElementById('votingDock')?.classList.toggle('hidden', state.activePage !== 'vote');
  }

  /* ==================== 选人 / 换人交互逻辑 ==================== */
  function placeCandidateIntoSlot(candidateId, targetSlotId) {
    if (hasVoted() || state.stage === 'finale') return;
    const c = candidateMap[candidateId];
    const slotDef = ALL_SLOTS.find((s) => s.slotId === targetSlotId);
    if (!c || !slotDef || c.line !== slotDef.line) return;

    const prevSlot = findCandidateSlot(candidateId, state.draftLineup);
    const prevOccupant = state.draftLineup[targetSlotId];
    if (prevSlot && prevSlot !== targetSlotId) {
      state.draftLineup[prevSlot] = prevOccupant || null;
    }
    state.draftLineup[targetSlotId] = candidateId;
    state.focusedSlotId = null;
    persistState();
    renderAll();
    showToast(`已选入 ${c.name}`);
  }

  function handleCardPickClick(candidateId) {
    if (hasVoted()) {
      openSharePosterModal('ballot');
      return;
    }
    if (state.stage === 'finale') {
      showToast('本次年度最佳阵容投票已揭晓');
      return;
    }
    const c = candidateMap[candidateId];
    if (!c) return;

    const existingSlot = findCandidateSlot(candidateId, state.draftLineup);
    if (existingSlot) {
      state.draftLineup[existingSlot] = null;
      persistState();
      renderAll();
      showToast(`已撤下 ${c.name}`);
      return;
    }

    const lineSlots = SLOTS_BY_LINE[c.line] || [];
    const emptySlot =
      c.preferredSlot && lineSlots.includes(c.preferredSlot) && !state.draftLineup[c.preferredSlot]
        ? c.preferredSlot
        : lineSlots.find((sid) => !state.draftLineup[sid]);

    if (emptySlot) {
      placeCandidateIntoSlot(candidateId, emptySlot);
      return;
    }

    if (lineSlots.length === 1) {
      placeCandidateIntoSlot(candidateId, lineSlots[0]);
      return;
    }
    openSwapTargetModal(c, lineSlots);
  }

  function openModal(html) {
    const mask = document.getElementById('modalBackdrop');
    const body = document.getElementById('modalBody');
    if (!mask || !body) return;
    body.onclick = null;
    body.innerHTML = html;
    mask.classList.remove('hidden');
  }

  function closeModal() {
    const mask = document.getElementById('modalBackdrop');
    if (mask) mask.classList.add('hidden');
    state.focusedSlotId = null;
    renderPitchStage();
  }

  function openSlotPickerModal(slotId) {
    const slotDef = ALL_SLOTS.find((s) => s.slotId === slotId);
    if (!slotDef) return;
    const locked = hasVoted() || state.stage === 'finale';
    const currentCid = getActiveLineup()[slotId];

    if (locked && currentCid) {
      openCandidateDetailModal(currentCid);
      return;
    }
    if (locked) return;

    state.focusedSlotId = slotId;
    renderPitchStage();

    const pool = getCandidatesByLineSorted(slotDef.line);
    const html = `
      <div class="dp-picker-head">
        <div class="dp-picker-title">选择${LINE_META[slotDef.line].name}</div>
      </div>
      <div class="dp-picker-list">
        ${pool
          .map((c) => {
            const occupiedSlot = findCandidateSlot(c.id, state.draftLineup);
            const isHere = occupiedSlot === slotId;
            const otherPicked = Boolean(occupiedSlot && !isHere);
            const votes = state.votesById[c.id] || 0;
            return `
              <div class="dp-picker-item${isHere ? ' is-here' : ''}">
                <div class="dp-picker-ava" data-open-detail="${c.id}">
                  <img ${buildAvatarImgAttrs(c)} />
                </div>
                <div class="dp-picker-info" data-open-detail="${c.id}">
                  <div class="dp-picker-name-line">
                    <span class="dp-picker-name">${escapeHtml(c.name)}</span>
                    <span class="dp-picker-club">${escapeHtml(c.club)}</span>
                  </div>
                  <div class="dp-picker-stat">${escapeHtml(c.statHeadline)}</div>
                  <div class="dp-picker-votes"><span class="din-num">${formatNumber(votes)}</span> 票</div>
                </div>
                <button type="button" class="dp-picker-btn${isHere ? ' current' : ''}" data-assign-slot="${slotId}" data-assign-cid="${c.id}">
                  ${isHere ? '✓ 当前' : otherPicked ? '调换至此' : '选择'}
                </button>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
    openModal(html);
  }

  function openSwapTargetModal(newCandidate, lineSlots) {
    const html = `
      <div class="dp-picker-head">
        <div class="dp-picker-title">${LINE_META[newCandidate.line].name}已选满 ${lineSlots.length} 人 · 请选择替换人选</div>
      </div>
      <div class="dp-picker-list">
        ${lineSlots
          .map((sid) => {
            const oldP = candidateMap[state.draftLineup[sid]];
            return `
              <div class="dp-picker-item">
                <div class="dp-picker-ava">
                  ${oldP ? `<img ${buildAvatarImgAttrs(oldP)} />` : ''}
                </div>
                <div class="dp-picker-info">
                  <div class="dp-picker-name-line">
                    <span class="dp-picker-name">${oldP ? escapeHtml(oldP.name) : '空位'}</span>
                  </div>
                  <div class="dp-picker-stat">${oldP ? escapeHtml(oldP.club + ' · ' + oldP.statHeadline) : ''}</div>
                </div>
                <button type="button" class="dp-picker-btn" data-assign-slot="${sid}" data-assign-cid="${newCandidate.id}">替换TA</button>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
    openModal(html);
  }

  /* ==================== 全年数据及荣誉三栏弹窗（对齐 2026年度MVP ref_mvp_modal.png · 俱乐部/国家队独立量纲） ==================== */
  const RADAR_SCOPE_BENCHMARKS = (function computeScopeBenchmarks() {
    const out = { club: {}, nt: {} };
    ['FW', 'MF', 'DF', 'GK'].forEach((line) => {
      const lineItems = DATA.candidates.filter((c) => c.line === line && c.annualSplit);
      ['club', 'nt'].forEach((scope) => {
        const statsList = lineItems.map((c) => c.annualSplit[scope]).filter(Boolean);
        const rangeOf = (getter) => {
          const vals = statsList.map(getter).map((v) => Number(v || 0));
          return {
            min: vals.length ? Math.min(...vals) : 0,
            max: vals.length ? Math.max(...vals) : 1
          };
        };
        out[scope][line] = {
          apps: rangeOf((s) => s.apps),
          starts: rangeOf((s) => s.starts),
          goals: rangeOf((s) => s.goals),
          assists: rangeOf((s) => s.assists),
          ga: rangeOf((s) => Number(s.goals || 0) + Number(s.assists || 0)),
          keyPasses: rangeOf((s) => s.keyPasses),
          xg: rangeOf((s) => s.xg),
          dribblesWon: rangeOf((s) => s.dribblesWon),
          passAccuracy: rangeOf((s) => s.passAccuracy),
          ballRecovery: rangeOf((s) => s.ballRecovery),
          tackles: rangeOf((s) => s.tackles),
          clearances: rangeOf((s) => s.clearances),
          cleanSheets: rangeOf((s) => s.cleanSheets),
          saves: rangeOf((s) => s.saves),
          boxSaves: rangeOf((s) => s.boxSaves),
          rating: rangeOf((s) => s.rating)
        };
      });
    });
    return out;
  })();

  function normalizeScopeAxis(val, rangeObj, isRate) {
    const v = Number(val || 0);
    if (!rangeObj || rangeObj.max <= 0) return 0.22;
    if (isRate) {
      if (v <= 0) return 0.20;
      const span = Math.max(0.01, rangeObj.max - rangeObj.min);
      const low = rangeObj.min - span * 0.35;
      const high = rangeObj.max + span * 0.12;
      const ratio = (v - low) / Math.max(0.01, high - low);
      return Math.min(0.98, Math.max(0.32, ratio));
    }
    if (v <= 0) return 0.18;
    const ratio = v / rangeObj.max;
    return Math.min(0.98, Math.max(0.24, 0.20 + 0.78 * ratio));
  }

  function getCandidateDimsForScope(candidate, scopeData, scopeKey) {
    const bm = (RADAR_SCOPE_BENCHMARKS[scopeKey] && RADAR_SCOPE_BENCHMARKS[scopeKey][candidate.line]) || {};
    if (candidate.line === 'FW') {
      return [
        { key: 'apps', label: '出场数', display: String(scopeData.apps), raw: Number(scopeData.apps || 0), norm: normalizeScopeAxis(scopeData.apps, bm.apps, false) },
        { key: 'starts', label: '首发数', display: String(scopeData.starts), raw: Number(scopeData.starts || 0), norm: normalizeScopeAxis(scopeData.starts, bm.starts, false) },
        { key: 'goals', label: '进球', display: String(scopeData.goals), raw: Number(scopeData.goals || 0), norm: normalizeScopeAxis(scopeData.goals, bm.goals, false), accent: true },
        { key: 'assists', label: '助攻', display: String(scopeData.assists), raw: Number(scopeData.assists || 0), norm: normalizeScopeAxis(scopeData.assists, bm.assists, false), accent: true },
        { key: 'keyPasses', label: '关键传球', display: String(scopeData.keyPasses), raw: Number(scopeData.keyPasses || 0), norm: normalizeScopeAxis(scopeData.keyPasses, bm.keyPasses, false) },
        { key: 'xg', label: '预期进球', display: Number(scopeData.xg || 0).toFixed(2), raw: Number(scopeData.xg || 0), norm: normalizeScopeAxis(scopeData.xg, bm.xg, false) },
        { key: 'dribblesWon', label: '成功过人', display: String(scopeData.dribblesWon), raw: Number(scopeData.dribblesWon || 0), norm: normalizeScopeAxis(scopeData.dribblesWon, bm.dribblesWon, false) }
      ];
    }
    if (candidate.line === 'MF') {
      const ga = Number(scopeData.goals || 0) + Number(scopeData.assists || 0);
      return [
        { key: 'apps', label: '出场数', display: String(scopeData.apps), raw: Number(scopeData.apps || 0), norm: normalizeScopeAxis(scopeData.apps, bm.apps, false) },
        { key: 'starts', label: '首发数', display: String(scopeData.starts), raw: Number(scopeData.starts || 0), norm: normalizeScopeAxis(scopeData.starts, bm.starts, false) },
        { key: 'ga', label: '进球+助攻', display: String(ga), raw: ga, norm: normalizeScopeAxis(ga, bm.ga, false), accent: true },
        { key: 'passAccuracy', label: '传球成功率', display: `${scopeData.passAccuracy}%`, raw: Number(scopeData.passAccuracy || 0), norm: normalizeScopeAxis(scopeData.passAccuracy, bm.passAccuracy, true), accent: true },
        { key: 'keyPasses', label: '关键传球', display: String(scopeData.keyPasses), raw: Number(scopeData.keyPasses || 0), norm: normalizeScopeAxis(scopeData.keyPasses, bm.keyPasses, false) },
        { key: 'ballRecovery', label: '夺回球权', display: String(scopeData.ballRecovery), raw: Number(scopeData.ballRecovery || 0), norm: normalizeScopeAxis(scopeData.ballRecovery, bm.ballRecovery, false) },
        { key: 'tackles', label: '抢断', display: String(scopeData.tackles), raw: Number(scopeData.tackles || 0), norm: normalizeScopeAxis(scopeData.tackles, bm.tackles, false) }
      ];
    }
    if (candidate.line === 'DF') {
      return [
        { key: 'apps', label: '出场数', display: String(scopeData.apps), raw: Number(scopeData.apps || 0), norm: normalizeScopeAxis(scopeData.apps, bm.apps, false) },
        { key: 'starts', label: '首发数', display: String(scopeData.starts), raw: Number(scopeData.starts || 0), norm: normalizeScopeAxis(scopeData.starts, bm.starts, false) },
        { key: 'cleanSheets', label: '零封场次', display: String(scopeData.cleanSheets), raw: Number(scopeData.cleanSheets || 0), norm: normalizeScopeAxis(scopeData.cleanSheets, bm.cleanSheets, false), accent: true },
        { key: 'passAccuracy', label: '传球成功率', display: `${scopeData.passAccuracy}%`, raw: Number(scopeData.passAccuracy || 0), norm: normalizeScopeAxis(scopeData.passAccuracy, bm.passAccuracy, true), accent: true },
        { key: 'ballRecovery', label: '夺回球权', display: String(scopeData.ballRecovery), raw: Number(scopeData.ballRecovery || 0), norm: normalizeScopeAxis(scopeData.ballRecovery, bm.ballRecovery, false) },
        { key: 'tackles', label: '抢断', display: String(scopeData.tackles), raw: Number(scopeData.tackles || 0), norm: normalizeScopeAxis(scopeData.tackles, bm.tackles, false) },
        { key: 'clearances', label: '解围', display: String(scopeData.clearances), raw: Number(scopeData.clearances || 0), norm: normalizeScopeAxis(scopeData.clearances, bm.clearances, false) }
      ];
    }
    return [
      { key: 'apps', label: '出场数', display: String(scopeData.apps), raw: Number(scopeData.apps || 0), norm: normalizeScopeAxis(scopeData.apps, bm.apps, false) },
      { key: 'starts', label: '首发数', display: String(scopeData.starts), raw: Number(scopeData.starts || 0), norm: normalizeScopeAxis(scopeData.starts, bm.starts, false) },
      { key: 'cleanSheets', label: '零封场次', display: String(scopeData.cleanSheets), raw: Number(scopeData.cleanSheets || 0), norm: normalizeScopeAxis(scopeData.cleanSheets, bm.cleanSheets, false), accent: true },
      { key: 'saves', label: '总扑救', display: String(scopeData.saves), raw: Number(scopeData.saves || 0), norm: normalizeScopeAxis(scopeData.saves, bm.saves, false), accent: true },
      { key: 'boxSaves', label: '禁区扑救', display: String(scopeData.boxSaves), raw: Number(scopeData.boxSaves || 0), norm: normalizeScopeAxis(scopeData.boxSaves, bm.boxSaves, false) },
      { key: 'ballRecovery', label: '夺回球权', display: String(scopeData.ballRecovery), raw: Number(scopeData.ballRecovery || 0), norm: normalizeScopeAxis(scopeData.ballRecovery, bm.ballRecovery, false) }
    ];
  }

  function buildRadarSvg(candidate, scopeData, scopeKey = 'club') {
    const axes = getCandidateDimsForScope(candidate, scopeData, scopeKey);
    const isNt = scopeKey === 'nt';
    const strokeCol = isNt ? '#4AB3FF' : '#E7AD52';
    const fillCol = isNt ? 'rgba(74, 179, 255, 0.20)' : 'rgba(231, 173, 82, 0.20)';

    const N = axes.length;
    const cx = 175;
    const cy = 134;
    const maxR = 80;
    const labelR = 95;
    const angles = axes.map((_, i) => -Math.PI / 2 + (2 * Math.PI * i) / N);

    const rings = [0.25, 0.5, 0.75, 1.0]
      .map((ratio) => {
        const pts = angles
          .map((a) => `${(cx + maxR * ratio * Math.cos(a)).toFixed(1)},${(cy + maxR * ratio * Math.sin(a)).toFixed(1)}`)
          .join(' ');
        return `<polygon points="${pts}" fill="none" stroke="var(--dp-radar-grid)" stroke-width="1"/>`;
      })
      .join('');

    const spokes = angles
      .map(
        (a) =>
          `<line x1="${cx}" y1="${cy}" x2="${(cx + maxR * Math.cos(a)).toFixed(1)}" y2="${(cy + maxR * Math.sin(a)).toFixed(1)}" stroke="var(--dp-radar-grid)" stroke-width="1"/>`
      )
      .join('');

    const coords = axes.map((ax, i) => [
      cx + maxR * ax.norm * Math.cos(angles[i]),
      cy + maxR * ax.norm * Math.sin(angles[i])
    ]);
    const ptsStr = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const dots = coords
      .map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.8" fill="${strokeCol}" />`)
      .join('');

    const labels = axes
      .map((ax, i) => {
        const a = angles[i];
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        const lx = cx + labelR * cosA;
        let ly = cy + labelR * sinA - 2;
        let anchor = 'middle';
        if (cosA > 0.24) anchor = 'start';
        else if (cosA < -0.24) anchor = 'end';
        if (sinA < -0.85) ly -= 7;
        else if (sinA > 0.82) ly += 5;

        return `
          <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" font-size="12.5" fill="#FFFFFF" font-weight="600">
            <tspan x="${lx.toFixed(1)}" dy="0">${escapeHtml(ax.label)}</tspan>
            <tspan x="${lx.toFixed(1)}" dy="15" font-family="D-DIN Exp, sans-serif" font-size="12.5" fill="${strokeCol}" font-weight="700">${escapeHtml(ax.display)}</tspan>
          </text>
        `;
      })
      .join('');

    return `
      <svg class="dp-hm-radar-svg" viewBox="0 0 350 268" aria-label="${isNt ? '2026国家队独立多维图' : '2026俱乐部独立多维图'}">
        ${rings}
        ${spokes}
        <polygon points="${ptsStr}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="2.2"/>
        ${dots}
        ${labels}
      </svg>
    `;
  }

  function openCandidateDetailModal(candidateId, activeTab = 'club') {
    const c = candidateMap[candidateId];
    if (!c) return;
    const clubSrc = getCandidateClubLogoSrc(c);
    const natSrc = getCandidateNationLogoSrc(c);

    if (c.line === 'COACH') {
      const cr = c.stats;
      const trophyRows = (c.honors.team || [])
        .map((h) => {
          const ico = getTrophyIconSrc(h);
          const isChamp = h.includes('冠军');
          return `
            <div class="dp-hm-row${isChamp ? ' is-champ' : ''}">
              <span>${escapeHtml(h)}</span>
              ${ico ? `<img src="${escapeHtml(ico)}" alt="" class="dp-hm-trophy-img" decoding="async" />` : ''}
            </div>
          `;
        })
        .join('');

      openModal(`
        <div class="dp-honors-modal-head">
          <div class="dp-hm-ava"><img ${buildAvatarImgAttrs(c)} /></div>
          <div>
            <div class="dp-hm-title">${escapeHtml(c.name)}</div>
            <div class="dp-hm-sub">
              ${clubSrc ? `<img src="${escapeHtml(clubSrc)}" alt="" class="dp-team-crest-sm" onerror="this.style.display='none'" />` : ''}
              <span>${escapeHtml(c.club)}</span>
            </div>
          </div>
        </div>
        <div class="dp-hm-stat-grid" style="margin-bottom:14px;">
          <div class="dp-hm-stat-cell span-4"><strong class="dp-hm-stat-val">${cr.matches}</strong><span class="dp-hm-stat-lbl">执教场次</span></div>
          <div class="dp-hm-stat-cell span-4 is-accent-club"><strong class="dp-hm-stat-val">${cr.wins}</strong><span class="dp-hm-stat-lbl">年度胜场</span></div>
          <div class="dp-hm-stat-cell span-4 is-accent-club"><strong class="dp-hm-stat-val">${cr.winRate}</strong><span class="dp-hm-stat-lbl">年度胜率</span></div>
          <div class="dp-hm-stat-cell span-4"><strong class="dp-hm-stat-val">${cr.draws}/${cr.losses}</strong><span class="dp-hm-stat-lbl">平 / 负</span></div>
          <div class="dp-hm-stat-cell span-4"><strong class="dp-hm-stat-val">${cr.goalsFor}</strong><span class="dp-hm-stat-lbl">球队进球</span></div>
          <div class="dp-hm-stat-cell span-4 is-accent-club"><strong class="dp-hm-stat-val">${cr.trophies}冠</strong><span class="dp-hm-stat-lbl">2026冠军数</span></div>
        </div>
        <div class="dp-hm-sec">
          <div class="dp-hm-sec-title"><i class="dp-hm-bar gold"></i><span>2026 执教集体荣誉</span></div>
          <div class="dp-hm-list">${trophyRows}</div>
        </div>
        <div class="dp-hm-sec">
          <div class="dp-hm-sec-title"><i class="dp-hm-bar"></i><span>2026 个人荣誉</span></div>
          <div class="dp-hm-list">${(c.honors.personal || []).map((p) => `<div class="dp-hm-row"><span>${escapeHtml(p)}</span></div>`).join('')}</div>
        </div>
      `);
      return;
    }

    const tab = activeTab;

    function buildScopeDataPaneHtml(sk) {
      const isNt = sk === 'nt';
      const scopeObj = isNt ? c.annualSplit.nt : c.annualSplit.club;
      const dims = getCandidateDimsForScope(c, scopeObj, sk);
      const isSeven = dims.length === 7;
      const cellsHtml = dims
        .map((d, idx) => {
          const spanCls = isSeven && idx < 4 ? 'span-3' : 'span-4';
          const accentCls = d.accent ? (isNt ? ' is-accent-nt' : ' is-accent-club') : '';
          return `
            <div class="dp-hm-stat-cell ${spanCls}${accentCls}">
              <strong class="dp-hm-stat-val">${escapeHtml(d.display)}</strong>
              <span class="dp-hm-stat-lbl">${escapeHtml(d.label)}</span>
            </div>
          `;
        })
        .join('');

      return `
        <div class="dp-hm-pane-data${tab === sk ? ' is-active' : ''}" data-hm-pane="${sk}">
          <div class="dp-hm-scope-meta">
            <span class="dp-hm-team-pill ${isNt ? 'nt' : 'club'}">
              ${
                isNt
                  ? natSrc
                    ? `<img src="${escapeHtml(natSrc)}" alt="" class="dp-team-flag-sm" onerror="this.style.display='none'" />`
                    : ''
                  : clubSrc
                  ? `<img src="${escapeHtml(clubSrc)}" alt="" class="dp-team-crest-sm" onerror="this.style.display='none'" />`
                  : ''
              }
              <span>${escapeHtml(isNt ? c.nation : c.club)}</span>
            </span>
            <span class="dp-hm-period">${isNt ? '2026国家队赛事独立统计' : '2026俱乐部赛事独立统计'}</span>
          </div>
          <div class="dp-hm-radar-box">${buildRadarSvg(c, scopeObj, sk)}</div>
          <div class="dp-hm-stat-grid">${cellsHtml}</div>
        </div>
      `;
    }

    const teamList = (c.honors.team || [])
      .map((h) => {
        const ico = getTrophyIconSrc(h);
        const isChamp = h.includes('冠军');
        return `
          <div class="dp-hm-row${isChamp ? ' is-champ' : ''}">
            <span>${escapeHtml(h)}</span>
            ${ico ? `<img src="${escapeHtml(ico)}" alt="" class="dp-hm-trophy-img" decoding="async" />` : ''}
          </div>
        `;
      })
      .join('');
    const personalList = (c.honors.personal || [])
      .map((h) => {
        const ico = getTrophyIconSrc(h);
        return `
          <div class="dp-hm-row">
            <span>${escapeHtml(h)}</span>
            ${ico ? `<img src="${escapeHtml(ico)}" alt="" class="dp-hm-trophy-img" decoding="async" />` : ''}
          </div>
        `;
      })
      .join('');

    const honorsPaneHtml = `
      <div class="dp-hm-pane-honors${tab === 'honors' ? ' is-active' : ''}" data-hm-pane="honors">
        <div class="dp-hm-sec">
          <div class="dp-hm-sec-title"><i class="dp-hm-bar gold"></i><span>2026 集体荣誉（${escapeHtml(c.club)} / ${escapeHtml(c.nation)}）</span></div>
          <div class="dp-hm-list">${teamList || '<div class="dp-hm-row">2026核心赛事主力</div>'}</div>
        </div>
        <div class="dp-hm-sec">
          <div class="dp-hm-sec-title"><i class="dp-hm-bar"></i><span>2026 个人荣誉</span></div>
          <div class="dp-hm-list">${personalList || '<div class="dp-hm-row">懂球帝年度最佳阵官方提名</div>'}</div>
        </div>
      </div>
    `;

    openModal(`
      <div data-hm-cid="${escapeHtml(c.id)}">
        <div class="dp-honors-modal-head">
          <div class="dp-hm-ava"><img ${buildAvatarImgAttrs(c)} /></div>
          <div>
            <div class="dp-hm-title">${escapeHtml(c.name)}</div>
            <div class="dp-hm-sub">
              ${clubSrc ? `<img src="${escapeHtml(clubSrc)}" alt="" class="dp-team-crest-sm" onerror="this.style.display='none'" />` : ''}
              <span>/</span>
              ${natSrc ? `<img src="${escapeHtml(natSrc)}" alt="" class="dp-team-flag-sm" onerror="this.style.display='none'" />` : ''}
              <span>全年 ${c.stats.apps} 场</span>
            </div>
          </div>
        </div>
        <div class="dp-hm-tabs">
          <button type="button" class="dp-hm-tab${tab === 'club' ? ' active' : ''}" data-detail-cid="${c.id}" data-detail-tab="club">俱乐部数据</button>
          <button type="button" class="dp-hm-tab${tab === 'nt' ? ' active' : ''}" data-detail-cid="${c.id}" data-detail-tab="nt">国家队数据</button>
          <button type="button" class="dp-hm-tab${tab === 'honors' ? ' active' : ''}" data-detail-cid="${c.id}" data-detail-tab="honors">全年荣誉</button>
        </div>
        <div class="dp-hm-panes-wrap">
          ${buildScopeDataPaneHtml('club')}
          ${buildScopeDataPaneHtml('nt')}
          ${honorsPaneHtml}
        </div>
      </div>
    `);
  }

  /* ==================== 1v1 球员 PK 多维数据对比（对齐 2026年度MVP，俱乐部/国家队独立对比） ==================== */
  function open1v1CompareModal() {
    const compareLine = state.leaderboardTab === 'COACH' ? 'FW' : state.leaderboardTab;
    const pool = getCandidatesByLineSorted(compareLine);
    if (pool.length < 2) return;

    const pair = [pool[0], pool[1]];
    let editingSide = null;
    let scopeKey = 'club';

    function buildDualRadar(candA, candB, sk) {
      const dimsA = getCandidateDimsForScope(candA, candA.annualSplit[sk], sk);
      const dimsB = getCandidateDimsForScope(candB, candB.annualSplit[sk], sk);
      const N = dimsA.length;
      const cx = 175;
      const cy = 134;
      const maxR = 78;
      const labelR = 94;
      const angles = dimsA.map((_, i) => -Math.PI / 2 + (2 * Math.PI * i) / N);

      const rings = [0.25, 0.5, 0.75, 1.0]
        .map((r) => {
          const pts = angles
            .map((a) => `${(cx + maxR * r * Math.cos(a)).toFixed(1)},${(cy + maxR * r * Math.sin(a)).toFixed(1)}`)
            .join(' ');
          return `<polygon points="${pts}" fill="none" stroke="var(--dp-radar-grid)" stroke-width="1"/>`;
        })
        .join('');
      const spokes = angles
        .map((a) => `<line x1="${cx}" y1="${cy}" x2="${(cx + maxR * Math.cos(a)).toFixed(1)}" y2="${(cy + maxR * Math.sin(a)).toFixed(1)}" stroke="var(--dp-radar-grid)" stroke-width="1"/>`)
        .join('');

      const ptsFor = (dims) =>
        dims
          .map((d, i) => `${(cx + maxR * d.norm * Math.cos(angles[i])).toFixed(1)},${(cy + maxR * d.norm * Math.sin(angles[i])).toFixed(1)}`)
          .join(' ');

      const labels = dimsA
        .map((d, i) => {
          const a = angles[i];
          const cosA = Math.cos(a);
          const sinA = Math.sin(a);
          const lx = cx + labelR * cosA;
          let ly = cy + labelR * sinA - 2;
          let anchor = 'middle';
          if (cosA > 0.24) anchor = 'start';
          else if (cosA < -0.24) anchor = 'end';
          if (sinA < -0.85) ly -= 7;
          else if (sinA > 0.82) ly += 5;

          return `
            <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" font-size="11.5" fill="#FFFFFF" font-weight="600">
              <tspan x="${lx.toFixed(1)}" dy="0">${escapeHtml(d.label)}</tspan>
              <tspan x="${lx.toFixed(1)}" dy="14" font-family="D-DIN Exp, sans-serif" font-weight="700">
                <tspan fill="#E7AD52">${escapeHtml(d.display)}</tspan><tspan fill="#888"> / </tspan><tspan fill="#4AB3FF">${escapeHtml(dimsB[i].display)}</tspan>
              </tspan>
            </text>
          `;
        })
        .join('');

      return `
        <svg class="dp-hm-radar-svg" viewBox="0 0 350 268">
          ${rings}
          ${spokes}
          <polygon points="${ptsFor(dimsB)}" fill="rgba(74,179,255,0.18)" stroke="#4AB3FF" stroke-width="2"/>
          <polygon points="${ptsFor(dimsA)}" fill="rgba(231,173,82,0.20)" stroke="#E7AD52" stroke-width="2.2"/>
          ${labels}
        </svg>
      `;
    }

    function renderPkBody() {
      const modalBody = document.getElementById('modalBody');
      if (!modalBody) return;
      const [leftP, rightP] = pair;
      const dimsA = getCandidateDimsForScope(leftP, leftP.annualSplit[scopeKey], scopeKey);
      const dimsB = getCandidateDimsForScope(rightP, rightP.annualSplit[scopeKey], scopeKey);

      const fighterHtml = (p, side) => {
        const cls = side === 0 ? 'is-left' : 'is-right';
        const isEditing = editingSide === side;
        return `
          <button type="button" class="dp-cmp-fighter ${cls}" data-pk-side="${side}">
            <span class="dp-cmp-f-ava"><img ${buildAvatarImgAttrs(p)} /></span>
            <span class="dp-cmp-f-name">${escapeHtml(p.name)}</span>
            <span class="dp-cmp-f-meta">${escapeHtml(scopeKey === 'nt' ? p.nation : p.club)} · ${isEditing ? '取消' : '换人'}</span>
          </button>
        `;
      };

      let mainContent = '';
      if (editingSide !== null) {
        const other = pair[1 - editingSide];
        mainContent = `
          <div class="dp-cmp-picker-lbl">选择同位置对比球员（${LINE_META[compareLine].name}）</div>
          <div class="dp-cmp-picker-grid">
            ${pool
              .filter((p) => p.id !== other.id)
              .map((p) => {
                const sel = p.id === pair[editingSide].id;
                return `
                  <button type="button" class="dp-cmp-pick-item${sel ? ' is-selected' : ''}" data-pk-pick="${p.id}">
                    <span class="dp-cmp-pick-ava"><img ${buildAvatarImgAttrs(p)} /></span>
                    <span class="dp-cmp-pick-nm">${escapeHtml(p.name)}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        `;
      } else {
        const barsHtml = dimsA
          .map((d, idx) => {
            const b = dimsB[idx];
            const winA = d.raw > b.raw + 1e-6;
            const winB = b.raw > d.raw + 1e-6;
            return `
              <div class="dp-cmp-bar-row">
                <div class="dp-cmp-bar-nums">
                  <span class="dp-cmp-val is-left${winA ? ' is-win' : ''} din-num">${escapeHtml(d.display)}</span>
                  <span class="dp-cmp-metric-nm">${escapeHtml(d.label)}</span>
                  <span class="dp-cmp-val is-right${winB ? ' is-win' : ''} din-num">${escapeHtml(b.display)}</span>
                </div>
                <div class="dp-cmp-dual-track">
                  <div class="dp-cmp-half-track is-left"><div class="dp-cmp-half-fill is-left" style="width:${(d.norm * 100).toFixed(1)}%"></div></div>
                  <div class="dp-cmp-half-track is-right"><div class="dp-cmp-half-fill is-right" style="width:${(b.norm * 100).toFixed(1)}%"></div></div>
                </div>
              </div>
            `;
          })
          .join('');

        mainContent = `
          <div class="dp-cmp-scope-tabs">
            <button type="button" class="dp-cmp-scope-tab${scopeKey === 'club' ? ' active' : ''}" data-pk-scope="club">俱乐部数据</button>
            <button type="button" class="dp-cmp-scope-tab${scopeKey === 'nt' ? ' active' : ''}" data-pk-scope="nt">国家队数据</button>
          </div>
          <div class="dp-hm-radar-box">${buildDualRadar(leftP, rightP, scopeKey)}</div>
          <div class="dp-cmp-bars-list">${barsHtml}</div>
        `;
      }

      modalBody.innerHTML = `
        <div class="dp-cmp-head-title">球员 PK · ${LINE_META[compareLine].name}</div>
        <div class="dp-cmp-vs-stage">
          ${fighterHtml(leftP, 0)}
          <span class="dp-cmp-vs-emblem din-num">VS</span>
          ${fighterHtml(rightP, 1)}
        </div>
        ${mainContent}
      `;
    }

    openModal('');
    renderPkBody();
    const modalBody = document.getElementById('modalBody');
    if (modalBody) {
      modalBody.onclick = (ev) => {
        const btn = ev.target.closest('button');
        if (!btn) return;
        if (btn.dataset.pkSide !== undefined) {
          const s = Number(btn.dataset.pkSide);
          editingSide = editingSide === s ? null : s;
          renderPkBody();
        } else if (btn.dataset.pkPick && editingSide !== null) {
          const found = candidateMap[btn.dataset.pkPick];
          if (found) {
            pair[editingSide] = found;
            editingSide = null;
            renderPkBody();
          }
        } else if (btn.dataset.pkScope) {
          scopeKey = btn.dataset.pkScope;
          renderPkBody();
        }
      };
    }
  }

  /* ==================== 投票提交与规则 / 端外拦截弹窗 ==================== */
  function findFirstMissingSlot() {
    for (const s of ALL_SLOTS) {
      if (!state.draftLineup[s.slotId]) return s;
    }
    return null;
  }

  async function submitBallot() {
    if (hasVoted()) {
      openSharePosterModal('ballot');
      return;
    }
    if (state.stage === 'finale') {
      state.activePage = 'rank';
      renderAll();
      return;
    }

    const missing = findFirstMissingSlot();
    if (missing) {
      openSlotPickerModal(missing.slotId);
      return;
    }

    if (state.env === 'wechat' || (DEPLOY_CFG.requireDqdAppLogin && !IS_IN_DQD_APP)) {
      openEnvInterceptModal('wechat');
      return;
    }
    if (state.env === 'app_guest' && IS_IN_DQD_APP && !state.dqdUser.isLogged) {
      location.href = 'dongqiudi:///native/login';
      showToast('请先登录懂球帝账号后提交最佳阵');
      return;
    }

    const payloadLineup = Object.assign({}, state.draftLineup);

    if (hasCloudDatabase()) {
      try {
        const res = await window.BEST_XI_CLOUD.submitLineup({
          voterKey: getCurrentVoterKey(),
          dqdUid: state.dqdUser.uid || '',
          dqdUsername: state.dqdUser.username || '',
          lineup: payloadLineup,
          deviceId: PREVIEW_CLIENT_ID
        });
        if (res && res.ok) {
          const latest = res.data || {};
          state.votedLineup = sanitizeLineupObj(latest.myLineup) || payloadLineup;
          state.myReviewerNo = latest.reviewerNo || state.participantCount + 1;
          if (latest.votesById) Object.assign(state.votesById, latest.votesById);
          if (typeof latest.participantCount === 'number') state.participantCount = latest.participantCount;
          persistState();
          renderAll();
          openSharePosterModal('ballot');
          return;
        }
        if (res && res.error) {
          showToast(res.error);
          if (res.data && res.data.myLineup) {
            state.votedLineup = sanitizeLineupObj(res.data.myLineup) || state.votedLineup;
            if (res.data.votesById) Object.assign(state.votesById, res.data.votesById);
            if (typeof res.data.participantCount === 'number') state.participantCount = res.data.participantCount;
            persistState();
            renderAll();
          }
          return;
        }
      } catch (_) {}
    }

    if (hasLocalPythonApi()) {
      try {
        const resp = await fetch(resolveApiUrl('/api/vote'), {
          method: 'POST',
          headers: buildAuthHeaders(),
          body: JSON.stringify({ lineup: payloadLineup, formation: '4-3-3' })
        });
        const res = await resp.json();
        if (res && res.ok) {
          state.votedLineup = sanitizeLineupObj(res.myLineup) || payloadLineup;
          state.myReviewerNo = res.reviewerNo || state.participantCount + 1;
          if (res.votesById) Object.assign(state.votesById, res.votesById);
          if (typeof res.participantCount === 'number') state.participantCount = res.participantCount;
          persistState();
          renderAll();
          openSharePosterModal('ballot');
          return;
        }
        if (res && res.error) {
          showToast(res.error);
          return;
        }
      } catch (_) {}
    }

    Object.values(payloadLineup).forEach((cid) => {
      if (cid && state.votesById[cid] != null) {
        state.votesById[cid] += 1;
      }
    });
    state.participantCount += 1;
    state.myReviewerNo = state.participantCount;
    state.votedLineup = payloadLineup;
    persistState();
    renderAll();
    openSharePosterModal('ballot');
  }

  function openEnvInterceptModal(mode) {
    const pairs = ALL_SLOTS.filter((s) => state.draftLineup[s.slotId])
      .map((s) => `${s.slotId}:${state.draftLineup[s.slotId]}`)
      .join(',');
    const url = new URL(window.location.href.split('#')[0]);
    if (pairs) url.searchParams.set('lineup', pairs);
    const scheme = `dongqiudi:///url/${encodeURIComponent(url.toString())}`;

    openModal(`
      <h3 class="modal-title">${mode === 'wechat' ? '请在懂球帝 APP 内提交最佳阵' : '请登录懂球帝账号'}</h3>
      <p class="modal-subtitle">每个懂球帝账号限投一次，已自动保留你排好的阵容</p>
      <div class="rule-block">
        <p>为确保选票与真实懂球帝账号唯一绑定，点击下方按钮将一键唤起懂球帝客户端并带入你已选的最佳阵容。</p>
      </div>
      <a href="${escapeHtml(scheme)}" class="modal-primary-btn">打开懂球帝 APP 提交选票</a>
    `);
  }

  function openRulesModal() {
    openModal(`
      <h3 class="modal-title">评选规则</h3>
      <div class="rule-block">
        <h4>一、投票规则</h4>
        <p>采用4-3-3阵型，基于2026自然年俱乐部与国家队表现提名35位候选球员和5位主帅；最佳阵容结果完全按懂球帝用户真实投票数产生。</p>
      </div>
      <div class="rule-block" style="margin-bottom:0;">
        <h4>二、投票说明</h4>
        <p>每个懂球帝账号限提交1次最佳阵完整选票（须选满 11 名球员 + 1名主帅共12人）。</p>
      </div>
    `);
  }

  /* ==================== 黑金盛典专属分享海报 Canvas 高清绘制（对齐 2026年度MVP） ==================== */
  function loadPosterImg(url, fallbackRawUrl) {
    return new Promise((resolve) => {
      if (!url) return resolve(null);
      const img = new Image();
      if (/^https?:\/\//i.test(url) && !url.startsWith(window.location.origin)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => resolve(img);
      img.onerror = () => {
        if (fallbackRawUrl && fallbackRawUrl !== url) {
          const img2 = new Image();
          img2.crossOrigin = 'anonymous';
          img2.onload = () => resolve(img2);
          img2.onerror = () => resolve(null);
          img2.src = fallbackRawUrl;
        } else {
          resolve(null);
        }
      };
      img.src = url;
    });
  }

  function fillItalicText(ctx, text, x, y, maxW) {
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(1, 0, -0.14, 1, 0, 0);
    if (maxW) ctx.fillText(text, 0, 0, maxW);
    else ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  let qrLoadPromise = null;
  function ensureQrLibLoaded() {
    if (window.MVP_QR && typeof window.MVP_QR.encode === 'function') {
      return Promise.resolve(true);
    }
    if (qrLoadPromise) return qrLoadPromise;
    qrLoadPromise = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = resolveAssetUrl('./qrcode-mini.js?v=2.2');
      s.async = true;
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
    return qrLoadPromise;
  }

  async function drawBestXiPoster(canvas, mode) {
    if (!canvas) return;
    await ensureQrLibLoaded();
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready.catch(() => {});
    }

    const isPersonal = mode === 'ballot' && (hasVoted() || getPickedCount() === 12);
    const liveXi = computeLiveFanBestXi();
    const slotPlayerMap = {};
    ALL_SLOTS.forEach((s) => {
      if (isPersonal) {
        const cid = getActiveLineup()[s.slotId];
        slotPlayerMap[s.slotId] = cid ? candidateMap[cid] : null;
      } else {
        slotPlayerMap[s.slotId] = liveXi.slots[s.slotId] || null;
      }
    });

    const silkSrc = window.__BEST_XI_SILK_BG || resolveAssetUrl('./assets/brand/black-gold-silk-bg.webp');
    const logoEl = document.querySelector('.dp-official-logo');
    const logoSrc = (logoEl && logoEl.getAttribute('src')) || resolveAssetUrl('./assets/brand/dqd-logo-white.webp');
    const silkPromise = loadPosterImg(silkSrc);
    const brandImgPromise = loadPosterImg(logoSrc);
    const avatarPromises = {};
    ALL_SLOTS.forEach((s) => {
      const p = slotPlayerMap[s.slotId];
      if (p) {
        avatarPromises[s.slotId] = loadPosterImg(getCandidatePosterAvatarSrc(p), resolveAssetUrl(p.localAvatarUrl));
      }
    });

    const [silkImg, brandImg] = await Promise.all([silkPromise, brandImgPromise]);
    const loadedAvatars = {};
    for (const s of ALL_SLOTS) {
      loadedAvatars[s.slotId] = avatarPromises[s.slotId] ? await avatarPromises[s.slotId] : null;
    }
    if (!canvas.isConnected) return;

    const ctx = canvas.getContext('2d');
    const W = canvas.width;  // 720
    const H = canvas.height; // 1120
    const accent = '#E7AD52';

    // 1. 黑金丝缎主底纹
    ctx.fillStyle = '#090A0C';
    ctx.fillRect(0, 0, W, H);
    if (silkImg) {
      ctx.drawImage(silkImg, 0, 0, W, H);
    }

    // 2. 顶部懂球帝 Logo + 金色 2026 + 斜体大标题
    if (brandImg) {
      const logoH = 38;
      const logoW = Math.round(logoH * (423 / 108));
      ctx.drawImage(brandImg, (W - logoW) / 2, 42, logoW, logoH);
    }

    const yStr = '2026';
    const tStr = '足坛年度最佳阵容';
    ctx.font = '700 54px "D-DIN Exp", sans-serif';
    const yW = ctx.measureText(yStr).width;
    ctx.font = '800 48px "Source Han Sans SC", "PingFang SC", sans-serif';
    const tW = ctx.measureText(tStr).width;
    const gap = 14;
    const sx = (W - (yW + gap + tW)) / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 12;
    ctx.textAlign = 'left';
    ctx.fillStyle = accent;
    ctx.font = '700 54px "D-DIN Exp", sans-serif';
    ctx.fillText(yStr, sx, 140);
    ctx.fillStyle = '#FAFAFA';
    ctx.font = '800 48px "Source Han Sans SC", "PingFang SC", sans-serif';
    fillItalicText(ctx, tStr, sx + yW + gap, 140);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#D6D1C4';
    ctx.font = '500 18px "PingFang SC", sans-serif';
    const nick = state.dqdUser.username ? `@${state.dqdUser.username} · ` : '';
    const subTxt = isPersonal
      ? `${nick}第 ${formatNumber(state.myReviewerNo || state.participantCount)} 位懂球帝最佳阵评选官`
      : `实时球迷票选年度最佳阵容 · 已有 ${formatNumber(state.participantCount)} 人参与`;
    ctx.fillText(subTxt, W / 2, 174, W - 88);

    // 3. 主帅 + 4-3-3 球场统一直角黑曜模块
    const mx = 40;
    const my = 196;
    const mw = W - 80; // 640
    const mh = 724;
    ctx.fillStyle = 'rgba(20, 20, 19, 0.86)';
    ctx.fillRect(mx, my, mw, mh);

    const px = 56;
    const pw = W - 112; // 608

    // 模块顶部主帅栏
    const coach = slotPlayerMap.COACH;
    const cyBar = 212;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(px, cyBar, pw, 72);
    if (coach) {
      const cImg = loadedAvatars.COACH;
      const cr = 25;
      const ccx = px + 42;
      const ccy = cyBar + 36;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ccx, ccy, cr, 0, Math.PI * 2);
      ctx.clip();
      if (cImg) ctx.drawImage(cImg, ccx - cr, ccy - cr, cr * 2, cr * 2);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(ccx, ccy, cr, 0, Math.PI * 2);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 22px "PingFang SC", sans-serif';
      ctx.fillText(coach.name, px + 80, cyBar + 44, pw - 96);
    }

    // 模块下方绿茵场
    const py = 296;
    const ph = 608;
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#142A1D' : '#102318';
      ctx.fillRect(px, py + i * (ph / 10), pw, ph / 10 + 1);
    }
    ctx.strokeStyle = 'rgba(231, 173, 82, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, py + ph / 2);
    ctx.lineTo(px + pw, py + ph / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px + pw / 2, py + ph / 2, 58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(px + pw / 2 - 132, py, 264, 76);
    ctx.strokeRect(px + pw / 2 - 132, py + ph - 76, 264, 76);

    PITCH_SLOTS.forEach((slot) => {
      const p = slotPlayerMap[slot.slotId];
      if (!p) return;
      const cx = px + (slot.x / 100) * pw;
      const cy = py + (slot.y / 100) * ph;
      const r = 38;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#18191E';
      ctx.fill();
      ctx.clip();
      const avaImg = loadedAvatars[slot.slotId];
      if (avaImg) {
        ctx.drawImage(avaImg, cx - r, cy - r, r * 2, r * 2);
      }
      ctx.restore();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const label = p.name;
      ctx.font = '600 16.5px "PingFang SC", sans-serif';
      const tw = Math.min(138, ctx.measureText(label).width + 18);
      ctx.fillStyle = 'rgba(10, 12, 16, 0.88)';
      ctx.fillRect(cx - tw / 2, cy + r + 5, tw, 25);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + r + 23, tw - 8);
    });

    // 4. 底部无框扫码引导区（对齐 2026年度MVP 海报风格）
    const vig = ctx.createLinearGradient(0, 915, 0, H);
    vig.addColorStop(0, 'rgba(7, 8, 11, 0)');
    vig.addColorStop(0.45, 'rgba(7, 8, 11, 0.50)');
    vig.addColorStop(1, 'rgba(7, 8, 11, 0.82)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 915, W, H - 915);

    const qrSize = 116;
    const qrX = W - 44 - qrSize;
    const qrY = 962;
    const maxLeftW = qrX - 44 - 20;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 10;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FAFAFA';
    ctx.font = '700 31px "Source Han Sans SC", "PingFang SC", sans-serif';
    fillItalicText(ctx, '上懂球帝，排出你的年度最佳阵', 44, qrY + 54, maxLeftW);
    ctx.fillStyle = accent;
    ctx.font = '500 17px "PingFang SC", sans-serif';
    ctx.fillText('35位球星+5位名帅提名 · 长按保存分享你的专属阵型', 44, qrY + 90, maxLeftW);
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(qrX, qrY, qrSize, qrSize);
    const shareUrl = window.location.href.split('?')[0].split('#')[0];
    if (window.MVP_QR && typeof window.MVP_QR.encode === 'function') {
      const qr = window.MVP_QR.encode(shareUrl);
      const quiet = 3;
      const cell = qrSize / (qr.size + quiet * 2);
      ctx.fillStyle = '#0C1014';
      for (let r = 0; r < qr.size; r++) {
        for (let c = 0; c < qr.size; c++) {
          if (qr.modules[r][c]) {
            ctx.fillRect(qrX + (c + quiet) * cell, qrY + (r + quiet) * cell, cell + 0.15, cell + 0.15);
          }
        }
      }
    }
  }

  async function openSharePosterModal(mode = 'invite') {
    const useMode = hasVoted() || getPickedCount() === 12 ? 'ballot' : mode;
    openModal(`
      <div class="dp-poster-wrap">
        <div style="text-align:center;">
          <div style="font-size:16px;font-weight:600;color:#FFFFFF;">${useMode === 'ballot' ? '我的 2026 足坛年度最佳阵容海报' : '2026 足坛年度最佳阵容海报'}</div>
        </div>
        <div class="dp-poster-canvas-box" id="posterBox">
          <canvas id="bestXiPosterCanvas" width="720" height="1120"></canvas>
        </div>
        <div class="dp-poster-actions">
          <button type="button" class="modal-dark-gold-btn" id="btnCopyShareLink">复制分享链接</button>
          <button type="button" class="modal-primary-btn" id="btnDownloadPoster">保存高清海报</button>
        </div>
      </div>
    `);

    const canvas = document.getElementById('bestXiPosterCanvas');
    await drawBestXiPoster(canvas, useMode);

    document.getElementById('btnDownloadPoster')?.addEventListener('click', () => {
      try {
        const dataUrl = canvas.toDataURL('image/png');
        if (IS_IN_DQD_APP && window.DQDBridge) {
          window.DQDBridge.callHandler('shareUrl', {
            is_immediately: true,
            is_picture: true,
            imageUrl: dataUrl
          });
        }
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = '2026-懂球帝足坛年度最佳阵容.png';
        a.click();
        showToast('高清海报已触发保存');
      } catch (_) {
        showToast('请长按上方海报保存至相册');
      }
    });

    document.getElementById('btnCopyShareLink')?.addEventListener('click', async () => {
      const shareUrl = window.location.href.split('?')[0].split('#')[0];
      const text = `我在懂球帝排出了2026足坛年度最佳阵容，快来选出你的年度最佳11人+主帅：${shareUrl}`;
      if (IS_MOBILE_TOUCH && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: '2026足坛年度最佳阵容 · 懂球帝', text, url: shareUrl });
          return;
        } catch (_) {}
      }
      try {
        await navigator.clipboard.writeText(text);
        showToast('分享文案与链接已复制');
      } catch (_) {
        showToast(`分享链接：${shareUrl}`);
      }
    });
  }

  /* ==================== 背景音乐随机循环控制 ==================== */
  let bgmAudio = null;
  let bgmIndex = Math.floor(Math.random() * ((DATA.bgmPlaylist && DATA.bgmPlaylist.length) || 1));

  function toggleBgm() {
    const list = DATA.bgmPlaylist || [];
    if (!list.length) return;
    const btn = document.getElementById('btnToggleBgm');
    if (!bgmAudio) {
      bgmAudio = new Audio(resolveAssetUrl(list[bgmIndex].src));
      bgmAudio.preload = 'auto';
      bgmAudio.addEventListener('ended', () => {
        bgmIndex = (bgmIndex + 1) % list.length;
        bgmAudio.src = resolveAssetUrl(list[bgmIndex].src);
        bgmAudio.play().catch(() => {});
      });
    }
    if (state.bgmPlaying) {
      bgmAudio.pause();
      state.bgmPlaying = false;
      btn?.classList.remove('is-playing');
    } else {
      bgmAudio
        .play()
        .then(() => {
          state.bgmPlaying = true;
          btn?.classList.add('is-playing');
          showToast(`🎵 正在播放：${list[bgmIndex].title}`);
        })
        .catch(() => {
          showToast('请轻触页面后开启背景音乐');
        });
    }
  }

  /* ==================== 全局事件委托绑定 ==================== */
  function bindEvents() {
    document.getElementById('pageNavTabs')?.addEventListener('click', (ev) => {
      const tab = ev.target.closest('.dp-top-tab');
      if (!tab) return;
      state.activePage = tab.dataset.page === 'rank' ? 'rank' : 'vote';
      history.replaceState(null, '', `#${state.activePage}`);
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.getElementById('pitchNodesHost')?.addEventListener('click', (ev) => {
      const rmBtn = ev.target.closest('[data-remove-slot]');
      if (rmBtn) {
        ev.stopPropagation();
        const sid = rmBtn.dataset.removeSlot;
        if (!hasVoted() && state.stage !== 'finale' && state.draftLineup[sid]) {
          const old = candidateMap[state.draftLineup[sid]];
          state.draftLineup[sid] = null;
          persistState();
          renderAll();
          if (old) showToast(`已移除 ${old.name}`);
        }
        return;
      }
      const node = ev.target.closest('[data-slot-id]');
      if (node) {
        openSlotPickerModal(node.dataset.slotId);
      }
    });

    document.getElementById('coachSlotHost')?.addEventListener('click', (ev) => {
      const rmBtn = ev.target.closest('[data-remove-slot="COACH"]');
      if (rmBtn) {
        ev.stopPropagation();
        if (!hasVoted() && state.stage !== 'finale' && state.draftLineup.COACH) {
          const old = candidateMap[state.draftLineup.COACH];
          state.draftLineup.COACH = null;
          persistState();
          renderAll();
          if (old) showToast(`已移除 ${old.name}`);
        }
        return;
      }
      openSlotPickerModal('COACH');
    });

    document.getElementById('btnClearLineup')?.addEventListener('click', () => {
      if (hasVoted() || state.stage === 'finale') return;
      state.draftLineup = emptyLineupMap();
      persistState();
      renderAll();
      showToast('已清空当前已选阵容');
    });

    document.getElementById('positionFilters')?.addEventListener('click', (ev) => {
      const chip = ev.target.closest('.dp-chip');
      if (!chip) return;
      state.lineFilter = chip.dataset.line || 'ALL';
      renderFilterChipsAndDock();
      renderCandidateGrid();
    });

    document.getElementById('dockLinePills')?.addEventListener('click', (ev) => {
      const pill = ev.target.closest('[data-dock-line]');
      if (!pill) return;
      const lc = pill.dataset.dockLine;
      const slots = SLOTS_BY_LINE[lc] || [];
      const empty = slots.find((sid) => !getActiveLineup()[sid]) || slots[0];
      if (!hasVoted() && state.stage !== 'finale' && empty) {
        openSlotPickerModal(empty);
      } else {
        state.lineFilter = lc;
        renderFilterChipsAndDock();
        renderCandidateGrid();
      }
    });

    document.getElementById('candidateGrid')?.addEventListener('click', (ev) => {
      const pickBtn = ev.target.closest('[data-pick-btn]');
      if (pickBtn) {
        ev.stopPropagation();
        handleCardPickClick(pickBtn.dataset.pickBtn);
        return;
      }
      const detailTrigger = ev.target.closest('[data-open-detail]');
      if (detailTrigger) {
        openCandidateDetailModal(detailTrigger.dataset.openDetail);
      }
    });

    document.getElementById('leaderboardTabs')?.addEventListener('click', (ev) => {
      const seg = ev.target.closest('.dp-seg-item');
      if (!seg) return;
      state.leaderboardTab = seg.dataset.tab || 'FW';
      renderRankPage();
    });

    document.getElementById('btnCompare')?.addEventListener('click', () => {
      open1v1CompareModal();
    });

    document.getElementById('pageRank')?.addEventListener('click', (ev) => {
      const detailTrigger = ev.target.closest('[data-open-detail]');
      if (detailTrigger) {
        openCandidateDetailModal(detailTrigger.dataset.openDetail);
      }
    });

    document.getElementById('btnSubmitBallot')?.addEventListener('click', submitBallot);
    document.getElementById('btnOpenRules')?.addEventListener('click', openRulesModal);
    document.getElementById('btnTopShare')?.addEventListener('click', () => openSharePosterModal('invite'));
    document.getElementById('btnToggleBgm')?.addEventListener('click', toggleBgm);
    document.getElementById('btnUserBindChip')?.addEventListener('click', () => {
      if (!state.dqdUser.isLogged && IS_IN_DQD_APP) {
        location.href = 'dongqiudi:///native/login';
      }
    });

    document.getElementById('modalBackdrop')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'modalBackdrop' || ev.target.closest('#btnCloseModal')) {
        closeModal();
        return;
      }
      const assignBtn = ev.target.closest('[data-assign-slot]');
      if (assignBtn) {
        const sid = assignBtn.dataset.assignSlot;
        const cid = assignBtn.dataset.assignCid;
        closeModal();
        placeCandidateIntoSlot(cid, sid);
        return;
      }
      const detailTab = ev.target.closest('[data-detail-tab]');
      if (detailTab) {
        const nextTab = detailTab.dataset.detailTab;
        const cid = detailTab.dataset.detailCid;
        const hostWrap = document.querySelector(`#modalBody [data-hm-cid="${cid}"]`);
        if (hostWrap) {
          hostWrap.querySelectorAll('.dp-hm-tab').forEach((b) => {
            b.classList.toggle('active', b.dataset.detailTab === nextTab);
          });
          hostWrap.querySelectorAll('[data-hm-pane]').forEach((p) => {
            p.classList.toggle('is-active', p.dataset.hmPane === nextTab);
          });
        } else {
          openCandidateDetailModal(cid, nextTab);
        }
        return;
      }
      const detailFromPicker = ev.target.closest('[data-open-detail]');
      if (detailFromPicker) {
        openCandidateDetailModal(detailFromPicker.dataset.openDetail);
      }
    });

    document.getElementById('btnToggleDevPanel')?.addEventListener('click', () => {
      document.getElementById('devDrawer')?.classList.toggle('hidden');
    });
    document.getElementById('btnCloseDevPanel')?.addEventListener('click', () => {
      document.getElementById('devDrawer')?.classList.add('hidden');
    });

    document.getElementById('devDrawer')?.addEventListener('click', async (ev) => {
      const stageBtn = ev.target.closest('[data-stage]');
      if (stageBtn) {
        state.stage = stageBtn.dataset.stage;
        document.querySelectorAll('#devDrawer [data-stage]').forEach((b) =>
          b.classList.toggle('active', b === stageBtn)
        );
        persistState();
        renderAll();
        return;
      }
      const envBtn = ev.target.closest('[data-env]');
      if (envBtn) {
        state.env = envBtn.dataset.env;
        document.querySelectorAll('#devDrawer [data-env]').forEach((b) =>
          b.classList.toggle('active', b === envBtn)
        );
        renderHeaderMeta();
      }
    });

    document.getElementById('btnRefreshDqdAvatars')?.addEventListener('click', () => {
      syncLiveDqdAvatars(true);
    });

    document.getElementById('btnResetVotes')?.addEventListener('click', async () => {
      if (hasLocalPythonApi()) {
        try {
          await fetch(resolveApiUrl('/api/dev-reset-my-votes'), {
            method: 'POST',
            headers: buildAuthHeaders()
          });
        } catch (_) {}
      }
      state.votedLineup = null;
      state.draftLineup = emptyLineupMap();
      state.myReviewerNo = null;
      persistState();
      await fetchRemoteVoteState();
      renderAll();
      showToast('已重置当前测试账号的最佳阵选票');
    });
  }

  /* ==================== 文章评论飘屏同步 ==================== */
  async function syncArticleComments() {
    if (!state.articleId || !hasLocalPythonApi()) return;
    try {
      const resp = await fetch(
        resolveApiUrl(`/api/article-comments?article_id=${encodeURIComponent(state.articleId)}`),
        { cache: 'no-store' }
      );
      if (!resp.ok) return;
      const payload = await resp.json();
      if (payload && Array.isArray(payload.comments) && payload.comments.length > 0) {
        state.danmaku = payload.comments;
        renderDanmaku();
      }
    } catch (_) {}
  }

  /* ==================== 分波次非阻塞图像预热 + 丝缎高清底纹渐进升级 ==================== */
  function prewarmAllAvatarsAndPack() {
    // 1. 首屏可交互后平滑升级 14KB 高清黑金丝缎底纹（首帧由 1.1KB 内联 LQIP 0ms 垫底，零黑屏零阻塞）
    setTimeout(() => {
      const hdSilk = resolveAssetUrl('./assets/brand/black-gold-silk-bg.webp?v=2.2');
      const silkImg = new Image();
      silkImg.decoding = 'async';
      silkImg.onload = () => {
        window.__BEST_XI_SILK_BG = hdSilk;
        const shell = document.getElementById('appShell');
        if (shell) shell.style.backgroundImage = `url("${hdSilk}")`;
      };
      silkImg.src = hdSilk;
    }, 180);

    // 2. 分波次平滑预热后续候选人懂球帝国内高速 CDN 头像（每 140ms 预热 8 人，绝不抢占首屏顶图与首屏卡片带宽）
    const restCandidates = DATA.candidates.slice(8);
    let cursor = 0;
    function warmNextWave() {
      const batch = restCandidates.slice(cursor, cursor + 8);
      cursor += 8;
      batch.forEach((c) => {
        if (c.avatarUrl) {
          const pre = new Image();
          pre.decoding = 'async';
          pre.src = c.avatarUrl;
        }
      });
      if (cursor < restCandidates.length) {
        setTimeout(warmNextWave, 140);
      }
    }
    setTimeout(warmNextWave, 380);

    // 3. 视口优先、后台 C++ 解码线程无感升级 240x240 视网膜超清锐化头像（单张仅 8KB，3 路限流并发 + img.decode() 零主线程卡顿）
    setTimeout(() => {
      ensureQrLibLoaded();
      const queue = DATA.candidates.slice();
      let idx = 0;
      let active = 0;
      const MAX_CONCURRENCY = 3;

      function pumpHdUpgrade() {
        while (active < MAX_CONCURRENCY && idx < queue.length) {
          const cand = queue[idx++];
          const hdUrl = getHdLocalAvatarUrl(cand);
          if (!hdUrl) continue;
          active++;
          const loader = new Image();
          loader.decoding = 'async';
          const finish = (ok) => {
            active--;
            if (ok) {
              readyHdAvatarMap[cand.id] = hdUrl;
              const stem = extractAssetStem(cand.localAvatarUrl) || `p_${cand.personId}`;
              requestAnimationFrame(() => {
                document.querySelectorAll(`img[data-ava-key="${stem}"]`).forEach((el) => {
                  if (el.getAttribute('src') !== hdUrl) el.src = hdUrl;
                });
              });
            }
            pumpHdUpgrade();
          };
          loader.onload = () => {
            if (typeof loader.decode === 'function') {
              loader.decode().then(() => finish(true)).catch(() => finish(true));
            } else {
              finish(true);
            }
          };
          loader.onerror = () => finish(false);
          loader.src = hdUrl;
        }
      }

      pumpHdUpgrade();
    }, 320);
  }

  bindEvents();
  renderAll();
  prewarmAllAvatarsAndPack();
  if (hasLocalPythonApi() && !IS_PROD_VIEW) {
    syncLiveDqdAvatars(false);
  }
  fetchRemoteVoteState();
  syncArticleComments();

  if (hasCloudDatabase() || hasLocalPythonApi()) {
    setInterval(() => {
      if (!document.hidden) fetchRemoteVoteState();
    }, 12000);
  }
})();
