# AICOGLAB 封面生成器

一个单页 HTML 工具：填标题、拖截图，一键导出六个平台的封面尺寸。

## 尺寸

| 平台 | 尺寸 | 比例 |
| --- | --- | --- |
| B站 / YouTube | 1920 × 1080 | 16:9 |
| 小红书 | 1080 × 1440 | 3:4 |
| 抖音 / 视频号竖版 | 1080 × 1920 | 9:16 |
| 视频号封面 | 1080 × 1260 | 6:7 |
| 公众号首图 | 1175 × 500 | 2.35:1 |
| 公众号小图 | 800 × 800 | 1:1 |

## 用法

1. 打开页面（开启 GitHub Pages 后访问 `https://tsamsun.github.io/cover-generator/`）
2. 填标题两行，底部标语一般不动
3. 软件截图拖进虚线框，或直接 Ctrl+V 粘贴
4. 选尺寸，导出当前或一键导出全部 6 张

## 换标志

- 「上传标志」可以换成任意 PNG，整块标志（A + 字标）都会被替换，面板顶部同步更新
- 「标志大小」60%–160% 自适应，超出画面宽度会自动缩
- 「字标文字」在用内置标志时可改，换名字给别人用也行

## 字体

标题用 **得意黑 Smiley Sans 2.0.1**（SIL OFL 1.1，可商用），通过 jsDelivr 的 `cn-fontsource-smiley-sans-oblique-regular` 分片加载。

- 字体版权：atelierAnchor，https://atelier-anchor.com
- CDN 包：https://www.npmjs.com/package/cn-fontsource-smiley-sans-oblique-regular

断网或 CDN 不可达时会回退到系统黑体，版式不变，只是字形没那么冲。

## 本地使用

下载 `index.html` 双击即可打开；字体是联网加载的，离线时字形会退化。
