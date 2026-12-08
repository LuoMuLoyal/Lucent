---
title: 个人站相册与 Luminous 历史界面
---

# 个人站相册与 Luminous 历史界面

> 状态：**待实施**。2026-12-08 起草。
> 目标：`apps/site` 上加两个图片浏览界面——个人相册与 Luminous 历史——图片来自
> 同级 `assets` 仓，布局与查看交给成熟库。实施完毕后本文件删除（AGENTS.md：计划执行完即删）。

## 一、起点

**素材在哪**

| 来源                            | 内容                                                        | 状态                 |
| ------------------------------- | ----------------------------------------------------------- | -------------------- |
| `E:\fronphone`                  | 638 张手机照片（2452 MB），按月分目录，含高清原图           | **未筛选**，需人工挑 |
| `E:\fronphone\Luminous-history` | 50 张手机截图（58 MB），Luminous 开发过程                   | 独立类别             |
| `assets/luminous/`              | 已入库的比赛素材（截图 / 拼版 / 幻灯片 / 图 / 手册 / 运维） | 已规范化             |

**已经验证的压缩数据**（`assets/tool/probe-photos.mjs` 实测 5 张样本）

| 参数          | 样本总产   | 压缩比   | 最坏单张 |
| ------------- | ---------- | -------- | -------- |
| w1280 q75     | 1.2 MB     | -96%     | 690 KB   |
| **w1600 q72** | **1.7 MB** | **-95%** | 960 KB   |
| w1600 q78     | 1.9 MB     | -94%     | 1078 KB  |
| w2000 q80     | 2.8 MB     | -91%     | 1606 KB  |
| w2400 q80     | 3.7 MB     | -88%     | 2054 KB  |

最坏那张是细密人造草皮纹理——WebP 对高频噪声效率差，不是参数问题。估算全量 638 张
按 w1600 q72 约 **217 MB**，按 w1280 q75 约 **153 MB**。

**结论：必须先筛选，再压缩。** 全量入库对仓库体积不可接受，而筛选是人的判断（构图、
重复、模糊、隐私），脚本代替不了。

## 二、为什么用库而不是自己写

相册界面看似简单（网格 + 点开大图），实际要处理：Masonry 自适应、`srcset` 生成、
懒加载与骨架屏、大图缩放与双指手势、手机下拉关闭、键盘导航、焦点管理、SSR。
这些自己写就是重复造轮子，且边界情况远多于想象。

选型（两个库同一作者，官方示例即组合用法）：

| 库                                                                                          | 职责                                                      | 成熟度                     |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------- |
| [`react-photo-album`](https://github.com/igordanchenko/react-photo-album)                   | Rows / Columns / Masonry 布局，自动出 `srcSet` 与 `sizes` | v3.6.1，每周约 9.8 万下载  |
| [`yet-another-react-lightbox`](https://github.com/igordanchenko/yet-another-react-lightbox) | 大图查看：缩放、滑动、缩略图条、键盘、无障碍              | v3.33.1，每月约 460 万下载 |

两者都是 ESM-only 纯前端库。本站是 Vite + 静态预渲染，天然支持；
`yet-another-react-lightbox` 文档里的 Next.js `transpilePackages` 提示对 Vite 不适用。

## 三、图片产物

### 每张照片出两档

| 档    | 宽度 | 用途                              |
| ----- | ---- | --------------------------------- |
| thumb | 800  | 网格格子；手机上看的就是它        |
| full  | 1600 | 点开大图；`srcSet` 让桌面取这一档 |

参数：`quality 72`、`effort 6`（沿用实测最优）。截图类另给一档参数——文字为主，
可以更小更省：`quality 82`、宽 1200。

### 目录

放在 `assets` 仓（与比赛素材同仓，理由见该仓 README：图片历史不该压在主仓 clone 上）。

```text
assets/personal/
├── album/
│   ├── thumb/<YYYYMM>/<name>.webp
│   └── full/<YYYYMM>/<name>.webp
└── history/
    ├── thumb/<name>.webp
    └── full/<name>.webp
```

按月分目录，因为相册的时间轴是主要检索维度；文件名保留原始 `IMG_YYYYMMDD_HHMMSS`
的时间语义（去重、可追溯），不做语义重命名——照片没有名字，编一个反而是假信息。

### 清单文件

压缩脚本产出一份 `photos.json`，相册页只读它：

```json
[
  {
    "id": "20250618_074828",
    "takenAt": "2025-06-18T07:48:28",
    "width": 1600,
    "height": 1372,
    "thumb": "/personal/album/thumb/202506/20250618_074828.webp",
    "full": "/personal/album/full/202506/20250618_074828.webp"
  }
]
```

`width`/`height` 是 `full` 的像素尺寸：`react-photo-album` 需要它算布局比例，
`<img>` 需要它避免加载时的布局抖动。两者都不能省。

## 四、脚本

放在 `assets/tool/`，与已有的 `import-material.mjs`、`to-webp.mjs` 并列。

| 脚本                   | 职责                                      |
| ---------------------- | ----------------------------------------- |
| `build-album.mjs`      | 读源目录 → 出两档 WebP → 写 `photos.json` |
| （复用 `to-webp.mjs`） | 已有的通用转换，不做改动                  |

`build-album.mjs` 的输入是一份**筛选清单**而不是整个目录：筛选由人做，脚本只处理
被选中的文件。清单可以是文本文件（一行一个文件名），也可以是脚本参数。
不提供“自动挑图”能力——那是伪智能。

## 五、页面

### 路由

`apps/site/src/routes/personal/`：

| 路由                 | 内容                              |
| -------------------- | --------------------------------- |
| `/personal/album/`   | 相册，Masonry 布局                |
| `/personal/history/` | Luminous 历史，按时间顺序的截图流 |

两个页面结构相同，差异只在数据源与分组方式。共用同一个相册组件，
参数化 `photos` 与标题，不复制两份。

### 组件

`apps/site/src/components/album/`：

```text
album/
├── Gallery.tsx        布局 + 大图，参数化 photos
└── useLightbox.ts     lightbox 的索引状态（两个页面共用）
```

`Gallery.tsx` 的职责边界：它只接收 `photos` 与 `onOpen`，不读文件、不做数据加工。
数据加载在路由的 loader 里（与本站其它路由一致：loader 在预渲染时读、导航时在浏览器读）。

### 图片 URL 与部署前缀

图片在 `assets` 仓，通过 jsDelivr 引用，**必须锁 commit sha**：

```text
https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@<sha>/personal/album/full/...
```

理由：`@main` 会被 CDN 缓存 4–24 小时，换图不即时生效；且同名覆盖后历史文章里的图
会跟着变。锁 sha 后 URL 与内容一一对应。

sha 的落点：`assets` 仓每次提交后更新 `site` 里的一个常量文件
（`apps/site/src/lib/assets.ts`），与 `sites.ts` 并列。**不写死在组件里。**

## 六、实施顺序

1. **筛选**（人）：从 638 张里挑出要上站的照片，产出一份文件名清单。
2. **压缩**：`build-album.mjs` 按清单出两档 WebP 与 `photos.json`，入库 `assets` 仓。
3. **库**：`pnpm add react-photo-album yet-another-react-lightbox -F @lucent/site`。
4. **组件**：`Gallery.tsx` + `useLightbox.ts`，先用少量图在本地验证。
5. **路由**：`/personal/album/` 与 `/personal/history/`，接 loader。
6. **预渲染**：两个路由加入 `scripts/build-prerender-pages.ts` 的静态清单。
7. **文档**：`apps/site/README.md` 补一段图片与相册说明；迁移日志追加条目。

## 七、验收

- `/personal/album/` 与 `/personal/history/` 预渲染出真实 HTML（不是空壳），
  与本站其它路由同一判据；
- 手机上网格用 thumb 档，点开后浏览器取 full 档（DevTools 网络面板可验）；
- 大图支持缩放、左右切换、键盘左右与 Escape；
- `<img>` 带 `width`/`height`，懒加载时无布局抖动；
- `pnpm --filter @lucent/site typecheck` 与 `build` 通过。

## 八、明确的非目标

- **不做上传**：没有后端，静态站不接收图片。
- **不做自动筛选**：模糊 / 重复 / 隐私的判断由人做。
- **不引入数据库**：`photos.json` 是清单，不是数据库。
- **不改动 `assets` 仓已有的比赛素材**：那是已完成的一批。
