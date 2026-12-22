/**
 * 2026足坛年度最佳阵容评选 · 纯云端 24 小时免开机架构配置
 * - 选票与实时榜单汇总 24 小时由云端数据库自动承载（关机/合盖不影响审核测试与线上正式收票）
 * - 球员头像与队徽同步自懂球帝官方球员库，同源托管杜绝跨域与外链抖动
 */
window.BEST_XI_DEPLOY_CONFIG = {
  supabaseUrl: 'https://hhbhszxclkmdzsgbjkma.supabase.co',
  supabaseAnonKey: 'sb_publishable_MwcmZ4cfDf-577EkltVbog_X7zVLvLc',

  // 审核与测试期间保持 false，兼容端内 WebView 与审核浏览器直接测试排阵投票；正式发主贴可改为 true 强制端内登录
  requireDqdAppLogin: false,

  // 线上正式环境从 0 票真实累计
  startFromZeroWhenOffline: true,

  cdnBase: '',
  apiBase: ''
};
