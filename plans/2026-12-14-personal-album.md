---
title: 个人站相册（清单、评语、标签过滤）
---

# 个人站相册（清单、评语、标签过滤）

> 状态：**待实施**。2026-12-14 起草。
>
> 取代此前「638 张未筛选 + thumb/full 1600 + photos.json + 同期做 history」的草案；
> 现况已变。本文件是临时执行源，**其它文档不要链到本路径**；做完即删
> （AGENTS.md：计划执行完即删）。
>
> 目标：把同级 `assets` 仓里已入库的个人照片接到 `apps/site` 的
> `/personal/album/`——一份 YAML 清单承载评语与标签，页面按标签过滤，URL 由前缀
> 拼出，不在 JSX 里手写每一张。

## 一、现况（2026-12-14）

| 项       | 事实                                                                                  |
| -------- | ------------------------------------------------------------------------------------- |
| 图       | `assets/personal/webp/YYYYMM/DD/HHMMSS.webp`（含 `_1` / `_969` 等消歧后缀）           |
| 量       | **184** 张，约 **70.2 MB**，均约 **391 KB**                                           |
| 分辨率   | 基本原像素（最大约 6528×8192）；横/竖约半                                             |
| 质量     | 多数可用；纹理密的几张到 0.9–2.6 MB（WebP 对高频噪声弱）；16–72 KB 的几张源图本身偏小 |
| 站       | `/personal/album/` 已是骨架（`ShellLayout` + README 段），预渲染清单已含该路由        |
| 历史截图 | 本轮**不做** `/personal/history/`；`luminous/history/` 比赛/开发素材保持原样          |

源池曾是 `E:\fronphone`，已筛选、全分辨率 WebP、改名为时分秒并拷入 `assets/personal/webp`。
不再从「全量手机目录」自动入库。

## 二、产品决定

1. **双档**：保留现有 `webp/` 作灯箱全分辨率；新增平行 `thumb/`（长边约 **800**，quality ~72）给网格。网格直接喂 4K 不可接受。
2. **清单在 assets**：`assets/personal/photos.yaml` 与图同仓；评语先中文单语（页面 chrome 仍走 site i18n）。
3. **标签**：每张一个或多个 slug；页内 chip + `?tag=` 过滤。
4. **不手写 URL**：site 用公共 CDN 前缀 + `id` 拼 thumb/full。

## 三、目录与清单

```text
assets/personal/
├── webp/YYYYMM/DD/HHMMSS.webp     # 已有，灯箱
├── thumb/YYYYMM/DD/HHMMSS.webp    # 构建生成，网格
├── photos.yaml                    # 人维护：评语 + 标签
└── photos.meta.json               # 脚本生成：width/height（布局用）
```

### `photos.yaml` 形状

```yaml
tags:
  travel: { label: 出行 }
  food: { label: 吃的 }

photos:
  - id: 202506/18/074828 # 相对 webp/，无扩展名
    caption: 一句评语
    tags: [travel, food]
```

- `id` 与磁盘路径一一对应；缺文件或 YAML 多出孤儿，由脚手架/校验脚本报错。
- URL **不写进 YAML**：
  - thumb → `…/personal/thumb/{id}.webp`
  - full → `…/personal/webp/{id}.webp`
- `caption` / `tags` 可暂时为空，但每条 `id` 都应在清单里（先 scaffold 再填）。

### `photos.meta.json`（脚本产出，勿手改）

```json
{
  "202506/18/074828": { "width": 800, "height": 686 }
}
```

宽高取 **thumb** 像素：`react-photo-album` 算比例、`<img>` 占位都靠它。

## 四、assets 脚本

放在 `assets/tool/`，与现有 `to-webp.mjs` 并列：

| 脚本                       | 职责                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `scaffold-photos-yaml.mjs` | 扫 `webp/`，生成/补齐 `photos.yaml` 缺省条目（空 caption、空 tags）；不覆盖已有评语与标签 |
| `build-album.mjs`          | 读 `webp/` → 写 `thumb/` + `photos.meta.json`；已存在且源未变可跳过，`--overwrite` 强制   |

不提供自动筛选、不自动写评语。更新 `assets/README.md` 增加 `personal/` 约定。

## 五、Site

### URL 与 CDN

新增 `apps/site/src/lib/assets.ts`：

- `ASSETS_CDN`：jsDelivr，`LuoMuLoyal/assets@<commit-sha>`（相册**锁 sha**；换图后更新常量）
- `assetUrl(path)`：拼绝对 URL

与 `sites.ts` 里 og 的 `@main` 分开：og 是全站一张卡；相册图是内容，应对内容钉死。

清单进入 site：**构建/开发时读 sibling `../assets/personal/photos.yaml` + `photos.meta.json`**（loader 或受控拷贝），不要运行时打 CDN 拉 YAML，也不要 184 次手写链接。

### 页面与组件

| 位置                                            | 职责                                     |
| ----------------------------------------------- | ---------------------------------------- |
| `apps/site/src/routes/personal/album/index.tsx` | 接 loader；顶栏 tag chips；`?tag=`；空态 |
| `apps/site/src/components/album/Gallery.tsx`    | 只收 `photos`；网格 + 灯箱               |
| `apps/site/src/components/album/useLightbox.ts` | 灯箱索引状态                             |

库（与旧稿同选，官方示例即组合用法）：

| 库                           | 职责                     |
| ---------------------------- | ------------------------ |
| `react-photo-album`          | Masonry / rows，srcSet   |
| `yet-another-react-lightbox` | 缩放、滑动、键盘、无障碍 |

灯箱展示 `caption` 与标签。过滤：选中 tag 时只保留 `tags` 含该 slug 的项；无匹配显示空态，不 404。

预渲染：`/personal/album/` 已在 `scripts/build/prerender.ts`；验收时确认产出实 HTML，不是空壳。

### 过滤行为

- Chip 列表来自 `photos.yaml` 的 `tags` 字典（只显示至少有一张照片用到的 slug，或显示全部字典项——实施时取「至少一张」以免空 chip）。
- URL：`/personal/album/?tag=travel`；刷新可复现；清过滤回无 query。
- 多标签照片在任一选中 tag 下可见（OR 单选即可；本轮不做多 tag 交集 UI）。

## 六、实施顺序

1. `scaffold-photos-yaml.mjs` 出 184 条空壳；开始填 caption / tags / 标签字典。
2. `build-album.mjs` 出 `thumb/` + `photos.meta.json`；提交 assets。
3. site：`assets.ts`、读清单的 loader、装两个库。
4. `Gallery` + 灯箱 + chip/`?tag=` 接到 `/personal/album/`。
5. `pnpm --filter @lucent/site typecheck` 与 `build`；更新 `assets/README.md`。
6. 仍成立的约定写入 site/assets 文档后，**删除本计划文件**。

## 七、验收

- `/personal/album/` 预渲染含真实网格数据（或至少含清单驱动的结构），不是永久空 hero。
- 网格请求 thumb；灯箱请求 webp 全分辨率（DevTools 可验）。
- `<img>` 有 width/height；懒加载无大幅布局抖动。
- 按 tag 过滤与 `?tag=` 同步；无匹配有空态。
- 新增一张图的路径：拷入 `webp/` → scaffold 补 YAML → 填评语/标签 → build-album → 更新 assets sha（若已锁）→ 站点重建。

## 八、非目标

- 不做上传、不做自动筛选、不做评语双语文件。
- 本轮不做 `/personal/history/`。
- 不改 `assets/luminous/` 比赛素材树。
- 不把 184 条完整 URL 写进 JSX 或 MDX。
