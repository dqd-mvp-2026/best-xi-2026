/**
 * 页面首帧自动读取懂球帝登录用户信息（无需后端，前端直接解析 uid / username / avatar）
 */
(function (root) {
  'use strict';

  var state = (root.__dqd_user_bridge_state = root.__dqd_user_bridge_state || {
    bound: false,
    bootstrapPending: false,
    requestInFlight: false,
    completedOnce: false
  });

  function parse(value) {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch (_) {
      return value;
    }
  }

  function extractUser(raw) {
    var envelope = parse(raw) || {};
    var data = parse(envelope.data) || envelope;
    var result = parse(data.result) || data;
    var user =
      parse(result.userInfo) ||
      parse(result.user) ||
      parse(result.profile) ||
      parse(envelope.userInfo) ||
      result ||
      {};
    var uid = String(
      user.uid || user.userId || user.user_id || user.id || ''
    ).trim();
    if (uid === '0') uid = '';
    var username = String(
      user.username ||
        user.userName ||
        user.user_name ||
        user.nickname ||
        user.nickName ||
        user.displayName ||
        user.name ||
        ''
    ).trim();
    var avatar = String(
      user.avatar ||
        user.avatarUrl ||
        user.avatar_url ||
        user.headImage ||
        user.headImg ||
        user.headimgurl ||
        ''
    ).trim();
    var auth = String(
      user.Authorization || user.authorization || user.token || user.access_token || ''
    ).trim();
    var uuid = String(user.uuid || user.UUID || '').trim();

    return {
      raw: user,
      uid: uid,
      username: username,
      avatar: avatar,
      authorization: auth,
      uuid: uuid,
      isLogged: Boolean(uid || username || auth)
    };
  }

  function saveUserInfo(raw) {
    state.completedOnce = true;
    var normalized = extractUser(raw);
    if (normalized.isLogged) {
      root.__dqd_user = normalized;
    } else {
      root.__dqd_user = null;
    }
    root.dispatchEvent(new CustomEvent('dqd:user-info', { detail: normalized }));
  }

  function requestUserInfo(bridge) {
    if (!bridge || typeof bridge.callHandler !== 'function' || state.requestInFlight) return;
    state.requestInFlight = true;
    try {
      bridge.callHandler('getUserInfo', {}, function (raw) {
        state.requestInFlight = false;
        saveUserInfo(raw);
      });
    } catch (_) {
      state.requestInFlight = false;
    }
  }

  function bindBridge(bridge) {
    state.bootstrapPending = false;
    if (!bridge) return;
    if (!state.bound) {
      state.bound = true;
      if (!bridge._messageHandler && typeof bridge.init === 'function') {
        try {
          bridge.init(function () {});
        } catch (_) {}
      }
      if (typeof bridge.registerHandler === 'function') {
        bridge.registerHandler('refreshSignModule', function () {
          requestUserInfo(bridge);
        });
        bridge.registerHandler('updateUserInfo', saveUserInfo);
      }
    }
    requestUserInfo(bridge);
  }

  root.refreshDqdBridgeUser = function () {
    var b = root.DQDBridge && root.DQDBridge.findNative && root.DQDBridge.findNative();
    if (b) {
      requestUserInfo(b);
    } else if (root.DQDBridge && typeof root.DQDBridge.connect === 'function') {
      root.DQDBridge.connect(bindBridge);
    }
  };

  if (root.DQDBridge && typeof root.DQDBridge.connect === 'function') {
    state.bootstrapPending = true;
    root.DQDBridge.connect(bindBridge);
  }
})(window);
