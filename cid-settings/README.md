# 87 Arcade 设置

`arcade_settings 0.2.5` 是 BMW ID8 的原生中控设置应用。启动器显示固定的 87 ARCADE 官方图标，进入后左上角显示俱乐部字标。图形界面使用 `mgu-render/1`，按可用屏宽调整布局，支持触摸和 CCU 旋钮。图形服务不可用时回退到原生 RHMI 列表。

ROAD 和 SPORT 各自保存栏数、主栏、卡片类型和指标顺序。数据卡可从 28 项指标中选择。温度和压力分别设置颜色阈值，OBD 共存开关对两种仪表模式同时生效。完整参数见[仪表说明](../README.md)。

## 配置保存

共享模型在仓库根目录的 `settings.js`，构建时复制到 `cid-settings/src/settings.js`。设置应用通过本地 Unix socket 读写配置。manager 将配置原子写盘后，通过 IPC 通知仪表立即重绘。配置文件与 G 历史、组件选择记录分开保存。

- 车端配置文件为 `/var/opt/id8-widgets/state/club-dashboard-settings.json`。
- 车端 socket 为 `/var/opt/id8-widgets/state/club-dashboard-settings.sock`。部署时需要同时更新提供该服务的 manager、runtime、preferences 和仪表组件。

## 构建与检查

在仓库根目录运行 `node cid-settings/lifecycle.test.js` 可检查触摸、旋钮、图形协议、RHMI 回退和两种屏宽下的控件布局。运行 `node settings.test.js` 可检查设置迁移、Unix socket 和落盘。

把 `ARCADE_RELEASE_WORKSPACE` 指向完整发布工作区，再运行 `python3 cid-settings/build.py`。脚本在该工作区生成应用目录和源码包，使用其中的 MGU Store 模板、idrive7-apps 绘图库和字体工具。Python 需要 Pillow 和 fontTools，可用 `SETTINGS_CJK_FONT` 指定本机字体。
