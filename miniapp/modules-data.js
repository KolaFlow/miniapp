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
window.MODULES_BUILD = "3cb4cf1d571e";

// 群组、频道与 bot 链接（事实源 miniapp/links.json；空串渲染为 null，前端隐藏对应入口）
window.LINKS = { group: null, channel: null, group_id: null, channel_id: null, bot: "https://t.me/kolaflow_bot" };
// 一键安装基地址（示例值；部署方替换为自己的端点），为空则按钮禁用
window.INSTALL_BASE = 'https://miniapp.example.invalid';
// Mini App 版本与变更日志：每次前端改动由维护者递增 appVersion 并追加一条。
window.APP_VERSION = "4.2.15";
window.APP_CHANGELOG = [{"version":"4.2.15","date":"2027-01-02","items":["公开目录改为直读 catalog 公开快照并逐文件校验完整性，公开浏览不再依赖私有后端目录接口","目录与健康状态切换至 catalog data 分支发布，异常时自动回退上一份已验证快照，断网也能打开最近一次目录","新增收录 16 个模块源与 3 位作者，自研模块图标改走公开外链，Surge 与小程序内显示更稳定","旧版客户端目录与安装链接保持兼容，深链与收藏不受数据面切换影响"]},{"version":"4.2.14","date":"2026-12-29","items":["导航改版：底栏精简为发现、模块、更新三栏，头像入口唤出右侧抽屉，新增 FREE / MEMBER / ADMIN 分层会员卡","首页最近更新改为阶梯叠卡并更新主视觉文案，首屏骨架占位消除旧列表闪现","模块页合并为全部、应用、作者三标签，分类横滑胶囊与右侧 A–Z 索引轨上线，支持按最新与 A–Z 切换排序","应用分组补齐外部模块，同类与同名多版本折叠为叠卡，模块卡片补齐作者头像","更新页精简分段并合并目录同步与链接检查状态卡；修复复制链接就绪提示不渲染并新增「再点复制」胶囊，修复抽屉、悬浮底栏与索引条定位及控制台原生返回重叠"]},{"version":"4.2.13","date":"2026-12-28","items":["小程序主题图标更换为 Tide 潮汐新标识，页头徽标底色同步深青并补齐浏览器 favicon","纯浏览器预览改为只读加载公开目录，详情页新增分享小程序链接，复制按钮明确区分 Surge 安装链接"]},{"version":"4.2.12","date":"2026-12-28","items":["外部模块支持展示原生 #!icon= 图标与离线智能语义图标，统一覆盖发现页、模块列表、详情与收藏页","首页最近更新接入模块图标，图片加载失败或缺失时自动降级为语义 SVG，告别单字字母占位"]},{"version":"4.2.11","date":"2026-12-28","items":["修复首页长徽章导致的横向溢出，新增三层 overflow-x/grid/pill 截断防护","精简首页最近更新徽章文案并统一新增模块的相对时间口径","作者列表过滤版本与版本描述类伪作者并回退至头像归属人，按模块数降序排列"]},{"version":"4.2.10","date":"2026-12-28","items":["更新页「关注更新」卡片归位至关注分段，「规则集索引」卡片移至规则集分段顶部","脚本链接检查改为按任务健康与时效展示状态点，仅在无有效匹配时隐藏失联筛选按钮","模块更新中新增收录按入库日期展示，同名条目补充文件名标识便于区分","淡化自研与外部双库文案区分，统一使用模块库与来源作者展示"]},{"version":"4.2.9","date":"2026-12-28","items":["修复外部目录单包分片结构校验导致加载失败的问题"]},{"version":"4.2.8","date":"2026-12-28","items":["目录加载支持 bundle 与 meta-bundle 单包并发读取，降低冷启动请求往返","新增 IndexedDB 持久化目录缓存与版本校验秒开路径，不可变分片启用 HTTP 缓存"]},{"version":"4.2.7","date":"2026-12-28","items":["生产目录数据面切换至 active 模式，启用 R2 + DO 近实时自动同步与回滚保护"]},{"version":"4.2.6","date":"2026-12-28","items":["目录加载改为按版本原子刷新并支持模块别名折叠、迁移提示与转换暂缓阻断","支持 GitHub Release 稳定版模块白名单与 sha256 内容指纹完整保留","修复 Surge 导入转交失败不误报状态并提供重试与复制链接兜底","控制台与更新页 Surge 版本同源并修复返回栈与弹窗焦点恢复","全部 CI 工作流 Action 固定为 40 位 commit SHA"]},{"version":"4.2.5","date":"2026-12-23","items":["同步演示元数据版本至 4.2.5，补齐 QA1 无密钥 Playwright 浏览器回归","离线演示模式禁用远程目录与 GitHub 头像请求，确保零外网依赖","支持通过 window.__KOLAFLOW_API_BASE__ 适配子路径与预发联调地址"]},{"version":"4.2.1","date":"2026-12-23","items":["修复 Telegram 配置复制兼容性","新增页面顶部与底部浮动快捷按钮","用户控制台展示本人反馈工单进度"]},{"version":"4.2.0","date":"2026-12-23","items":["发现页 2×2 Bento 快捷卡新增对应色系左上角微光渐变，提升首屏杂志感与层次辨识度","更新页「最近自研版本」改为横向滑动轨道（scroll-snap），并加大 Surge 时间轴卡片箭头间距","外部 .sgmodule 原始配置预览新增全屏阅读模式入口，支持 safe-top / safe-bottom 沉浸浏览","「我的」页升级为潮汐通行证布局：角色收进用户名旁徽章，已解锁权限状态默认折叠为紧凑绿色状态条"]},{"version":"4.1.7","date":"2026-12-23","items":["模块详情 Sheet 瘦身：移除正文与底部栏重复的「复制链接」「收藏」按钮，分享卡片预览改为按需展开","统一外部与自研详情 Sheet 容器样式并适配全屏 safe-top 留白","应用分组内省略重复的「相关版本」副标题，中性化「我的收藏」副标题","作者列表升级为 iOS Inset Grouped 分组卡片并补充五色和谐 Squircle 首字母徽章"]},{"version":"4.1.6","date":"2026-12-23","items":["全屏模式新增顶部渐进式毛玻璃遮罩，防止滚动内容穿透 iOS 状态栏与胶囊","修复详情底栏「复制链接」图标按钮被写入长文案导致的竖排溢出","修复作者列表「已关注」按钮被样式覆盖导致的纯深青色无字问题","提高底部悬浮导航岛不透明度并叠加底部轻量渐隐遮罩","防止详情头部日期折断、消除其他版本对照单字孤行并修正更新日志语义标签归类"]},{"version":"4.1.5","date":"2026-12-22","items":["修复 Telegram Bot API 8.0+ 全屏模式下顶部浮动胶囊遮挡顶栏：安全区改为叠加计算系统 safeAreaInset 与 Telegram contentSafeAreaInset，并同步微调全屏下顶栏留白"]},{"version":"4.1.2","date":"2026-12-22","items":["取消「自研 / 外部」显式双库切换，统一为单一模块库视图并兼容旧链接 ?view=lib / ?view=external","落地同名模块自研前置排序（方案 B）：全部同名模块均保留展示，同名或显式 relation='same' 时自研优先排前","彻底淡化来源差异：移除“自研 / 外部”来源角标、分组标题与双库措辞，恢复发现页语义地标","「我的」页接入 Telegram Bot API 8.0+ 添加到主屏幕（addToHomeScreen）并实时同步添加状态"]},{"version":"4.1.1","date":"2026-12-22","items":["Telegram Bot API 8.0+ 移动端启动默认沉浸式全屏（requestFullscreen），动态同步并复位安全区","底部导航升级为悬浮 Liquid Glass 胶囊底栏，补充 OLED 深海氛围光与 iOS Sheet 景深退后动效","发现页快捷入口升级为 2×2 Bento 卡片，海岸 Hero 新增潮汐四时天色与低功耗陀螺仪微视差","配置预览弹窗新增 [Section] 快速跳转 Mini TOC，支持大小写不敏感去重并在关闭时清理状态"]},{"version":"4.1.0","date":"2026-12-22","items":["首页新增横滑精选合集轨道（scroll-snap），展示无证书套装、面板监控与社区精选","模块详情 Sheet 新增滚动吸顶缩略栏，下滑查看长配置与日志时头部平滑收缩","小程序更新日志升级为语义节点时间轴（新增 / 优化 / 修复色标），并补齐海岸 Hero 滚动景深视差与夜间玻璃高光边"]},{"version":"4.0.3","date":"2026-12-22","items":["外部模块列表与详情补齐五色和谐首字母徽章（海青 / 雾蓝 / 苔绿 / 琥珀 / 暮紫），统一 Squircle 圆角与内描边","更新页顶部新增紧凑目录同步状态条（自研库 / 外部库 / Surge 日志状态点与最近更新日期）","自研与外部配置预览升级为带顶栏（文件名、行数、复制反馈）的深色等宽代码卡","收口全站 --scrim 与 --dock-h 令牌，精校浅色语义徽章 WCAG AA 对比度并统一 tabular-nums 数字排版"]},{"version":"4.0.2","date":"2026-12-22","items":["对齐 V4.3 原型：模块详情 Sheet 重构为三段固定布局（固定头部 + 独立滚动正文 + 固定底部「复制 / 收藏 / 导入 Surge」三按钮玻璃栏）","引入五色和谐潮汐图标容器（海青 / 雾蓝 / 苔绿 / 琥珀 / 暮紫），按分类与作者哈希自动配色","补齐 html[data-motion=\"off\"] 后台 WebView 动效冻结防空白兜底，统一 --dock-h 与柔暗 --scrim 遮罩令牌"]},{"version":"4.0.1","date":"2026-12-21","items":["视觉层次升级：建立日夜三级表面色阶（画布 / 卡片 / 控件），统一全站潮汐卡片与语义能力徽章","光感与导航重构：海岸灯塔插画新增轻量微动态，底部升级为悬浮毛玻璃导航岛，详情弹层固定吸底导入栏","原生手感融合：补齐收藏/关注弹簧微交互、来源分段滑块、Shimmer 骨架屏与 Telegram 顶底系统栏色同步"]},{"version":"4.0.0","date":"2026-12-20","items":["Tide · 潮汐开源示例版本：使用合成模块目录、外部目录与 Surge 更新日志样例运行完整前端","提供会员、非会员、会话过期与服务错误四种演示模式"]}];
