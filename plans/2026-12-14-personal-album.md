---
title: 个人站相册（清单、评语、标签过滤）
---

# 个人站相册（清单、评语、标签过滤）

> 状态：**待实施**。2026-12-14 起草；同日修订：清单改由 site 管理。
>
> 取代此前「638 张未筛选 + thumb/full 1600 + photos.json + 同期做 history」的草案；
> 现况已变。本文件是临时执行源，**其它文档不要链到本路径**；做完即删
> （AGENTS.md：计划执行完即删）。
>
> 目标：把 `assets` 仓里已入库的个人照片接到 `apps/site` 的 `/personal/album/`——
> **YAML 清单（评语、标签、尺寸）由 site 持有并维护**；assets 只当图片仓；
> 页面按标签过滤，URL 由 CDN 前缀 + `id` 拼出，不在 JSX 里手写每一张。
> **Lucent / site 不依赖 assets 的本地 checkout**（不读 `../assets`）。

## 一、现况（2026-12-14）

| 项       | 事实                                                                           |
| -------- | ------------------------------------------------------------------------------ |
| 图       | `assets/personal/webp/YYYYMM/DD/HHMMSS.webp`（含 `_1` / `_969` 等消歧后缀）    |
| 量       | **184** 张，约 **43.8 MB**（大图已压到单张低于 400KB）                         |
| 站       | `/personal/album/` 已是骨架（`ShellLayout` + README 段），预渲染清单已含该路由 |
| 历史截图 | 本轮**不做** `/personal/history/`；`luminous/history/` 比赛/开发素材保持原样   |

源池曾是 `E:\fronphone`，已筛选、改名并入库 `assets/personal/webp`。手机原 JPG 留在备份盘，不进仓。

## 二、产品决定

1. **双档图片在 assets**：`webp/` 灯箱；平行 `thumb/`（长边约 **800**，quality ~72）给网格。
2. **清单在 site**：`apps/site/content/personal/photos.yaml`（评语、标签、宽高）——相册是站点内容，不是图片仓的附属文件。
3. **仓边界**：assets = 只存图、经 jsDelivr 提供字节；site = 清单与 UI。互不 `import` 对方工作树。
4. **标签**：每张一个或多个 slug；页内 chip + `?tag=` 过滤。
5. **不手写 URL**：site 用公共 CDN 前缀 + `id` 拼 thumb/full。

## 三、两边各放什么

```text
assets/personal/                    # 图片仓，无 YAML
├── webp/YYYYMM/DD/HHMMSS.webp      # 已有，灯箱
└── thumb/YYYYMM/DD/HHMMSS.webp     # 构建生成，网格

apps/site/content/personal/         # site 内容
└── photos.yaml                     # 人维护：评语 + 标签 + 布局用宽高
```

### `photos.yaml` 形状（site）

```yaml
tags:
  travel: { label: 出行 }
  food: { label: 吃的 }

photos:
  - id: 202506/18/074828 # 对应 assets 上 personal/{thumb,webp}/ 下的相对路径，无扩展名
    caption: 一句评语
    tags: [travel, food]
    width: 800 # thumb 像素，布局用
    height: 686
```

- `id` 与 assets 上的相对路径一一对应；URL **不写进 YAML**：
  - thumb → `…/personal/thumb/{id}.webp`
  - full → `…/personal/webp/{id}.webp`
- `caption` / `tags` 可暂时为空；`width`/`height` 用 **thumb** 尺寸（`react-photo-album` 与 `<img>` 占位）。
- 脚手架在 **site** 侧（见下）：按已知 `id` 列表补空壳，不覆盖已有评语与标签。

## 四、脚本与责任

### assets（只碰图）

| 脚本              | 职责                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| `build-album.mjs` | 读 `personal/webp/` → 写 `personal/thumb/`；可选打印 `id → width×height` 方便往 site YAML 粘，**不写 YAML 进 assets** |

更新 `assets/README.md` 增加 `personal/`（仅 webp/thumb）约定。

### site（清单与页）

| 位置                                      | 职责                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `content/personal/photos.yaml`            | 权威清单                                                                                       |
| `scripts/` 或 `tool/` 下 scaffold（可选） | 按 id 列表补 YAML 空壳；尺寸可人工填，或对 CDN 上已有 thumb 探测后写入——**不读本地 assets 树** |
| `src/lib/assets.ts`                       | `ASSETS_CDN` + `assetUrl(path)`                                                                |
| loader / 读 YAML                          | 只读 `content/personal/`，与 blog 等内容同源                                                   |

`ASSETS_CDN`：jsDelivr，`LuoMuLoyal/assets@<commit-sha>`（相册**锁 sha**；换图后更新常量）。与 `sites.ts` 里 og 的 `@main` 分开。

## 五、页面与组件

| 位置                                            | 职责                                     |
| ----------------------------------------------- | ---------------------------------------- |
| `apps/site/src/routes/personal/album/index.tsx` | 接 loader；顶栏 tag chips；`?tag=`；空态 |
| `apps/site/src/components/album/Gallery.tsx`    | 只收 `photos`；网格 + 灯箱               |
| `apps/site/src/components/album/useLightbox.ts` | 灯箱索引状态                             |

库：

| 库                           | 职责                     |
| ---------------------------- | ------------------------ |
| `react-photo-album`          | Masonry / rows，srcSet   |
| `yet-another-react-lightbox` | 缩放、滑动、键盘、无障碍 |

灯箱展示 `caption` 与标签。过滤：选中 tag 时只保留 `tags` 含该 slug 的项；无匹配空态，不 404。

- Chip：来自 YAML 的 `tags` 字典，且至少有一张照片用到（避免空 chip）。
- URL：`/personal/album/?tag=travel`；清过滤回无 query。
- 多标签照片在任一选中 tag 下可见（本轮单选 OR，不做交集 UI）。

预渲染：`/personal/album/` 已在 `scripts/build/prerender.ts`；验收产出实 HTML。

## 六、实施顺序

1. site：scaffold `content/personal/photos.yaml`（184 条空壳）；开始填 caption / tags；宽高可后补。
2. assets：`build-album.mjs` 出 `thumb/`；提交 assets；把 thumb 尺寸填进 site YAML。
3. site：`assets.ts`、读本仓 YAML 的 loader、装两个库。
4. `Gallery` + 灯箱 + chip/`?tag=` 接到 `/personal/album/`。
5. `pnpm --filter @lucent/site typecheck` 与 `build`；assets README 补 `personal/`。
6. 仍成立的约定写入 site / assets 文档后，**删除本计划文件**。

## 七、验收

- `/personal/album/` 预渲染由 **site 仓内 YAML** 驱动，不是空 hero。
- 网格请求 thumb；灯箱请求 webp（DevTools 可验）。
- `<img>` 有 width/height；懒加载无大幅布局抖动。
- 按 tag 过滤与 `?tag=` 同步；无匹配有空态。
- site 的 typecheck / build **不要求**本机存在 assets checkout。
- 新增一张图：assets 入库 webp → build thumb → 更新 CDN sha（若已锁）→ **在 site YAML 加一条** → 填评语/标签/尺寸 → 站点重建。

## 八、非目标

- 不做上传、不做自动筛选、不做评语双语文件。
- 本轮不做 `/personal/history/`。
- 不改 `assets/luminous/` 比赛素材树。
- 不把 184 条完整 URL 写进 JSX 或 MDX。
- **不在 assets 放 photos.yaml**；**site 构建不读 `../assets`**。
