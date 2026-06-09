# 多平台发布工作台

这个目录是给普通创作者使用的发布工作台。平台不给公开视频发布 API，所以这里采用浏览器自动化：脚本打开一个独立的发布专用 Chrome，自动上传视频、填写标题/描述/tag、尽量设置封面，然后默认停在发布前。

## 登录态

脚本会自动连接或启动 9222 端口上的发布专用 Chrome：

```text
C:\Users\admin\AppData\Local\Google\Chrome\User Data-Publish
```

第一次使用时，在这个 Chrome 里登录：

- 抖音创作者平台：https://creator.douyin.com
- 小红书创作者平台：https://creator.xiaohongshu.com
- B 站创作中心：https://member.bilibili.com

## 默认安全模式

默认是 dry-run，不会点击发布按钮：

```powershell
node .\publish\index.js -p all -v ".\1\final.mp4" -c ".\1\1.png"
```

脚本会生成报告：

```text
publish/reports/<timestamp>/
  douyin.png
  xiaohongshu.png
  bilibili.png
  summary.json
```

报告里会记录每个平台的视频上传、标题、描述、标签、封面、发布按钮等状态。封面如果平台编辑器不稳定，会降级为“需要手动确认”，不让整个流程硬失败。

## 真实发布

真实发布必须显式加两个参数：

```powershell
node .\publish\index.js -p all -v ".\1\final.mp4" -c ".\1\1.png" --submit --confirm-publish
```

没有 `--confirm-publish` 时，即使加了 `--submit` 也会拒绝执行。

## 参数

- `-p, --platform`: `douyin,xiaohongshu,bilibili` 或 `all`
- `-v, --video`: 视频文件路径
- `-c, --cover`: 封面图片路径
- `-t, --title`: 标题，不传则使用 `publish-config.json`
- `-d, --desc`: 描述/正文，不传则使用 `publish-config.json`
- `--tags`: 逗号分隔标签，不需要写 `#`
- `--submit`: 点击最终发布按钮
- `--confirm-publish`: 真实发布二次确认
- `--no-submit`: dry-run，默认就是这个模式
- `--no-report`: 不生成截图和 JSON 报告

## 后续演进

这个工作台会吸收 `dreammis/social-auto-upload` 的成熟思路：平台适配器、状态机、CLI 化、必要时引入 `patchright`；B 站后续可以评估接入 `biliup`，降低网页选择器变动带来的风险。
