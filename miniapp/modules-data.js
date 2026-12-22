// KolaFlow 模块展示元数据（由 `go run ./cmd/kolaflow build` 自动生成，勿手改）。
// 数据源：modules/README.md 的「模块总览」表（公开仓库为合成示例数据）。
window.MODULES = [
  {
    "id": "kolaflow:demo-adblock",
    "source": "kolaflow",
    "releaseChannel": "stable",
    "status": "active",
    "name": "示例去广告",
    "slug": "demo-adblock",
    "version": "v1.2.0",
    "category": "去广告",
    "mitm": "不需要",
    "script": null,
    "install": null,
    "desc": "合成示例：拦截两个示例广告域名",
    "updated": "2026-12-01",
    "author": "KolaFlow",
    "tag": "去广告,示例",
    "icon": "",
    "openUrl": "",
    "iconId": "i-box",
    "externalVersions": [
      {
        "id": "zhiaon:demo-adblock-alt",
        "relation": "same"
      },
      {
        "id": "zhiaon:demo-adblock-plus",
        "relation": "same"
      }
    ],
    "abilities": [
      "Rule",
      "可配参数"
    ],
    "rawUrl": "https://raw.githubusercontent.com/KolaFlow/KolaFlow_MiniApp/main/modules/%E7%A4%BA%E4%BE%8B%E5%8E%BB%E5%B9%BF%E5%91%8A.sgmodule"
  },
  {
    "id": "kolaflow:demo-interceptor",
    "source": "kolaflow",
    "releaseChannel": "stable",
    "status": "active",
    "name": "示例拦截器",
    "slug": "demo-interceptor",
    "version": "v1.0.0",
    "category": "其它",
    "mitm": "需要",
    "script": "示例拦截器.js",
    "install": null,
    "desc": "合成示例：演示 MITM、脚本与 URL 重写声明",
    "updated": "2026-12-02",
    "author": "KolaFlow",
    "tag": "拦截,示例",
    "icon": "",
    "openUrl": "",
    "iconId": "i-adalliance",
    "externalVersions": [
      {
        "id": "zhiaon:demo-interceptor-alt",
        "relation": "same"
      }
    ],
    "abilities": [
      "Script",
      "MITM",
      "Rule"
    ],
    "rawUrl": "https://raw.githubusercontent.com/KolaFlow/KolaFlow_MiniApp/main/modules/%E7%A4%BA%E4%BE%8B%E6%8B%A6%E6%88%AA%E5%99%A8.sgmodule"
  },
  {
    "id": "kolaflow:demo-traffic-panel",
    "source": "kolaflow",
    "releaseChannel": "stable",
    "status": "active",
    "name": "示例流量面板",
    "slug": "demo-traffic-panel",
    "version": "v0.9.0",
    "category": "面板",
    "mitm": "不涉及",
    "script": "示例流量面板.js",
    "install": null,
    "desc": "合成示例：展示 Panel 与 Script 能力推导",
    "updated": "2026-12-03",
    "author": "KolaFlow",
    "tag": "面板,流量",
    "icon": "",
    "openUrl": "",
    "iconId": "i-traffic",
    "externalVersions": [
      {
        "id": "zhiaon:demo-traffic-panel-alt",
        "relation": "related"
      }
    ],
    "abilities": [
      "Script",
      "Panel"
    ],
    "rawUrl": "https://raw.githubusercontent.com/KolaFlow/KolaFlow_MiniApp/main/modules/%E7%A4%BA%E4%BE%8B%E6%B5%81%E9%87%8F%E9%9D%A2%E6%9D%BF.sgmodule"
  },
  {
    "id": "kolaflow:demo-proxy",
    "source": "kolaflow",
    "releaseChannel": "stable",
    "status": "active",
    "name": "示例代理",
    "slug": "demo-proxy",
    "version": "v1.0.0",
    "category": "代理",
    "mitm": "不涉及",
    "script": null,
    "install": null,
    "desc": "合成示例：代理规则段样例，分类由元数据标注为「代理」",
    "updated": "2026-12-04",
    "author": "KolaFlow",
    "tag": "代理,示例",
    "icon": "",
    "openUrl": "",
    "iconId": "i-server",
    "externalVersions": [
      {
        "id": "zhiaon:demo-desktop",
        "relation": "related"
      }
    ],
    "abilities": [
      "Rule"
    ],
    "rawUrl": "https://raw.githubusercontent.com/KolaFlow/KolaFlow_MiniApp/main/modules/%E7%A4%BA%E4%BE%8B%E4%BB%A3%E7%90%86.sgmodule"
  }
];
// 内容哈希：index.html 的 script 地址带上它，换版本即换 URL。
window.MODULES_BUILD = "7e9d8caae111";

// 群组、频道与 bot 链接（事实源 miniapp/links.json；空串渲染为 null，前端隐藏对应入口）
window.LINKS = { group: null, channel: null, group_id: null, channel_id: null, bot: "https://t.me/kolaflow_bot" };
// 一键安装基地址（示例值；部署方替换为自己的端点），为空则按钮禁用
window.INSTALL_BASE = 'https://miniapp.example.invalid';
// Mini App 版本与变更日志：每次前端改动由维护者递增 appVersion 并追加一条。
window.APP_VERSION = "4.3.2";
window.APP_CHANGELOG = [{"version":"4.3.2","date":"2026-12-23","items":["Tide Spatial · 潮汐灵境 Stage 3：更新页整合一体化全息遥测座舱，将版本头卡与三源呼吸状态条融为一体并升级分段器滑块质感","「我的」页升级潮汐通行证 2.0：4 项统计升级为可点击下钻的立体玻璃微卡，并新增双列快捷入口 Bento 与五色宝石菜单图标","统一自研配置弹窗与外部全屏配置阅读器为 #081119 黑曜石 IDE 深色代码窗","模块详情 #!arguments 参数开关升级为 iOS 原生感拨动开关"]},{"version":"4.3.1","date":"2026-12-23","items":["Tide Spatial · 潮汐灵境 Stage 2：发现页快捷矩阵升级为 1+2 非对称杂志 Bento 与全景入口条，并补充实时数量角标","精选合集轨道新增色系氛围微光与几何序号水印，主视觉卡片新增轻量指针高光跟随","探索页升级为磁吸磨砂检索舱（Sticky Search Cockpit），新增一键清空按钮与分栏选中浮起态","检索舱新增免 MITM / 含脚本 / 可配参数能力快筛条与「舒适 / 紧凑」列表密度切换"]},{"version":"4.3.0","date":"2026-12-23","items":["Tide Spatial · 潮汐灵境 Stage 1：升级珠光晨雾 / 深海流萤双生光学玻璃令牌与双层镜面折射高光边","顶栏升级为滚动自适应灵动缩略毛玻璃胶囊（Dynamic Context Island），新增上下文状态提示与收藏实时角标","底栏悬浮胶囊新增「更新」关注版本差珊瑚色呼吸微点与激活态微光投影","统一列表版本号与统计计数为等宽精密微胶囊排印，并完整保留 v4.1.5+ 全屏叠加安全区与渐进遮罩"]},{"version":"4.2.0","date":"2026-12-23","items":["发现页 2×2 Bento 快捷卡新增对应色系左上角微光渐变，提升首屏杂志感与层次辨识度","更新页「最近自研版本」改为横向滑动轨道（scroll-snap），并加大 Surge 时间轴卡片箭头间距","外部 .sgmodule 原始配置预览新增全屏阅读模式入口，支持 safe-top / safe-bottom 沉浸浏览","「我的」页升级为潮汐通行证布局：角色收进用户名旁徽章，已解锁权限状态默认折叠为紧凑绿色状态条"]},{"version":"4.1.7","date":"2026-12-23","items":["模块详情 Sheet 瘦身：移除正文与底部栏重复的「复制链接」「收藏」按钮，分享卡片预览改为按需展开","统一外部与自研详情 Sheet 容器样式并适配全屏 safe-top 留白","应用分组内省略重复的「相关版本」副标题，中性化「我的收藏」副标题","作者列表升级为 iOS Inset Grouped 分组卡片并补充五色和谐 Squircle 首字母徽章"]},{"version":"4.1.6","date":"2026-12-23","items":["全屏模式新增顶部渐进式毛玻璃遮罩，防止滚动内容穿透 iOS 状态栏与胶囊","修复详情底栏「复制链接」图标按钮被写入长文案导致的竖排溢出","修复作者列表「已关注」按钮被样式覆盖导致的纯深青色无字问题","提高底部悬浮导航岛不透明度并叠加底部轻量渐隐遮罩","防止详情头部日期折断、消除其他版本对照单字孤行并修正更新日志语义标签归类"]},{"version":"4.1.5","date":"2026-12-22","items":["修复 Telegram Bot API 8.0+ 全屏模式下顶部浮动胶囊遮挡顶栏：安全区改为叠加计算系统 safeAreaInset 与 Telegram contentSafeAreaInset，并同步微调全屏下顶栏留白"]},{"version":"4.1.2","date":"2026-12-22","items":["取消「自研 / 外部」显式双库切换，统一为单一模块库视图并兼容旧链接 ?view=lib / ?view=external","落地同名模块自研前置排序（方案 B）：全部同名模块均保留展示，同名或显式 relation='same' 时自研优先排前","彻底淡化来源差异：移除“自研 / 外部”来源角标、分组标题与双库措辞，恢复发现页语义地标","「我的」页接入 Telegram Bot API 8.0+ 添加到主屏幕（addToHomeScreen）并实时同步添加状态"]},{"version":"4.1.1","date":"2026-12-22","items":["Telegram Bot API 8.0+ 移动端启动默认沉浸式全屏（requestFullscreen），动态同步并复位安全区","底部导航升级为悬浮 Liquid Glass 胶囊底栏，补充 OLED 深海氛围光与 iOS Sheet 景深退后动效","发现页快捷入口升级为 2×2 Bento 卡片，海岸 Hero 新增潮汐四时天色与低功耗陀螺仪微视差","配置预览弹窗新增 [Section] 快速跳转 Mini TOC，支持大小写不敏感去重并在关闭时清理状态"]},{"version":"4.1.0","date":"2026-12-22","items":["首页新增横滑精选合集轨道（scroll-snap），展示无证书套装、面板监控与社区精选","模块详情 Sheet 新增滚动吸顶缩略栏，下滑查看长配置与日志时头部平滑收缩","小程序更新日志升级为语义节点时间轴（新增 / 优化 / 修复色标），并补齐海岸 Hero 滚动景深视差与夜间玻璃高光边"]},{"version":"4.0.3","date":"2026-12-22","items":["外部模块列表与详情补齐五色和谐首字母徽章（海青 / 雾蓝 / 苔绿 / 琥珀 / 暮紫），统一 Squircle 圆角与内描边","更新页顶部新增紧凑目录同步状态条（自研库 / 外部库 / Surge 日志状态点与最近更新日期）","自研与外部配置预览升级为带顶栏（文件名、行数、复制反馈）的深色等宽代码卡","收口全站 --scrim 与 --dock-h 令牌，精校浅色语义徽章 WCAG AA 对比度并统一 tabular-nums 数字排版"]},{"version":"4.0.2","date":"2026-12-22","items":["对齐 V4.3 原型：模块详情 Sheet 重构为三段固定布局（固定头部 + 独立滚动正文 + 固定底部「复制 / 收藏 / 导入 Surge」三按钮玻璃栏）","引入五色和谐潮汐图标容器（海青 / 雾蓝 / 苔绿 / 琥珀 / 暮紫），按分类与作者哈希自动配色","补齐 html[data-motion=\"off\"] 后台 WebView 动效冻结防空白兜底，统一 --dock-h 与柔暗 --scrim 遮罩令牌"]},{"version":"4.0.1","date":"2026-12-21","items":["视觉层次升级：建立日夜三级表面色阶（画布 / 卡片 / 控件），统一全站潮汐卡片与语义能力徽章","光感与导航重构：海岸灯塔插画新增轻量微动态，底部升级为悬浮毛玻璃导航岛，详情弹层固定吸底导入栏","原生手感融合：补齐收藏/关注弹簧微交互、来源分段滑块、Shimmer 骨架屏与 Telegram 顶底系统栏色同步"]},{"version":"4.0.0","date":"2026-12-20","items":["Tide · 潮汐开源示例版本：使用合成模块目录、外部目录与 Surge 更新日志样例运行完整前端","提供会员、非会员、会话过期与服务错误四种演示模式"]}];
