/**
 * 2026足坛年度最佳阵容评选 · 前端核心交互引擎
 * 规则配置：
 * - 固定 4-3-3 官方阵型：前锋10选3 + 中场10选3 + 后卫10选4 + 门将5选1 + 年度最佳主帅5选1（共11球员+1主帅）
 * - 球员头像与队徽：实时对接懂球帝官方球员库接口 (/api/dqd/roster) + 同源防跨域代理 (/api/dqd/image)
 * - 计票排名：纯按球迷投票得票数分位置实时排名，每个懂球帝账号限投 1 次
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
  const ALL_SLOTS = [COACH_SLOT, ...PITCH_SLOTS]; // 12 slots total (Coach first at top)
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
    return Boolean(window.BEST_XI_CLOUD && typeof window.BEST_XI_CLOUD.isConfigured === 'function' && window.BEST_XI_CLOUD.isConfigured());
  }

  function getCurrentVoterKey() {
    if (state.dqdUser.uid) return `dqd:${state.dqdUser.uid}`;
    if (state.dqdUser.username) return `dqd_name:${state.dqdUser.username}`;
    if (state.dqdAuth.authorization) return `dqd_auth:${state.dqdAuth.authorization.slice(0, 48)}`;
    return `device:${PREVIEW_CLIENT_ID}`;
  }

  function getCandidateAvatarSrc(c) {
    if (!c) return '';
    if (c.localAvatarUrl) return resolveAssetUrl(c.localAvatarUrl);
    return getProxiedDqdImage(c.avatarUrl);
  }

  function getCandidateClubLogoSrc(c) {
    if (!c) return '';
    if (c.localClubLogoUrl) return resolveAssetUrl(c.localClubLogoUrl);
    return getProxiedDqdImage(c.clubLogoUrl);
  }

  function getCandidateNationLogoSrc(c) {
    if (!c) return '';
    if (c.localNationLogoUrl) return resolveAssetUrl(c.localNationLogoUrl);
    return getProxiedDqdImage(c.nationLogoUrl);
  }

  function getProxiedDqdImage(rawUrl) {
    if (!rawUrl) return '';
    if (rawUrl.startsWith('data:') || rawUrl.startsWith('./') || rawUrl.startsWith('/api/')) {
      return resolveAssetUrl(rawUrl);
    }
    if (hasLocalPythonApi()) {
      return resolveApiUrl(`/api/dqd/image?url=${encodeURIComponent(rawUrl)}`);
    }
    return rawUrl;
  }

  function buildFallbackAvatarSvg(name, color) {
    const ch = String(name || '球员').slice(0, 2);
    const bg = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#262E35';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="${bg}"/><text x="48" y="55" text-anchor="middle" fill="#FFFFFF" font-family="PingFang SC, sans-serif" font-size="24" font-weight="600">${ch}</text></svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  // 全局头像降级容灾：同源代理不可用时自动退回懂球帝官方 CDN 直连图，再次失败退回姓名徽章
  window.__onDqdImgErr = function (imgEl) {
    if (!imgEl) return;
    const raw = imgEl.getAttribute('data-raw-src') || '';
    const step = Number(imgEl.getAttribute('data-err-step') || '0');
    if (step === 0 && raw && imgEl.src !== raw) {
      imgEl.setAttribute('data-err-step', '1');
      imgEl.src = raw;
      return;
    }
    if (step <= 1) {
      imgEl.setAttribute('data-err-step', '2');
      imgEl.src = buildFallbackAvatarSvg(imgEl.getAttribute('alt') || '', '#262E35');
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
  const systemPrefersDark =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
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
    theme: IS_PROD_VIEW ? (systemPrefersDark ? 'dark' : 'light') : saved.theme === 'dark' ? 'dark' : 'light',
    activePage: rawHash === 'rank' ? 'rank' : 'vote',
    stage: IS_PROD_VIEW ? 'voting' : saved.stage || 'voting', // 'voting' | 'finale'
    env: IS_IN_DQD_APP ? 'app_guest' : 'app_logged',
    dqdAuth: { inApp: IS_IN_DQD_APP, authorization: '', uuid: '' },
    dqdUser: { uid: '', username: '', avatar: '', isLogged: false },
    lineFilter: 'ALL',        // 'ALL' | 'FW' | 'MF' | 'DF' | 'GK' | 'COACH'
    leaderboardTab: 'FW',     // 'FW' | 'MF' | 'DF' | 'GK' | 'COACH'
    focusedSlotId: null,
    draftLineup: sanitizeLineupObj(saved.draftLineup) || emptyLineupMap(),
    votedLineup: saved.votedLineup && Object.values(sanitizeLineupObj(saved.votedLineup) || {}).every(Boolean) ? sanitizeLineupObj(saved.votedLineup) : null,
    myReviewerNo: saved.myReviewerNo || null,
    votesById: Object.assign({}, defaultVotes, saved.votesById || {}),
    participantCount:
      saved.participantCount != null
        ? saved.participantCount
        : START_ZERO_OFFLINE
        ? 0
        : DATA.meta.baseParticipantCount,
    danmakuPaused: false,
    danmaku: JSON.parse(JSON.stringify(DATA.initialDanmaku || [])),
    articleId: resolveBoundArticleId(),
    bgmPlaying: false
  };

  // URL ?picks=slot:id,slot:id 支持从微信外链唤起懂球帝 APP 时无缝带入已排阵容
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
          theme: state.theme,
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

  // 计算实时球迷票选最高得票 4-3-3 最佳阵 + 最佳主帅
  function computeLiveFanBestXi() {
    const topFW = getCandidatesByLineSorted('FW').slice(0, 3);
    const topMF = getCandidatesByLineSorted('MF').slice(0, 3);
    const topDF = getCandidatesByLineSorted('DF').slice(0, 4);
    const topGK = getCandidatesByLineSorted('GK').slice(0, 1);
    const topCoach = getCandidatesByLineSorted('COACH').slice(0, 1);

    function assignSmartSlots(players, slotIds) {
      const assigned = {};
      const remaining = players.slice();
      // 先按球员惯用槽位分配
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

  /* ==================== 懂球帝官方球员库实时头像同步 (/api/dqd/roster) ==================== */
  async function syncLiveDqdAvatars(forceRefresh = false) {
    const badge = document.getElementById('avatarApiStatus');
    if (!hasLocalPythonApi()) {
      if (badge) badge.textContent = `懂球帝库头像已连通(${DATA.candidates.length})`;
      return;
    }
    try {
      if (forceRefresh && badge) badge.textContent = '同步懂球帝库中...';
      const url = resolveApiUrl(`/api/dqd/roster${forceRefresh ? '?refresh=1' : ''}`);
      const resp = await fetch(url, { cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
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
      if (badge) {
        badge.textContent = `懂球帝库头像已连通(${updated})`;
      }
      if (forceRefresh) {
        renderAll();
        showToast(`已从懂球帝球员库实时刷新 ${updated} 位候选头像`);
      } else if (updated > 0) {
        renderAll();
      }
    } catch (_) {
      if (badge) badge.textContent = '懂球帝库 CDN 头像直连';
    }
  }

  /* ==================== 懂球帝端内 JSBridge 账号识别与投票服务通信 ==================== */
  function hasNativeDqdContainer() {
    return Boolean(
      IS_IN_DQD_APP ||
        (window.DQDBridge && typeof window.DQDBridge.findNative === 'function' && window.DQDBridge.findNative()) ||
        window.WebViewJavascriptBridge ||
        window.$bridge
    );
  }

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
    // 1. 优先直连 24 小时云端实时票库 (Supabase Singapore)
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
          if (data.myLineup && typeof data.myLineup === 'object' && Object.keys(data.myLineup).length === 12) {
            state.votedLineup = data.myLineup;
            state.draftLineup = Object.assign(emptyLineupMap(), data.myLineup);
            if (data.reviewerNo) state.myReviewerNo = data.reviewerNo;
          }
          persistState();
          renderAll();
          return;
        }
      } catch (_) {}
    }

    // 2. 本地 Python 服务兜底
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
      if (data.myLineup && typeof data.myLineup === 'object' && Object.keys(data.myLineup).length === 12) {
        state.votedLineup = data.myLineup;
        state.draftLineup = Object.assign(emptyLineupMap(), data.myLineup);
        if (data.reviewerNo) state.myReviewerNo = data.reviewerNo;
      }
      persistState();
      renderAll();
    } catch (_) {}
  }

  /* ==================== 渲染引擎 ==================== */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const btn = document.getElementById('btnToggleTheme');
    if (btn) {
      btn.textContent = state.theme === 'dark' ? '☀️ 日间' : '🌙 夜间';
    }
  }

  function renderHeaderMeta() {
    const partEl = document.getElementById('statParticipants');
    if (partEl) partEl.textContent = formatNumber(state.participantCount);

    const bindChip = document.getElementById('btnUserBindChip');
    if (bindChip) {
      if (state.dqdUser.isLogged && state.dqdUser.username) {
        bindChip.className = 'dp-user-bind-chip is-bound';
        bindChip.textContent = `✓ @${state.dqdUser.username}`;
      } else if (IS_IN_DQD_APP || state.env === 'app_guest') {
        bindChip.className = 'dp-user-bind-chip is-unlogged';
        bindChip.textContent = '点击登录懂球帝账号';
      } else {
        bindChip.className = 'dp-user-bind-chip hidden';
      }
    }

    const totalPicked = getPickedCount();
    const badge = document.getElementById('navPickBadge');
    if (badge) {
      if (hasVoted()) {
        badge.className = 'dp-badge-red din-num is-ready';
        badge.textContent = '已投';
      } else if (totalPicked > 0) {
        badge.className = `dp-badge-red din-num${totalPicked === 12 ? ' is-ready' : ''}`;
        badge.textContent = `${totalPicked}/12`;
      } else {
        badge.className = 'dp-badge-red din-num hidden';
      }
    }
  }

  function renderPitchStage() {
    const host = document.getElementById('pitchNodesHost');
    const coachHost = document.getElementById('coachSlotHost');
    const progEl = document.getElementById('pitchProgressText');
    if (!host || !coachHost) return;

    const lineup = getActiveLineup();
    const locked = hasVoted() || state.stage === 'finale';
    const pickedTotal = getPickedCount();

    if (progEl) {
      progEl.innerHTML = hasVoted()
        ? `已提交 <b class="din-num">12/12</b>`
        : `已选 <b class="din-num">${pickedTotal}/12</b>`;
    }

    const btnClr = document.getElementById('btnClearLineup');
    if (btnClr) btnClr.classList.toggle('hidden', locked || pickedTotal === 0);

    // 1. 模块内顶部：年度最佳主帅席栏
    const coachId = lineup.COACH;
    const coach = coachId ? candidateMap[coachId] : null;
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
        <span class="dp-coach-action-pill">+ 选主帅</span>
      `;
    } else {
      const cAva = getCandidateAvatarSrc(coach);
      coachHost.innerHTML = `
        <div class="dp-coach-left">
          <div class="dp-coach-ava">
            <img src="${escapeHtml(cAva)}" data-raw-src="${escapeHtml(coach.avatarUrl)}" alt="${escapeHtml(coach.name)}" onerror="window.__onDqdImgErr(this)" />
          </div>
          <div class="dp-coach-info">
            <div class="dp-coach-role-tag">年度最佳主帅</div>
            <div class="dp-coach-name">${escapeHtml(coach.name)}（${escapeHtml(coach.club)}）</div>
          </div>
        </div>
        <span class="dp-coach-action-pill">${locked ? '✓ 已选' : '更换'}</span>
      `;
    }

    // 2. 下方：年度最佳阵容绿茵场（空头像框下不展示任何位置小标注）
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

      const avaSrc = getCandidateAvatarSrc(player);
      return `
        <div class="dp-pnode is-filled${hasVoted() ? ' is-voted' : ''}${isFocused ? ' is-focused' : ''}"
             style="left:${slot.x}%;top:${slot.y}%;"
             data-slot-id="${slot.slotId}">
          <div class="dp-pnode-circle">
            <div class="dp-pnode-avatar-wrap">
              <img src="${escapeHtml(avaSrc)}"
                   data-raw-src="${escapeHtml(player.avatarUrl)}"
                   alt="${escapeHtml(player.name)}"
                   class="dp-pnode-avatar"
                   onerror="window.__onDqdImgErr(this)" />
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
      dockPills.innerHTML = LINE_ORDER
        .map((lc) => {
          const cnt = getPickedCount(lc);
          const lim = LINE_META[lc].limit;
          const done = cnt >= lim;
          return `
            <button type="button" class="dp-line-pill${done ? ' done' : ''}" data-dock-line="${lc}">
              <span class="lp-name">${LINE_META[lc].name}</span>
              <span class="lp-cnt">${cnt}/${lim}</span>
            </button>
          `;
        })
        .join('');
    }

    const submitBtn = document.getElementById('btnSubmitBallot');
    const submitTxt = document.getElementById('submitMainText');
    if (submitBtn && submitTxt) {
      const total = getPickedCount();
      if (hasVoted()) {
        submitBtn.disabled = false;
        submitBtn.className = 'dp-primary-capsule is-poster-ready';
        submitTxt.textContent = '已投 · 查看阵型海报';
      } else if (state.stage === 'finale') {
        submitBtn.disabled = false;
        submitBtn.className = 'dp-primary-capsule';
        submitTxt.textContent = '查看最终最佳阵';
      } else if (total < 12) {
        submitBtn.disabled = false;
        submitBtn.className = 'dp-primary-capsule';
        submitBtn.style.opacity = '0.92';
        submitTxt.textContent = `还差 ${12 - total} 人 · 继续选`;
      } else {
        submitBtn.disabled = false;
        submitBtn.style.opacity = '1';
        submitBtn.className = 'dp-primary-capsule';
        submitTxt.textContent = '提交我的最佳阵';
      }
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

    grid.innerHTML = list
      .map((c) => {
        const slotInLineup = findCandidateSlot(c.id);
        const isPicked = Boolean(slotInLineup);
        const votes = state.votesById[c.id] || 0;
        const avaSrc = getCandidateAvatarSrc(c);
        const clubSrc = getCandidateClubLogoSrc(c);
        const natSrc = getCandidateNationLogoSrc(c);
        const aura = /^#[0-9a-f]{6}$/i.test(c.color || '') ? `${c.color}50` : 'rgba(48,181,68,0.25)';

        let btnClass = 'dp-vote-btn';
        let btnLabel = '+ 选TA';
        if (hasVoted()) {
          btnClass = isPicked ? 'dp-vote-btn picked' : 'dp-vote-btn voted';
          btnLabel = isPicked ? '✓ 已投' : '未选';
        } else if (state.stage === 'finale') {
          btnClass = 'dp-vote-btn voted';
          btnLabel = '已截止';
        } else if (isPicked) {
          btnClass = 'dp-vote-btn picked';
          btnLabel = '✓ 已选';
        }

        return `
          <article class="dp-player-card${isPicked ? ' is-picked' : ''}" data-cid="${c.id}">
            <div class="dp-pcard-stage" style="--club-aura:${aura};" data-open-detail="${c.id}">
              ${
                natSrc
                  ? `<img src="${escapeHtml(natSrc)}" data-raw-src="${escapeHtml(c.nationLogoUrl)}" alt="" class="dp-pcard-flag-tl" loading="lazy" onerror="this.style.display='none'" />`
                  : ''
              }
              ${
                clubSrc
                  ? `<img src="${escapeHtml(clubSrc)}" data-raw-src="${escapeHtml(c.clubLogoUrl)}" alt="" class="dp-pcard-crest-bg" loading="lazy" onerror="this.style.display='none'" />`
                  : ''
              }
              <div class="dp-pcard-avatar-ring">
                <div class="dp-pcard-avatar-inner">
                  <img src="${escapeHtml(avaSrc)}"
                       data-raw-src="${escapeHtml(c.avatarUrl)}"
                       alt="${escapeHtml(c.name)}"
                       class="dp-pcard-avatar-img"
                       loading="lazy"
                       onerror="window.__onDqdImgErr(this)" />
                </div>
              </div>
            </div>

            <div class="dp-pcard-body">
              <div class="dp-pcard-name-row">
                <h3 class="dp-pcard-name">${escapeHtml(c.name)}</h3>
              </div>
              <p class="dp-pcard-stat">${escapeHtml(c.statHeadline)}</p>
              <button type="button" class="dp-honor-btn" data-open-detail="${c.id}">
                <span>${c.line === 'COACH' ? '执教战绩及荣誉' : '全年数据及荣誉'}</span>
                <span>›</span>
              </button>
            </div>

            <div class="dp-pcard-foot">
              <div class="dp-vote-count">
                <span class="dp-vote-prefix">球迷得票</span>
                <div class="dp-vote-mainline">
                  <span class="dp-vote-num">${formatNumber(votes)}</span>
                  <span class="dp-vote-unit">票</span>
                </div>
              </div>
              <button type="button" class="${btnClass}" data-pick-btn="${c.id}" ${locked && !isPicked ? 'disabled' : ''}>
                ${btnLabel}
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  /* ==================== 模块 2：实时票榜渲染 ==================== */
  function renderDanmaku() {
    const vp = document.getElementById('danmakuViewport');
    if (!vp) return;
    vp.classList.toggle('is-paused', state.danmakuPaused);
    const list = state.danmaku.length ? state.danmaku : DATA.initialDanmaku;
    const half = Math.ceil(list.length / 2);
    const row1 = list.slice(0, half);
    const row2 = list.slice(half).length ? list.slice(half) : row1;

    const renderRow = (items, cls) => {
      const doubled = [...items, ...items];
      return `<div class="dp-dm-track ${cls}">${doubled
        .map(
          (d) => `
          <span class="dp-dm-pill">
            <span class="dp-dm-user">@${escapeHtml(d.user)}：</span>
            <span>${escapeHtml(d.text)}</span>
            ${d.up ? `<span class="dp-dm-up">👍${d.up}</span>` : ''}
          </span>`
        )
        .join('')}</div>`;
    };
    vp.innerHTML = renderRow(row1, 'row-1') + renderRow(row2, 'row-2');
  }

  function renderRankPage() {
    // 1. 实时最高票 4-3-3 最佳阵球场图
    const liveXi = computeLiveFanBestXi();
    const livePitch = document.getElementById('liveBestXiPitch');
    const liveCoachEl = document.getElementById('liveBestXiCoach');
    if (livePitch) {
      const svgBg = `
        <svg class="dp-pitch-lines-svg" viewBox="0 0 340 336" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="168" x2="340" y2="168" stroke="rgba(255,255,255,0.11)" stroke-width="1"/>
          <circle cx="170" cy="168" r="34" fill="none" stroke="rgba(255,255,255,0.11)" stroke-width="1"/>
          <rect x="96" y="0" width="148" height="44" fill="none" stroke="rgba(255,255,255,0.11)" stroke-width="1"/>
          <rect x="96" y="292" width="148" height="44" fill="none" stroke="rgba(255,255,255,0.11)" stroke-width="1"/>
        </svg>
      `;
      const nodesHtml = PITCH_SLOTS.map((slot) => {
        const p = liveXi.slots[slot.slotId];
        if (!p) return '';
        const v = state.votesById[p.id] || 0;
        const ava = getCandidateAvatarSrc(p);
        return `
          <div class="dp-live-node" style="left:${slot.x}%;top:${slot.y}%;" data-open-detail="${p.id}">
            <div class="dp-live-node-ava">
              <img src="${escapeHtml(ava)}" data-raw-src="${escapeHtml(p.avatarUrl)}" alt="${escapeHtml(p.name)}" onerror="window.__onDqdImgErr(this)" />
            </div>
            <span class="dp-live-node-name">${escapeHtml(p.name)}</span>
            <span class="dp-live-node-votes">${formatWanVotes(v)}</span>
          </div>
        `;
      }).join('');
      livePitch.innerHTML = svgBg + nodesHtml;
    }

    if (liveCoachEl) {
      const topCoach = liveXi.slots.COACH;
      if (topCoach) {
        const cv = state.votesById[topCoach.id] || 0;
        const cAva = getCandidateAvatarSrc(topCoach);
        liveCoachEl.innerHTML = `
          <div style="display:flex;align-items:center;gap:9px;min-width:0;cursor:pointer;" data-open-detail="${topCoach.id}">
            <img src="${escapeHtml(cAva)}" data-raw-src="${escapeHtml(topCoach.avatarUrl)}" alt="${escapeHtml(topCoach.name)}" style="width:34px;height:34px;border-radius:100px;object-fit:cover;box-shadow:0 0 0 1.5px #FFD58D;" onerror="window.__onDqdImgErr(this)" />
            <div style="min-width:0;">
              <div style="font-size:10.5px;color:#FFD58D;font-weight:600;">领跑年度最佳主帅</div>
              <div style="font-size:12.5px;font-weight:600;color:#FFFFFF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(topCoach.name)}（${escapeHtml(topCoach.club)}）</div>
            </div>
          </div>
          <span class="din-num" style="color:#5CE070;font-weight:700;font-size:13px;flex-shrink:0;">${formatNumber(cv)} 票</span>
        `;
      }
    }

    // 2. 五大分榜切换状态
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
        <span><i class="dp-lg-dot fan"></i>${LINE_META[tabLine].name}得票前 <b class="din-num">${cutoff}</b> 名入选${tabLine === 'COACH' ? '年度最佳主帅' : '年度最佳阵容'}</span>
      `;
    }

    // 三甲台 (NO.2 | NO.1 | NO.3)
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
          const inXi = rk <= cutoff;
          const isMyVote = Boolean(findCandidateSlot(item.id));
          const ava = getCandidateAvatarSrc(item);
          return `
            <div class="dp-podium-card rank-${rk}" data-open-detail="${item.id}">
              <span class="dp-podium-rank-tag">NO.${rk}${isMyVote ? ' · 已选' : ''}</span>
              <div class="dp-podium-ava">
                <img src="${escapeHtml(ava)}" data-raw-src="${escapeHtml(item.avatarUrl)}" alt="${escapeHtml(item.name)}" onerror="window.__onDqdImgErr(this)" />
              </div>
              <div class="dp-podium-name">${escapeHtml(item.name)}</div>
              <div class="dp-podium-club">${escapeHtml(item.club)}</div>
              <div class="dp-podium-votes">${formatWanVotes(v)}</div>
              <span class="dp-podium-in-tag${inXi ? '' : ' out'}">${inXi ? '当前入围最佳阵' : '提名追赶中'}</span>
            </div>
          `;
        })
        .join('');
    }

    // 完整列表
    const listHost = document.getElementById('rankListContainer');
    if (listHost) {
      listHost.innerHTML = sorted
        .map((c, idx) => {
          const rk = idx + 1;
          const v = state.votesById[c.id] || 0;
          const pct = Math.max(4, Math.round((v / maxVotes) * 100));
          const inXi = rk <= cutoff;
          const isMyVote = Boolean(findCandidateSlot(c.id));
          const ava = getCandidateAvatarSrc(c);
          return `
            <div class="dp-rank-row${inXi ? ' is-qualify' : ''}" data-open-detail="${c.id}">
              <span class="dp-rank-no">${String(rk).padStart(2, '0')}</span>
              <div class="dp-rank-ava">
                <img src="${escapeHtml(ava)}" data-raw-src="${escapeHtml(c.avatarUrl)}" alt="${escapeHtml(c.name)}" loading="lazy" onerror="window.__onDqdImgErr(this)" />
              </div>
              <div class="dp-rank-main">
                <div class="dp-rank-top">
                  <div class="dp-rank-name-wrap">
                    <span class="dp-rank-name">${escapeHtml(c.name)}</span>
                    ${inXi ? `<span class="dp-qualify-chip">入选线</span>` : ''}
                    ${isMyVote ? `<span class="dp-qualify-chip">✓已选</span>` : ''}
                  </div>
                  <span class="dp-rank-votes">${formatNumber(v)} 票</span>
                </div>
                <div class="dp-rank-sub">${escapeHtml(c.club)} · ${escapeHtml(c.statHeadline)}</div>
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
    applyTheme();
    renderHeaderMeta();
    renderPitchStage();
    renderFilterChipsAndDock();
    renderCandidateGrid();
    renderDanmaku();
    renderRankPage();

    document.querySelectorAll('#pageNavTabs .dp-top-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.page === state.activePage);
    });
    document.getElementById('pageVote')?.classList.toggle('hidden', state.activePage !== 'vote');
    document.getElementById('pageRank')?.classList.toggle('hidden', state.activePage !== 'rank');
    document.getElementById('votingDock')?.classList.toggle('hidden', state.activePage !== 'vote');
  }

  /* ==================== 选人 / 换人 / 提交交互逻辑 ==================== */
  function placeCandidateIntoSlot(candidateId, targetSlotId) {
    if (hasVoted() || state.stage === 'finale') return;
    const c = candidateMap[candidateId];
    const slotDef = ALL_SLOTS.find((s) => s.slotId === targetSlotId);
    if (!c || !slotDef || c.line !== slotDef.line) return;

    // 若该球员已在其他同线槽位，先清空旧槽位或与目标槽位互换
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
      showToast(`已从阵中撤下 ${c.name}`);
      return;
    }

    const lineSlots = SLOTS_BY_LINE[c.line] || [];
    // 优先放入球员惯用位置，其次放入该线第一个空位
    let emptySlot =
      c.preferredSlot && lineSlots.includes(c.preferredSlot) && !state.draftLineup[c.preferredSlot]
        ? c.preferredSlot
        : lineSlots.find((sid) => !state.draftLineup[sid]);

    if (emptySlot) {
      placeCandidateIntoSlot(candidateId, emptySlot);
      return;
    }

    // 该位置线已满：若是单席位（门将/主帅）直接替换，多席位弹出“替换哪一位”抽屉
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
    body.innerHTML = html;
    mask.classList.remove('hidden');
  }

  function closeModal() {
    const mask = document.getElementById('modalBackdrop');
    if (mask) mask.classList.add('hidden');
    state.focusedSlotId = null;
    renderPitchStage();
  }

  // 点击球场任一位置：弹出该位置候选快选抽屉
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
            const ava = getCandidateAvatarSrc(c);
            const votes = state.votesById[c.id] || 0;
            return `
              <div class="dp-picker-item${isHere ? ' is-here' : ''}">
                <div class="dp-picker-ava" data-open-detail="${c.id}">
                  <img src="${escapeHtml(ava)}" data-raw-src="${escapeHtml(c.avatarUrl)}" alt="${escapeHtml(c.name)}" onerror="window.__onDqdImgErr(this)" />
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
        <div class="dp-picker-title">${LINE_META[newCandidate.line].name}已选满 ${lineSlots.length} 人 · 请选择要替换的球员</div>
      </div>
      <div class="dp-picker-list">
        ${lineSlots
          .map((sid) => {
            const oldP = candidateMap[state.draftLineup[sid]];
            const ava = oldP ? getCandidateAvatarSrc(oldP) : '';
            return `
              <div class="dp-picker-item">
                <div class="dp-picker-ava">
                  ${oldP ? `<img src="${escapeHtml(ava)}" data-raw-src="${escapeHtml(oldP.avatarUrl)}" alt="${escapeHtml(oldP.name)}" onerror="window.__onDqdImgErr(this)" />` : ''}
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

  /* ==================== 全年数据及荣誉三栏弹窗 (俱乐部与国家队各自独立量纲多维图) ==================== */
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
    if (!rangeObj || rangeObj.max <= 0) return 0.2;
    if (isRate) {
      if (v <= 0) return 0.18;
      const span = Math.max(0.01, rangeObj.max - rangeObj.min);
      const low = rangeObj.min - span * 0.35;
      const high = rangeObj.max + span * 0.12;
      const ratio = (v - low) / Math.max(0.01, high - low);
      return Math.min(0.97, Math.max(0.32, ratio));
    }
    if (v <= 0) return 0.16;
    const ratio = v / rangeObj.max;
    return Math.min(0.97, Math.max(0.24, 0.20 + 0.77 * ratio));
  }

  function buildRadarSvg(candidate, scopeData, scopeKey = 'club') {
    const bm = (RADAR_SCOPE_BENCHMARKS[scopeKey] && RADAR_SCOPE_BENCHMARKS[scopeKey][candidate.line]) || {};
    let axes = [];
    if (candidate.line === 'FW') {
      axes = [
        { label: '出场', display: scopeData.apps, norm: normalizeScopeAxis(scopeData.apps, bm.apps, false) },
        { label: '进球', display: scopeData.goals, norm: normalizeScopeAxis(scopeData.goals, bm.goals, false) },
        { label: '助攻', display: scopeData.assists, norm: normalizeScopeAxis(scopeData.assists, bm.assists, false) },
        { label: '关键传球', display: scopeData.keyPasses, norm: normalizeScopeAxis(scopeData.keyPasses, bm.keyPasses, false) },
        { label: '预期进球', display: scopeData.xg, norm: normalizeScopeAxis(scopeData.xg, bm.xg, false) },
        { label: '成功过人', display: scopeData.dribblesWon, norm: normalizeScopeAxis(scopeData.dribblesWon, bm.dribblesWon, false) }
      ];
    } else if (candidate.line === 'MF') {
      const ga = Number(scopeData.goals || 0) + Number(scopeData.assists || 0);
      axes = [
        { label: '出场', display: scopeData.apps, norm: normalizeScopeAxis(scopeData.apps, bm.apps, false) },
        { label: '传球成功率', display: `${scopeData.passAccuracy}%`, norm: normalizeScopeAxis(scopeData.passAccuracy, bm.passAccuracy, true) },
        { label: '夺回球权', display: scopeData.ballRecovery, norm: normalizeScopeAxis(scopeData.ballRecovery, bm.ballRecovery, false) },
        { label: '关键传球', display: scopeData.keyPasses, norm: normalizeScopeAxis(scopeData.keyPasses, bm.keyPasses, false) },
        { label: '抢断', display: scopeData.tackles, norm: normalizeScopeAxis(scopeData.tackles, bm.tackles, false) },
        { label: '进球+助攻', display: ga, norm: normalizeScopeAxis(ga, bm.ga, false) }
      ];
    } else if (candidate.line === 'DF') {
      axes = [
        { label: '出场', display: scopeData.apps, norm: normalizeScopeAxis(scopeData.apps, bm.apps, false) },
        { label: '零封', display: scopeData.cleanSheets, norm: normalizeScopeAxis(scopeData.cleanSheets, bm.cleanSheets, false) },
        { label: '夺回球权', display: scopeData.ballRecovery, norm: normalizeScopeAxis(scopeData.ballRecovery, bm.ballRecovery, false) },
        { label: '抢断', display: scopeData.tackles, norm: normalizeScopeAxis(scopeData.tackles, bm.tackles, false) },
        { label: '解围', display: scopeData.clearances, norm: normalizeScopeAxis(scopeData.clearances, bm.clearances, false) },
        { label: '传球成功率', display: `${scopeData.passAccuracy}%`, norm: normalizeScopeAxis(scopeData.passAccuracy, bm.passAccuracy, true) }
      ];
    } else {
      axes = [
        { label: '出场', display: scopeData.apps, norm: normalizeScopeAxis(scopeData.apps, bm.apps, false) },
        { label: '零封', display: scopeData.cleanSheets, norm: normalizeScopeAxis(scopeData.cleanSheets, bm.cleanSheets, false) },
        { label: '总扑救', display: scopeData.saves, norm: normalizeScopeAxis(scopeData.saves, bm.saves, false) },
        { label: '禁区扑救', display: scopeData.boxSaves, norm: normalizeScopeAxis(scopeData.boxSaves, bm.boxSaves, false) },
        { label: '夺回球权', display: scopeData.ballRecovery, norm: normalizeScopeAxis(scopeData.ballRecovery, bm.ballRecovery, false) },
        { label: '官方均分', display: scopeData.rating, norm: normalizeScopeAxis(scopeData.rating, bm.rating, true) }
      ];
    }

    const isNt = scopeKey === 'nt';
    const strokeCol = isNt ? '#1D9FF9' : '#30B544';
    const fillCol = isNt ? 'rgba(29, 159, 249, 0.20)' : 'rgba(48, 181, 68, 0.20)';

    const cx = 156;
    const cy = 108;
    const R = 66;
    const N = axes.length;
    const angleAt = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / N;

    const rings = [0.5, 1.0]
      .map((ratio) => {
        const pts = axes
          .map((_, i) => {
            const a = angleAt(i);
            return `${(cx + R * ratio * Math.cos(a)).toFixed(1)},${(cy + R * ratio * Math.sin(a)).toFixed(1)}`;
          })
          .join(' ');
        return `<polygon points="${pts}" fill="none" stroke="var(--dp-radar-grid)" stroke-width="1"/>`;
      })
      .join('');

    const spokes = axes
      .map((_, i) => {
        const a = angleAt(i);
        return `<line x1="${cx}" y1="${cy}" x2="${(cx + R * Math.cos(a)).toFixed(1)}" y2="${(cy + R * Math.sin(a)).toFixed(1)}" stroke="var(--dp-radar-grid)" stroke-width="1"/>`;
      })
      .join('');

    const dataPts = axes
      .map((ax, i) => {
        const a = angleAt(i);
        return `${(cx + R * ax.norm * Math.cos(a)).toFixed(1)},${(cy + R * ax.norm * Math.sin(a)).toFixed(1)}`;
      })
      .join(' ');

    const labels = axes
      .map((ax, i) => {
        const a = angleAt(i);
        const lx = cx + (R + 34) * Math.cos(a);
        const ly = cy + (R + 22) * Math.sin(a);
        return `
          <text x="${lx.toFixed(1)}" y="${(ly - 4).toFixed(1)}" text-anchor="middle" fill="var(--dp-color3)" font-size="10.5" font-weight="500">${ax.label}</text>
          <text x="${lx.toFixed(1)}" y="${(ly + 10).toFixed(1)}" text-anchor="middle" fill="${strokeCol}" font-family="D-DIN Exp, sans-serif" font-size="11" font-weight="700">${ax.display}</text>
        `;
      })
      .join('');

    return `
      <svg class="dp-hm-radar-svg" viewBox="0 0 312 216" aria-label="${isNt ? '2026国家队独立多维图' : '2026俱乐部独立多维图'}">
        ${rings}
        ${spokes}
        <polygon points="${dataPts}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="2"/>
        ${labels}
      </svg>
    `;
  }

  function openCandidateDetailModal(candidateId, activeTab = 'club') {
    const c = candidateMap[candidateId];
    if (!c) return;
    const ava = getCandidateAvatarSrc(c);

    if (c.line === 'COACH') {
      const cr = c.stats;
      const trophyRows = (c.honors.team || [])
        .map((h) => {
          const ico = DATA.trophyIcons[h] ? resolveAssetUrl(DATA.trophyIcons[h]) : '';
          const isChamp = h.includes('冠军');
          return `
            <div class="dp-hm-row${isChamp ? ' is-champ' : ''}">
              <span>${escapeHtml(h)}</span>
              ${ico ? `<img src="${escapeHtml(ico)}" alt="" class="dp-hm-trophy-img" />` : ''}
            </div>
          `;
        })
        .join('');

      openModal(`
        <div class="dp-honors-modal-head">
          <div class="dp-hm-ava"><img src="${escapeHtml(ava)}" data-raw-src="${escapeHtml(c.avatarUrl)}" alt="${escapeHtml(c.name)}" onerror="window.__onDqdImgErr(this)" /></div>
          <div>
            <div class="dp-hm-title">${escapeHtml(c.name)}</div>
            <div class="dp-hm-sub">${escapeHtml(c.club)} · 年度最佳主帅候选</div>
          </div>
        </div>
        <div class="dp-hm-stat-grid" style="margin-bottom:12px;">
          <div class="dp-hm-stat-cell"><div class="dp-hm-stat-val">${cr.matches}</div><div class="dp-hm-stat-lbl">执教场次</div></div>
          <div class="dp-hm-stat-cell"><div class="dp-hm-stat-val" style="color:var(--dp-color1);">${cr.wins}</div><div class="dp-hm-stat-lbl">年度胜场</div></div>
          <div class="dp-hm-stat-cell"><div class="dp-hm-stat-val" style="color:var(--dp-color1);">${cr.winRate}</div><div class="dp-hm-stat-lbl">年度胜率</div></div>
          <div class="dp-hm-stat-cell"><div class="dp-hm-stat-val">${cr.draws}/${cr.losses}</div><div class="dp-hm-stat-lbl">平 / 负</div></div>
          <div class="dp-hm-stat-cell"><div class="dp-hm-stat-val">${cr.goalsFor}</div><div class="dp-hm-stat-lbl">球队总进球</div></div>
          <div class="dp-hm-stat-cell"><div class="dp-hm-stat-val">${cr.trophies}冠</div><div class="dp-hm-stat-lbl">2026冠军数</div></div>
        </div>
        <div class="dp-hm-sec">
          <div class="dp-hm-sec-title"><i class="dp-hm-bar gold"></i>2026 执教集体荣誉</div>
          <div class="dp-hm-list">${trophyRows}</div>
        </div>
        <div class="dp-hm-sec">
          <div class="dp-hm-sec-title"><i class="dp-hm-bar"></i>2026 个人荣誉</div>
          <div class="dp-hm-list">${(c.honors.personal || []).map((p) => `<div class="dp-hm-row"><span>${escapeHtml(p)}</span></div>`).join('')}</div>
        </div>
      `);
      return;
    }

    const tab = activeTab;
    const scopeObj = tab === 'nt' ? c.annualSplit.nt : c.annualSplit.club;
    let bodySection = '';

    if (tab === 'honors') {
      const teamList = (c.honors.team || [])
        .map((h) => {
          const ico = DATA.trophyIcons[h] ? resolveAssetUrl(DATA.trophyIcons[h]) : '';
          const isChamp = h.includes('冠军');
          return `
            <div class="dp-hm-row${isChamp ? ' is-champ' : ''}">
              <span>${escapeHtml(h)}</span>
              ${ico ? `<img src="${escapeHtml(ico)}" alt="" class="dp-hm-trophy-img" />` : ''}
            </div>
          `;
        })
        .join('');
      const personalList = (c.honors.personal || [])
        .map((h) => {
          const ico = DATA.trophyIcons[h] ? resolveAssetUrl(DATA.trophyIcons[h]) : '';
          return `
            <div class="dp-hm-row">
              <span>${escapeHtml(h)}</span>
              ${ico ? `<img src="${escapeHtml(ico)}" alt="" class="dp-hm-trophy-img" />` : ''}
            </div>
          `;
        })
        .join('');
      bodySection = `
        <div class="dp-hm-sec">
          <div class="dp-hm-sec-title"><i class="dp-hm-bar gold"></i>2026 集体荣誉（${escapeHtml(c.club)} / ${escapeHtml(c.nation)}）</div>
          <div class="dp-hm-list">${teamList || '<div class="dp-hm-row">2026核心赛事主力</div>'}</div>
        </div>
        <div class="dp-hm-sec">
          <div class="dp-hm-sec-title"><i class="dp-hm-bar"></i>2026 个人奖项与最佳阵</div>
          <div class="dp-hm-list">${personalList || '<div class="dp-hm-row">懂球帝年度最佳阵官方提名</div>'}</div>
        </div>
      `;
    } else {
      let cells = [];
      if (c.line === 'FW') {
        cells = [
          ['出场 / 首发', `${scopeObj.apps} / ${scopeObj.starts}`],
          ['进球', scopeObj.goals],
          ['助攻', scopeObj.assists],
          ['关键传球', scopeObj.keyPasses],
          ['预期进球 xG', scopeObj.xg],
          ['成功过人', scopeObj.dribblesWon]
        ];
      } else if (c.line === 'MF') {
        cells = [
          ['出场 / 首发', `${scopeObj.apps} / ${scopeObj.starts}`],
          ['进球 / 助攻', `${scopeObj.goals} / ${scopeObj.assists}`],
          ['传球成功率', `${scopeObj.passAccuracy}%`],
          ['关键传球', scopeObj.keyPasses],
          ['夺回球权', scopeObj.ballRecovery],
          ['抢断 / 拦截', `${scopeObj.tackles} / ${scopeObj.interceptions}`]
        ];
      } else if (c.line === 'DF') {
        cells = [
          ['出场 / 首发', `${scopeObj.apps} / ${scopeObj.starts}`],
          ['球队零封', `${scopeObj.cleanSheets}场`],
          ['进球 / 助攻', `${scopeObj.goals} / ${scopeObj.assists}`],
          ['夺回球权', scopeObj.ballRecovery],
          ['抢断 / 拦截', `${scopeObj.tackles} / ${scopeObj.interceptions}`],
          ['解围 / 传球成功率', `${scopeObj.clearances} / ${scopeObj.passAccuracy}%`]
        ];
      } else {
        cells = [
          ['出场 / 首发', `${scopeObj.apps} / ${scopeObj.starts}`],
          ['零封场次', `${scopeObj.cleanSheets}场`],
          ['总扑救', `${scopeObj.saves}次`],
          ['禁区内扑救', `${scopeObj.boxSaves}次`],
          ['夺回球权', scopeObj.ballRecovery],
          ['官方均分', scopeObj.rating || '-']
        ];
      }

      const scopeAccent = tab === 'nt' ? 'var(--dp-blue)' : 'var(--dp-color1)';
      bodySection = `
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--dp-color4);margin-bottom:8px;">
          <span style="color:${scopeAccent};font-weight:600;">● ${tab === 'club' ? escapeHtml(c.club) : escapeHtml(c.nation)}</span>
          <span class="din-num">2026.01 - 12</span>
        </div>
        <div class="dp-hm-radar-box">${buildRadarSvg(c, scopeObj, tab === 'nt' ? 'nt' : 'club')}</div>
        <div class="dp-hm-stat-grid">
          ${cells
            .map(
              ([lbl, val]) => `
            <div class="dp-hm-stat-cell">
              <div class="dp-hm-stat-val">${escapeHtml(val)}</div>
              <div class="dp-hm-stat-lbl">${escapeHtml(lbl)}</div>
            </div>`
            )
            .join('')}
        </div>
      `;
    }

    openModal(`
      <div class="dp-honors-modal-head">
        <div class="dp-hm-ava"><img src="${escapeHtml(ava)}" data-raw-src="${escapeHtml(c.avatarUrl)}" alt="${escapeHtml(c.name)}" onerror="window.__onDqdImgErr(this)" /></div>
        <div>
          <div class="dp-hm-title">${escapeHtml(c.name)}</div>
          <div class="dp-hm-sub">${escapeHtml(c.club)} / ${escapeHtml(c.nation)}（全年 ${c.stats.apps} 场）</div>
        </div>
      </div>
      <div class="dp-hm-tabs">
        <button type="button" class="dp-hm-tab${tab === 'club' ? ' active' : ''}" data-detail-cid="${c.id}" data-detail-tab="club">俱乐部(${c.annualSplit.club.apps}场)</button>
        <button type="button" class="dp-hm-tab${tab === 'nt' ? ' active' : ''}" data-detail-cid="${c.id}" data-detail-tab="nt">国家队(${c.annualSplit.nt.apps}场)</button>
        <button type="button" class="dp-hm-tab${tab === 'honors' ? ' active' : ''}" data-detail-cid="${c.id}" data-detail-tab="honors">全年荣誉</button>
      </div>
      ${bodySection}
    `);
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

    // 1. 优先提交至 24 小时云端实时票库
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
          state.votedLineup = latest.myLineup || payloadLineup;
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
            state.votedLineup = res.data.myLineup;
            if (res.data.votesById) Object.assign(state.votesById, res.data.votesById);
            if (typeof res.data.participantCount === 'number') state.participantCount = res.data.participantCount;
            persistState();
            renderAll();
          }
          return;
        }
      } catch (_) {}
    }

    // 2. 本地同源实时票库服务兜底
    if (hasLocalPythonApi()) {
      try {
        const resp = await fetch(resolveApiUrl('/api/vote'), {
          method: 'POST',
          headers: buildAuthHeaders(),
          body: JSON.stringify({ lineup: payloadLineup, formation: '4-3-3' })
        });
        const res = await resp.json();
        if (res && res.ok) {
          state.votedLineup = res.myLineup || payloadLineup;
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
          if (res.myLineup) {
            state.votedLineup = res.myLineup;
            persistState();
            renderAll();
          }
          return;
        }
      } catch (_) {
        // 离线回退至本地状态保存
      }
    }

    // 纯静态/离线模式本地计票兜底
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
      <div class="dp-rules-box">
        <h3>${mode === 'wechat' ? '请前往懂球帝 APP 提交最佳阵' : '请登录懂球帝账号'}</h3>
        <div class="dp-rule-item">
          <strong>已为你自动保留当前排好的 4-3-3 阵容</strong>
          为保障评选公平真实，每个懂球帝账号限投 1 次。点击下方按钮一键唤起懂球帝 APP 即可直接提交选票。
        </div>
        <a href="${escapeHtml(scheme)}" class="dp-primary-capsule" style="width:100%;text-decoration:none;margin-top:8px;">一键打开懂球帝 APP 提交</a>
      </div>
    `);
  }

  function openRulesModal() {
    openModal(`
      <div class="dp-rules-box">
        <h3>2026足坛年度最佳阵容 · 评选规则</h3>
        <div class="dp-rule-item">
          <strong>1. 阵型与候选编制（4-3-3 + 最佳主帅）</strong>
          本次评选采用经典 <span class="din-num">4-3-3</span> 阵型，由官方基于 <span class="din-num">2026</span> 自然年（<span class="din-num">2026.01.01 - 12.20</span>）俱乐部与国家队表现提名 <span class="din-num">35</span> 名球员（门将 <span class="din-num">5</span> 人、后卫 <span class="din-num">10</span> 人、中场 <span class="din-num">10</span> 人、前锋 <span class="din-num">10</span> 人）及 <span class="din-num">5</span> 名年度主帅候选。
        </div>
        <div class="dp-rule-item">
          <strong>2. 纯球迷得票排名机制</strong>
          最佳阵容与最佳主帅 <span class="din-num">100%</span> 纯按懂球帝球迷真实投票得票数决定：前锋前 <span class="din-num">3</span> 名、中场前 <span class="din-num">3</span> 名、后卫前 <span class="din-num">4</span> 名、门将第 <span class="din-num">1</span> 名与主帅第 <span class="din-num">1</span> 名最终加冕年度最佳阵容。
        </div>
        <div class="dp-rule-item">
          <strong>3. 账号防刷与选票要求</strong>
          每个懂球帝账号限提交 <span class="din-num">1</span> 次完整阵容（须选满 <span class="din-num">11</span> 名球员 + <span class="din-num">1</span> 名主教练共 <span class="din-num">12</span> 人），提交后即可生成带懂球帝昵称的专属 <span class="din-num">4-3-3</span> 绿茵阵型海报。
        </div>
      </div>
    `);
  }

  /* ==================== 专属 4-3-3 绿茵阵型分享海报 Canvas 高清绘制 ==================== */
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

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  async function drawBestXiPoster(canvas, mode) {
    if (!canvas) return;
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

    const brandImgPromise = loadPosterImg(resolveAssetUrl('./assets/brand/dqd-logo-white.png'));
    const avatarPromises = {};
    ALL_SLOTS.forEach((s) => {
      const p = slotPlayerMap[s.slotId];
      if (p) {
        avatarPromises[s.slotId] = loadPosterImg(getCandidateAvatarSrc(p), p.avatarUrl);
      }
    });

    const brandImg = await brandImgPromise;
    const loadedAvatars = {};
    for (const s of ALL_SLOTS) {
      loadedAvatars[s.slotId] = avatarPromises[s.slotId] ? await avatarPromises[s.slotId] : null;
    }
    if (!canvas.isConnected) return;

    const ctx = canvas.getContext('2d');
    const W = canvas.width;  // 720
    const H = canvas.height; // 1160

    // 1. 赛事暗色底
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#1D2328');
    bg.addColorStop(0.6, '#161B1F');
    bg.addColorStop(1, '#111518');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W / 2, 95, 20, W / 2, 95, 340);
    glow.addColorStop(0, 'rgba(48, 181, 68, 0.24)');
    glow.addColorStop(1, 'rgba(48, 181, 68, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, 380);

    // 2. 顶部懂球帝官方横版联合标识
    const logoH = 36;
    const logoW = Math.round(logoH * (423 / 108));
    const logoX = 176;
    const logoY = 50;
    if (brandImg) ctx.drawImage(brandImg, logoX, logoY, logoW, logoH);
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fillRect(logoX + logoW + 18, logoY + 4, 1.5, 28);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 21px "Source Han Sans SC", "PingFang SC", sans-serif';
    ctx.fillText('2026年度评选', logoX + logoW + 36, logoY + 26);

    // 主标题
    ctx.textAlign = 'center';
    ctx.fillStyle = '#30B544';
    ctx.font = '700 44px "D-DIN Exp", sans-serif';
    const yStr = '2026 ';
    const tStr = '足坛年度最佳阵容';
    const yW = ctx.measureText(yStr).width;
    ctx.font = '800 42px "Source Han Sans SC", "PingFang SC", sans-serif';
    const tW = ctx.measureText(tStr).width;
    const sx = (W - (yW + tW)) / 2;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#30B544';
    ctx.font = '700 44px "D-DIN Exp", sans-serif';
    ctx.fillText(yStr, sx, 142);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 42px "Source Han Sans SC", "PingFang SC", sans-serif';
    ctx.fillText(tStr, sx + yW, 142);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFD58D';
    ctx.font = '500 19px "PingFang SC", sans-serif';
    const nick = state.dqdUser.username ? `@${state.dqdUser.username} · ` : '';
    const subTxt = isPersonal
      ? `${nick}第 ${formatNumber(state.myReviewerNo || state.participantCount)} 位懂球帝最佳阵评选官`
      : `实时球迷票选年度最佳阵容 · 已有 ${formatNumber(state.participantCount)} 人参与`;
    ctx.fillText(subTxt, W / 2, 178, W - 88);

    const px = 48;
    const pw = W - 96; // 624

    // 3. 主帅与最佳阵容统一模块背景（无碎线外框）
    ctx.fillStyle = '#20272D';
    roundRect(ctx, 32, 194, W - 64, 766, 16);
    ctx.fill();

    const coach = slotPlayerMap.COACH;
    const cyBar = 210;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    roundRect(ctx, px, cyBar, pw, 74, 10);
    ctx.fill();

    if (coach) {
      const cImg = loadedAvatars.COACH;
      const cr = 26;
      const ccx = px + 44;
      const ccy = cyBar + 39;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ccx, ccy, cr, 0, Math.PI * 2);
      ctx.clip();
      if (cImg) ctx.drawImage(cImg, ccx - cr, ccy - cr, cr * 2, cr * 2);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(ccx, ccy, cr, 0, Math.PI * 2);
      ctx.strokeStyle = '#FFD58D';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFD58D';
      ctx.font = '600 16px "PingFang SC", sans-serif';
      ctx.fillText(`年度最佳主帅 · ${coach.club}`, px + 84, cyBar + 31);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 22px "PingFang SC", sans-serif';
      ctx.fillText(`${coach.name}（${coach.statHeadline}）`, px + 84, cyBar + 60, pw - 104);
    }

    // 4. 最佳阵容绿茵球场主舞台
    const py = 296;
    const ph = 648;

    ctx.save();
    roundRect(ctx, px, py, pw, ph, 12);
    ctx.clip();
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#1B4328' : '#173A22';
      ctx.fillRect(px, py + i * (ph / 10), pw, ph / 10 + 1);
    }
    // 球场简洁白线（无冗余外框线）
    ctx.strokeStyle = 'rgba(255,255,255,0.13)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, py + ph / 2);
    ctx.lineTo(px + pw, py + ph / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px + pw / 2, py + ph / 2, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(px + pw / 2 - 136, py, 272, 82);
    ctx.strokeRect(px + pw / 2 - 136, py + ph - 82, 272, 82);
    ctx.restore();

    // 绘制 11 名球员真实懂球帝头像节点
    PITCH_SLOTS.forEach((slot) => {
      const p = slotPlayerMap[slot.slotId];
      if (!p) return;
      const cx = px + (slot.x / 100) * pw;
      const cy = py + (slot.y / 100) * ph;
      const r = 40;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#1D2328';
      ctx.fill();
      ctx.clip();
      const avaImg = loadedAvatars[slot.slotId];
      if (avaImg) {
        ctx.drawImage(avaImg, cx - r, cy - r, r * 2, r * 2);
      } else {
        ctx.fillStyle = '#262E35';
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.font = '600 20px "PingFang SC", sans-serif';
        ctx.fillText(p.name.slice(0, 2), cx, cy + 7);
      }
      ctx.restore();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = isPersonal ? '#30B544' : '#FFD58D';
      ctx.lineWidth = 3;
      ctx.stroke();

      // 姓名铭牌
      const label = p.name;
      ctx.font = '600 17px "PingFang SC", sans-serif';
      const tw = Math.min(138, ctx.measureText(label).width + 20);
      ctx.fillStyle = 'rgba(12, 16, 20, 0.88)';
      roundRect(ctx, cx - tw / 2, cy + r + 5, tw, 26, 6);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + r + 23, tw - 10);
    });

    // 5. 底部扫码引导卡
    const fy = 968;
    const fh = 144;
    ctx.fillStyle = '#262E35';
    roundRect(ctx, px, fy, pw, fh, 12);
    ctx.fill();

    const qrSize = 100;
    const qrX = px + pw - 22 - qrSize;
    const qrY = fy + 22;
    const maxTxtW = qrX - (px + 24) - 16;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 22px "PingFang SC", sans-serif';
    ctx.fillText('上懂球帝 APP · 排出你的年度最佳11人', px + 24, fy + 48, maxTxtW);
    ctx.fillStyle = '#929CAD';
    ctx.font = '400 15.5px "PingFang SC", sans-serif';
    ctx.fillText('35大球星+5大名帅提名 · 100%纯按球迷得票排名', px + 24, fy + 82, maxTxtW);
    ctx.fillStyle = '#30B544';
    ctx.font = '500 16px "PingFang SC", sans-serif';
    ctx.fillText('每个懂球帝账号限投一次 · 长按保存分享你的专属阵型', px + 24, fy + 114, maxTxtW);

    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, qrX, qrY, qrSize, qrSize, 8);
    ctx.fill();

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
          <div style="font-size:16px;font-weight:600;color:var(--dp-color2);">${useMode === 'ballot' ? '我的 2026 足坛年度最佳阵容海报' : '2026 足坛年度最佳阵 · 实时领跑海报'}</div>
          <div style="font-size:11.5px;color:var(--dp-color4);margin-top:2px;">支持一键保存高清 PNG 或复制链接分享好友</div>
        </div>
        <div class="dp-poster-canvas-box" id="posterBox">
          <canvas id="bestXiPosterCanvas" width="720" height="1160"></canvas>
        </div>
        <div class="dp-poster-actions">
          <button type="button" class="dp-btn-outline" id="btnCopyShareLink">复制分享链接</button>
          <button type="button" class="dp-primary-capsule" id="btnDownloadPoster">保存高清海报</button>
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
        showToast('高清阵型海报已触发下载/长按可保存');
      } catch (_) {
        showToast('请直接长按上方阵型图保存至相册');
      }
    });

    document.getElementById('btnCopyShareLink')?.addEventListener('click', async () => {
      const shareUrl = window.location.href.split('?')[0].split('#')[0];
      const text = `我在懂球帝排出了2026足坛年度最佳4-3-3阵容，快来选出你的年度最佳11人+主帅：${shareUrl}`;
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
        showToast(`请复制分享链接：${shareUrl}`);
      }
    });
  }

  /* ==================== 背景音乐随机循环控制 (参照年度MVP) ==================== */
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
          showToast('当前浏览器需轻触交互后开启音频');
        });
    }
  }

  /* ==================== 全局事件委托绑定 ==================== */
  function bindEvents() {
    // 顶部主导航切换
    document.getElementById('pageNavTabs')?.addEventListener('click', (ev) => {
      const tab = ev.target.closest('.dp-top-tab');
      if (!tab) return;
      state.activePage = tab.dataset.page === 'rank' ? 'rank' : 'vote';
      history.replaceState(null, '', `#${state.activePage}`);
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // 球场 11 槽位点击 / 移除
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

    // 主帅席点击
    document.getElementById('coachSlotHost')?.addEventListener('click', () => {
      openSlotPickerModal('COACH');
    });

    // 热榜一键参考排阵 & 清空
    document.getElementById('btnAutoHotFill')?.addEventListener('click', () => {
      if (hasVoted() || state.stage === 'finale') return;
      const liveXi = computeLiveFanBestXi();
      ALL_SLOTS.forEach((s) => {
        state.draftLineup[s.slotId] = liveXi.slots[s.slotId]?.id || null;
      });
      persistState();
      renderAll();
      showToast('已按当前球迷票榜领跑人选填入 4-3-3，可自由微调');
    });

    document.getElementById('btnClearLineup')?.addEventListener('click', () => {
      if (hasVoted() || state.stage === 'finale') return;
      state.draftLineup = emptyLineupMap();
      persistState();
      renderAll();
      showToast('已清空当前草稿阵容');
    });

    // 候选位置过滤 Chip
    document.getElementById('positionFilters')?.addEventListener('click', (ev) => {
      const chip = ev.target.closest('.dp-chip');
      if (!chip) return;
      state.lineFilter = chip.dataset.line || 'ALL';
      renderFilterChipsAndDock();
      renderCandidateGrid();
    });

    // 底部 5 线状态胶囊点击快速跳转对应空位抽屉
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

    // 候选卡片网格：查看数据弹窗 & +选TA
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

    // 榜单页分榜切换 & 点击球员查看数据
    document.getElementById('leaderboardTabs')?.addEventListener('click', (ev) => {
      const seg = ev.target.closest('.dp-seg-item');
      if (!seg) return;
      state.leaderboardTab = seg.dataset.tab || 'FW';
      renderRankPage();
    });

    document.getElementById('pageRank')?.addEventListener('click', (ev) => {
      const detailTrigger = ev.target.closest('[data-open-detail]');
      if (detailTrigger) {
        openCandidateDetailModal(detailTrigger.dataset.openDetail);
      }
    });

    // 飘屏暂停 & 去评论区
    document.getElementById('btnToggleDanmaku')?.addEventListener('click', (ev) => {
      state.danmakuPaused = !state.danmakuPaused;
      ev.currentTarget.textContent = state.danmakuPaused ? '继续' : '暂停';
      document.getElementById('danmakuViewport')?.classList.toggle('is-paused', state.danmakuPaused);
    });

    document.getElementById('btnGoArticleComment')?.addEventListener('click', () => {
      if (state.articleId) {
        location.href = IS_IN_DQD_APP
          ? `dongqiudi:///news/${state.articleId}`
          : `https://m.dongqiudi.com/article/${state.articleId}.html`;
      } else {
        showToast('发布主贴后在链接附带 ?article_id=文章ID 即可直跳评论区');
      }
    });

    // 底部提交胶囊
    document.getElementById('btnSubmitBallot')?.addEventListener('click', submitBallot);

    // 顶栏：规则 / 分享 / BGM / 账号芯片
    document.getElementById('btnOpenRules')?.addEventListener('click', openRulesModal);
    document.getElementById('btnTopShare')?.addEventListener('click', () => openSharePosterModal('invite'));
    document.getElementById('btnToggleBgm')?.addEventListener('click', toggleBgm);
    document.getElementById('btnUserBindChip')?.addEventListener('click', () => {
      if (!state.dqdUser.isLogged && IS_IN_DQD_APP) {
        location.href = 'dongqiudi:///native/login';
      }
    });

    // 弹窗内部委托（位置上阵、数据三栏切换、关闭）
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
        openCandidateDetailModal(detailTab.dataset.detailCid, detailTab.dataset.detailTab);
        return;
      }
      const detailFromPicker = ev.target.closest('[data-open-detail]');
      if (detailFromPicker) {
        openCandidateDetailModal(detailFromPicker.dataset.openDetail);
      }
    });

    // 预览页调试工具条
    document.getElementById('btnToggleTheme')?.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      persistState();
      applyTheme();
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
        const badge = document.getElementById('danmakuSyncBadge');
        if (badge) badge.textContent = `已同步主贴 ${payload.comments.length} 条热评`;
        renderDanmaku();
      }
    } catch (_) {}
  }

  /* ==================== 启动初始化 ==================== */
  bindEvents();
  renderAll();
  syncLiveDqdAvatars(false);
  fetchRemoteVoteState();
  syncArticleComments();

  // 每 12 秒静默轮询一次实时票数，保证多端投票实时跳票
  if (hasCloudDatabase() || hasLocalPythonApi()) {
    setInterval(() => {
      if (!document.hidden) fetchRemoteVoteState();
    }, 12000);
  }
})();
