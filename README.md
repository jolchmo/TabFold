# 叠页 TabFold

在 CodexHost Web 中，按项目整理会话。上排选项目或群聊，下排切换对话和分支。固定后保留完整标题，取消固定后才能关闭。

![项目与会话](assets/tabs.png)

## 使用

从正式 Release 下载 TabFold.zip，在 CodexHost 插件管理中导入并启用，刷新 Web 页面。使用旧版 reMU 标签时，建议先备份设置并停用旧版，避免重复渲染。标签栏与悬停卡片依赖 Web 宿主，桌面端管理页本身不提供这些控件。

- 在侧栏折叠时悬停会话图标，查看进度。宿主返回可回答的问题时，可在卡片中提交选择。
- 右键标签调整图标或顶部高亮。可按需隐藏项目栏和侧栏分区。

![悬停预览](assets/preview.png)
![项目外观](assets/colors.png)

图片使用演示数据和实际插件组件，宿主区域为模拟布局。

## 隐私

TabFold 是前端扩展。它通过当前 CodexHost 的接口读取项目、会话、群聊和运行状态，详细预览会请求消息及待答问题。提交回答、归档和分叉会改变宿主中的会话。未内置独立统计服务。宿主提供的头像或图标可能由浏览器从外部地址加载。

插件设置及浏览器存储可能保留设备别名、项目路径、会话标题、标识符、图标和分屏状态，也可能沿用旧版的本地数据。导出设置会尝试下载文件并复制到剪贴板。分享前请检查内容。共用设备时请使用独立的浏览器配置文件。

## 借鉴与致谢

感谢两款 CodexHost 社区插件及其作者。

- [reMU 界面美学工坊（reMU Studio）](https://github.com/mythezone/codexhost-ext-remu-studio) · [mythezone](https://github.com/mythezone)

  TabFold 的标签功能源自 reMU Studio。我们在其多级标签实现的基础上，精简了项目与会话的切换方式，并继续开发分屏、固定标签和外观设置。原作的 MIT 许可和版权声明保留在 [LICENSE](LICENSE) 中。
- [第二大脑（Second Brain）](https://github.com/sduhantao-maker/codexhost-second-brain) · [sduhantao-maker](https://github.com/sduhantao-maker)

  侧栏悬停预览借鉴了第二大脑的交互设计。把鼠标停在会话上，就能看到当前进度和下一步要做的事。TabFold 将这种体验带到折叠侧栏，并支持直接回答待处理的问题。

## Build

Use Node.js 24, npm, zip and unzip. Run `npm ci`, then `npm test` and `npm run pack`. The installable archive is `dist-release/TabFold.zip`. Browser tests use Chrome. Set CHROME_BIN outside macOS. To regenerate the promotional images with built-in demo fixtures, run `node scripts/previews.mjs` before packaging.

TabFold organizes CodexHost Web sessions in project and conversation tabs. Pin conversations, preview progress and respond to supported prompts. It uses the current host's APIs and browser storage. Exported settings may contain private identifiers. Host-provided images may load from external sources.

## License

Derived from [reMU Studio](https://github.com/mythezone/codexhost-ext-remu-studio) under the MIT license. See LICENSE. Lucide and Feather notices are included in src/shared/line-icons.ts and retained in the browser bundle. The packaged Markdown parser includes LICENSE-marked.txt.
