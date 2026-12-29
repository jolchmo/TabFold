# 叠页 TabFold

在 CodexHost Web 中，上排切换项目和群聊，下排切换会话和分支。折叠侧栏后，悬停在会话图标上就能看到最新进展。

[下载 TabFold.zip](https://github.com/jolchmo/TabFold/releases/latest/download/TabFold.zip) · [版本记录](https://github.com/jolchmo/TabFold/releases)

![TabFold 双层标签与折叠侧栏的悬停卡片](docs/screenshots/TabFold-private.png)

*实机截图使用示例项目名，已遮盖对话正文，保留空白输入框。*

## 使用

- **切换项目和会话**　点选上排项目，下排只显示该项目的会话。右键固定常用标签，取消固定后才能关闭。
- **查看运行状态**　项目标签、会话标签和侧栏图标上的状态点可以同时显示任务进度。[查看完整界面](docs/screenshots/TabFold-status-private.png)
- **悬停预览**　折叠侧栏后，悬停查看最新回复和请求。遇到支持的问题时，可以直接在卡片里回答。
- **自定义外观**　右键标签更换图标或高亮色。也可以在设置里隐藏项目栏或单独关闭侧栏分区。

![运行中的项目和会话标签](docs/screenshots/TabFold-running.png)

## 三种折叠侧栏

在 TabFold 设置的「侧栏收起时」中选择样式。选「原生」可恢复 CodexHost 自带的折叠侧栏。

![图标轨、半圆轮盘和悬浮胶囊对比](docs/screenshots/sidebar.png)

- **图标轨**　图标沿左边缘排列，悬停可展开群聊和最近会话列表。
- **半圆轮盘**　移到左侧边缘展开轮盘，内圈显示群聊，外圈显示会话和快捷操作。会话较多时可用滚轮浏览。
- **悬浮胶囊**　图标集中在左侧中部，悬停即可查看会话。

图标轨和悬浮胶囊都支持「全部展开」或「仅当前图标」。预览可选择只看标题，或查看进度并回答问题。上图使用实际插件组件和示例数据。

### 功能演示

下面的演示使用插件组件和示例数据。

| 悬停查看计划并回答问题 | 选择项目图标与高亮色 |
| --- | --- |
| ![进度与选择](docs/screenshots/preview.png) | ![项目外观](docs/screenshots/colors.png) |

## 安装

下载 [TabFold.zip](https://github.com/jolchmo/TabFold/releases/latest/download/TabFold.zip)，在 CodexHost 插件管理中导入并启用，刷新 Web 页面。使用旧版 reMU 标签时，建议先备份设置并停用旧版，避免重复渲染。标签栏与悬停卡片依赖 Web 宿主，桌面端管理页本身不提供这些控件。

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
