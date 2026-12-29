# MoriTiles

[English](../README.md) · [下载 Windows x64 安装包](https://github.com/SoloEdge-ai/MoriTiles/releases/latest/download/MoriTiles-Setup.exe)

1. 使用普通 Windows 账号运行 `MoriTiles-Setup.exe`。当前安装包没有 Windows Authenticode 证书，系统可能提示未知发布者。请从本仓库的 Release 下载并核对摘要。
2. 首次打开时可以新建项目，也可以点「示例布局」。在「设置 → 语言」切换简体中文和英文。自定义文字保持原样。
3. 计划日期用于安排做事的时间，截止日期表示最晚完成时间。今日安排会汇总今天计划做的任务、今天到期的任务及逾期未完成项。
4. 拖动标题移动卡片，拖动边缘或四角调整大小，松开保存，按 Esc 取消。锁定后不可移动或缩放。点三个点打开卡片菜单。按 Ctrl+Alt+M（macOS 上为 ⌘+Option+M）临时唤出，按 Esc 收回。在「设置 → 快捷键」点击当前组合键后按下新组合，也可以点「恢复默认」。在 Windows 上关闭管理窗口后可从托盘重新打开，点「退出应用」才会完全退出。
5. 在「数据与备份」创建备份。Windows 数据位于 `%LOCALAPPDATA%\MoriTiles`，请将重要备份另存到其他磁盘。在「设置 → 版本更新」中选择手动检查、仅提醒或退出时自动更新。更新前请先断开 MCP 客户端。
6. 在「AI 接入」中选择权限和客户端。默认仅读取布局。要让 Agent 安排任务，选择「工作空间读写」。接入后在新对话中试试「MoriTiles 里今天还有哪些事没做？」。详见 [MCP 设置](mcp.md)。

7. 在「桌面组件」中添加「天气」或「时钟」。每张天气卡初始为空，可搜索城市或选择最近使用的城市。再次点击城市名称即可切换。IP 估算每次都需要确认。时钟显示电脑本地时间。

天气数据由 [Open-Meteo](https://open-meteo.com/) 按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 提供，城市搜索基于 [GeoNames](https://www.geonames.org/)。免费天气服务仅供非商业用途。详见[数据与隐私](architecture.md#weather-and-clock)。

安装包面向 Windows 11 x64。macOS 和 Linux 处于实验阶段。有关权限、恢复及限制，请查看[架构说明](architecture.md)。
