/**
 * 2026足坛年度最佳阵容 · 云端 24 小时轻量票库客户端 (PostgREST + RPC)
 * - 数据库主键级防重投 (voter_key = "dqd:<真实懂球帝UID>")
 * - RLS 仅开放未截止时的 INSERT，彻底封禁前端 SELECT/UPDATE/DELETE
 */
(function (root) {
  'use strict';

  function getCfg() {
    var cfg = root.BEST_XI_DEPLOY_CONFIG || {};
    var url = String(cfg.supabaseUrl || '').trim().replace(/\/+$/, '');
    var key = String(cfg.supabaseAnonKey || '').trim();
    return { enabled: Boolean(url && key), url: url, key: key };
  }

  function buildHeaders(key, extra) {
    var base = {
      apikey: key,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    };
    if (/^eyJ/i.test(key)) {
      base.Authorization = 'Bearer ' + key;
    }
    return Object.assign(base, extra || {});
  }

  async function fetchCloudState(voterKey) {
    var cfg = getCfg();
    if (!cfg.enabled) return null;
    var vk = String(voterKey || '');
    if (root.__EARLY_VOTE_PROMISE && root.__EARLY_VOTE_KEY === vk) {
      var earlyP = root.__EARLY_VOTE_PROMISE;
      root.__EARLY_VOTE_PROMISE = null;
      try {
        var earlyRes = await earlyP;
        if (earlyRes && earlyRes.ok) return earlyRes;
      } catch (_) {}
    }
    var resp = await fetch(cfg.url + '/rest/v1/rpc/get_best_xi_vote_state', {
      method: 'POST',
      headers: buildHeaders(cfg.key),
      body: JSON.stringify({ p_voter_key: vk })
    });
    if (!resp.ok) throw new Error('Cloud RPC HTTP ' + resp.status);
    return await resp.json();
  }

  async function submitCloudLineup(payload) {
    var cfg = getCfg();
    if (!cfg.enabled) return { ok: false, notConfigured: true };

    var row = {
      voter_key: String(payload.voterKey || '').trim(),
      dqd_uid: String(payload.dqdUid || '').trim(),
      dqd_username: String(payload.dqdUsername || '').trim(),
      lineup: payload.lineup || {},
      device_id: String(payload.deviceId || '').trim(),
      user_agent: String((typeof navigator !== 'undefined' && navigator.userAgent) || '').slice(0, 180)
    };

    var resp = await fetch(cfg.url + '/rest/v1/best_xi_ballots', {
      method: 'POST',
      headers: buildHeaders(cfg.key, { Prefer: 'return=minimal' }),
      body: JSON.stringify(row)
    });

    if (resp.status === 201 || resp.status === 200 || resp.status === 204) {
      var latest = await fetchCloudState(row.voter_key).catch(function () { return null; });
      return { ok: true, data: latest };
    }

    var errBody = await resp.json().catch(function () { return {}; });
    var code = String((errBody && errBody.code) || '');
    var msg = String((errBody && (errBody.message || errBody.details)) || '');

    if (resp.status === 409 || code === '23505') {
      var synced = await fetchCloudState(row.voter_key).catch(function () { return null; });
      return {
        ok: false,
        duplicate: true,
        error: '每个懂球帝账号限提交 1 次年度最佳阵',
        data: synced
      };
    }

    if (resp.status === 401 || resp.status === 403 || code === '42501') {
      return { ok: false, error: '本次年度最佳阵容投票已截止' };
    }

    return { ok: false, error: msg || '云端选票提交异常，请稍后重试' };
  }

  root.BEST_XI_CLOUD = {
    isConfigured: function () { return getCfg().enabled; },
    fetchState: fetchCloudState,
    submitLineup: submitCloudLineup
  };
})(window);
