# 87 Arcade v0.2.16

将 `ARCADE_RELEASE_WORKSPACE` 设为完整发布工作区的绝对路径，在本仓库根目录运行 `python3 store/build-store-release.py`。产物写入该工作区的 `release/out/`。本版包含 arcade-dashboard 0.2.16 和 arcade_settings 0.2.7。采集进程通过本地套接字向仪表和转速桥接提供带采样时间的遥测。构建使用已生成的设置页、字体和 x86-64 程序。修改设置页或文案后，先在完整工作区中安装 Pillow、fontTools 和项目所用字体，再运行 `python3 apps/club-settings/build.py`。旧版手工部署继续使用原有的 0.1.7 归档。

离线验收在本仓库根目录执行。把 `NODE8` 设置为本地 Node 8.16.2 可执行文件的绝对路径。

```sh
export NODE8=/path/to/node-v8.16.2/bin/node
python3 store/verify-store-release.py
"$ARCADE_RELEASE_WORKSPACE/scripts/deploy-evening-full.sh" --dry-run
```

## 旧安装迁移

1. 在车机停稳后记录 `systemctl cat club-dashboard.service`、`systemctl is-enabled club-dashboard.service` 和旧 CarPlay 服务、socket 的启用状态。把已有的 `/var/opt/id8-widgets/state/club-dashboard-settings.json` 备份到管理员自己的持久目录。Store 继续读取同一路径。
2. 在可写的系统维护窗口执行 `systemctl disable club-dashboard.service`。如果手工安装使用 `arcade-carplay-feed.socket` 或同名 feed 服务，也先禁用旧 socket 和旧服务，保留原 unit 副本。停掉仍在独立运行的旧 feed。对于受 recmgr 管理的服务，先核实本次启动已加载对应白名单，再依次执行 `systemctl stop club-dashboard.service`，以及已安装的 `systemctl stop arcade-carplay-feed.socket arcade-carplay-feed.service`。无法确认本次启动的白名单时，禁用后让车机正常关机再启动，确认旧进程已退出后继续。
3. 在 Store 中添加本项目的 GitHub Releases 来源，确认提供依赖的来源可用，安装 **87 Arcade Cluster** 和 **87 Arcade Settings**。按 Store 提示完成车机重启。检查两个服务状态、仪表数据和设置保存。需要恢复手工安装时，先在 Store 移除设置 App 和工具，再恢复原 unit、原启用状态及旧版 App。保留设置目录。

## 上车验收

- 本地参考 renderer 的 socket 是 `/dev/shm/cluster-render/render.sock`，属组为 `tm_oap_app`。检查 renderer 实际启用了 `widget` 目标。若需仪表菜单缩略图，renderer 配置项 `id8_widget_preview` 应指向 `/var/opt/arcade-dashboard/current/apps/club-dashboard/assets/preview.png`。
- 在相同服务身份下验证 `NODE_PATH=/usr/lib/oap-mainapp21/node_modules /usr/bin/node -e "require('someip')"`，检查 Lifecycle、InternalTasu 读取和 CarPlay 视频、引导数据。两项服务均使用 hmi_5000。独立诊断日志位于 `/var/opt/id8-widgets/state/diag-probe.jsonl`。
- 检查既有设置文件可读、修改可保存，手动切换仪表后再做一次完整熄火唤醒。本版 Store 目录要求 cluster-render 0.5.10 或更高版本。仪表唤醒恢复依赖客户端的 `wakeWidget` 扩展。
- 车机上的 Store 需能从已启用的来源解析 cluster-render 和 mgu-deploy。手工安装的设置 App 如有归属冲突，先核对 Store 提示及备份，再迁移。

## 发布文件

版本 Release `v0.2.16` 提供 `arcade-dashboard-0.2.16.tgz`、`arcade_settings-0.2.7.tgz` 和 `catalog.json`。设置包使用车机可编译的 OAP 源码格式。Store 的本地安装文件名由目录中的 `artifact.name` 指定。

滚动 `catalog` Release 和主分支的 `store/catalog.json` 使用同一份目录。发布时保留现有图标，并核对版本 Release 的三个附件、滚动目录和主分支目录的 SHA-256。
