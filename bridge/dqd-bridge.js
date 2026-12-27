/**
 * 懂球帝 App 原生 WebViewJavascriptBridge 极速唤醒与桥接层
 * 兼容 iOS (WVJBCallbacks + https://__bridge_loaded__) 与 Android (WebViewJavascriptBridgeReady / $bridge)
 */
(function (root) {
  'use strict';

  function parseBridgePayload(payload) {
    if (typeof payload !== 'string') return payload || {};
    try {
      return JSON.parse(payload);
    } catch (_) {
      return payload;
    }
  }

  function findNativeBridge() {
    return [root.WebViewJavascriptBridge, root.$bridge, root.JSBridge, root.bridge].find(
      function (candidate) {
        return candidate && typeof candidate.callHandler === 'function';
      }
    );
  }

  function connectWebViewJavascriptBridge(callback) {
    var nativeBridge = findNativeBridge();
    if (nativeBridge) {
      callback(nativeBridge);
      return;
    }
    document.addEventListener(
      'WebViewJavascriptBridgeReady',
      function () {
        var b = findNativeBridge();
        if (b) callback(b);
      },
      false
    );
    if (root.WVJBCallbacks) {
      root.WVJBCallbacks.push(callback);
      return;
    }
    // 仅在懂球帝 App WebView (NewsApp UA) 内触发 iOS WVJB 协议唤醒 iframe，避免普通手机浏览器/微信发起无效 iframe 请求
    var ua = (root.navigator && root.navigator.userAgent) || '';
    if (!/NewsApp/i.test(ua)) {
      return;
    }
    root.WVJBCallbacks = [callback];
    var iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    iframe.src = 'https://__bridge_loaded__';
    (document.body || document.documentElement).appendChild(iframe);
    setTimeout(function () {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 0);
  }

  function callHandler(name, data, callback) {
    connectWebViewJavascriptBridge(function (bridge) {
      if (!bridge || typeof bridge.callHandler !== 'function') {
        if (callback) callback(null);
        return;
      }
      bridge.callHandler(name, data || {}, function (response) {
        if (callback) callback(parseBridgePayload(response));
      });
    });
  }

  function registerHandler(name, callback) {
    connectWebViewJavascriptBridge(function (bridge) {
      if (!bridge || typeof bridge.registerHandler !== 'function') return;
      bridge.registerHandler(name, function (data, responseCallback) {
        callback(parseBridgePayload(data), responseCallback);
      });
    });
  }

  root.DQDBridge = {
    findNative: findNativeBridge,
    connect: connectWebViewJavascriptBridge,
    callHandler: callHandler,
    registerHandler: registerHandler,
    getUserInfo: function (callback) {
      callHandler('getUserInfo', {}, callback);
    }
  };
})(window);
