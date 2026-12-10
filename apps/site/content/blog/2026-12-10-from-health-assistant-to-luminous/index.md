---
title: '从健康助手到 Luminous：一个项目被写了三次'
slug: from-health-assistant-to-luminous
date: 2026-12-10
author: luomuloyal
excerpt: '前端从 uni-app 换成 Flutter，状态管理从 GetX 换成 Riverpod，后端从同仓的 Node 换成另一个仓的 NestJS，最后有一个提交删掉了四万行。'
tags:
  - luminous
  - rewrite
---

这个项目写过三次。第一次叫「健康助手」，用 uni-app 写的。后面两次都叫 Luminous，但第二次的代码基本没剩下。

第一次那会儿我还不会用 git。代码就在本地一个文件夹里，从 2025 年 12 月 10 号写到 2026 年 1 月 30 号，写完正好赶上软件创新比赛。比赛结束想开源，建了仓库，把文件夹往网页里一拖，传不上去，也就放着了。

再后来我开始学 Flutter，建了新仓库。等我想起那个 uni-app 的时候，已经不知道该去哪找了。最后是整理目录时偶然翻出来的，顺手传上了 GitHub。所以那一版的提交记录只有两条，2 月 3 日的 Initial commit 和 8 月 30 日的一次整合。中间七个月代码都在，版本控制不在。

## 第一版：uni-app，两个月

界面是那个时期常见的做法，卡片、圆角、emoji 当图标。

![健康助手的四屏：首页、获取药品信息、安全辅助、我的](https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/collage/webp/predecessor.webp)

四屏从左到右是首页、点开相机后的获取方式、安全辅助、我的。首页是四宫格加一个「最近药品」列表，底部是首页、相机、我的，相机是中间凸起的那个圆按钮。

这一版里唯一真在解决问题的是安全辅助。它把药品说明书的禁忌拆成忌口食物、药物相互作用、特殊人群三类，每条配一句解释，比如「酒类 · 可能加重肝脏负担」。

![安全辅助的禁忌分类](https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/webp/predecessor/safety.webp)

后端在同一个目录的 `backend/` 里，Python。文件名是 `BaiDuOCR.py`、`medicine_ai.py`、`reminder_system.py` 这种，部署配置是 `railway.toml`，数据存在两个 sqlite 文件里。

界面不算难看，但它只跑了两个月就停了。

## 第二版：Flutter，从三个文件开始

2026 年 3 月 11 日 15:12，新仓库的第一个提交 `7659dbe37 feat(router): 搭建基础路由和公共组件`，只有三个文件：

```
lib/pages/Login/login.dart
lib/pages/Main/main.dart
lib/routes/routes.dart
```

两分钟后 `6549970ce chore(project): 初始化项目配置与工程结构` 把 Flutter 脚手架补上，名字已经叫 Luminous 了。

这一天五个提交：路由、底部 Tab、首页和搜索页的 UI、弹窗工具、通用工具类。第二天登录注册，第三天开始拆模块。到 3 月 21 日，第十一天，仓库里有 60 个提交。

![第二版四屏：首页、我的、药品、用药打卡](https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/collage/webp/first-flutter.webp)

标题还叫「健康助手」，但「我的」页里已经写着「关于 Luminous」。药品页的快捷入口第三格是「AI 解读」，用药打卡还是一个纯列表。

四张图底部都飘着一条黄色的 `BOTTOM OVERFLOWED BY 14 PIXELS`。那是 Flutter 的 debug 溢出提示，说明这些是开发时直接截的真机图，不是设计稿。也说明当时布局没量准，间距是试出来的。

3 月 14 日有两条提交挨着：

```
f90a8fb55 docs(code): 补充代码注释
d606e2a0a chore(app): 整理 Cline 生成改动
```

一条补注释，一条整理 AI 生成的代码。那阵子的状态是 AI 写得比我快，我得花时间把它理成一栋能住人的房子。

3 月 22 日后端也进了这个仓库，`f231f29f6 feat(backend): 完善 Node.js 后端基础能力`。Python 换成 Node.js，和 Flutter 代码待在同一个 repo 里。三月底发 `3.0.0`。

## 第三版之前：GetX 那两个月

四月只有 18 个提交，方向从加功能变成收拾：状态管理统一到 GetX，记录这块做厚。

![GetX 时期四屏：首页、打卡记录、识别相册、安全辅助](https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/collage/webp/getx-overview.webp)

首页从宫格变成状态卡，写着「今天较轻松」和「今日提醒 0 条」。打卡记录按天分组，今天 1/3、昨天 1/1、04/12 1/1，每条带实际打卡时间，这一屏才真正回答了「我今天吃没吃药」。相册页开始讲同步，三个标签把承诺摆在按钮前面：原图不上传、只同步轻量结果、登录后同步。安全辅助变成选两味药，看它们打不打架。

![GetX 时期另外四屏：主题、手动搜索、药品详情、识别结果](https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/collage/webp/getx-daily.webp)

主题设置列了五套配色，每套有个中文名和一句描述：柔岚、月雾、神树、虚雾、浅砂。手动搜索把三种查法直接写出来，产品名称、批准文号、生产单位。

5 月 12 日 `fdbb49dc7 refactor(ai): 升级到 LangChain 网关`。同一天拍的药品详情页，AI 解读能吐出七条结构化信息，从产品名称一直到药品编码。5 月 15 日的识别结果一次认出六个候选，每个带厂家和 90% 的置信度。

看起来在稳步变好。然后它停了两周。

## 一天之内换掉状态管理和路由

5 月 12 日到 5 月 23 日，十一天没有提交。

5 月 23 日一次性来了这些：

```
e58aeb07c feat(project): 更换状态管理
6ed8c1295 chore(router): 引入 GoRouter 与动态路由树基建
f977f3fff feat(project): 添加Apache License 2.0许可证
280a18c9e chore(licensr): 替换LICENSE占位符
a4130bbf7 docs(docs): 整理全部的文档
```

GetX 和 Riverpod 在那一天同时躺在 `pubspec.yaml` 里。往后几天几乎每条提交都叫 `refactor(xxx): 迁移至riverpod`。许可证那天换了两次，先 Apache 2.0 再 MIT。

## 一个提交删掉四万行

5 月 30 日 11:47，`a8fd7e990 build(app): 全量重置`。435 个文件，`+361 / -40294`。

删掉的是整个 `backend/` 目录，从 `backend/src/ai/langchain-client.ts` 到 `backend/Dockerfile`，连 `package-lock.json` 那 2449 行一起。`AGENTS.md`、`README.md`、`CONTRIBUTING.md` 也全部重写。

5 月 25 日另一个仓库建起来了，`864aeed6 build(project): 初始化Nestjs项目`。后端从同一个 repo 里的 Node 服务变成独立仓库，也就是后来的 Lucent。分仓之后两边能各自测试和发布，代价是接口契约得单独维护。

重置之后那一周，界面上所有东西都变成了 mock：

```
9284b5756 feat(medicine): 用药页mockUI搭建
4e0c46d29 feat(today): 今日页面mock
14df346ed feat(mine): 我的页面MockUI实现
f6de43208 feat(more): 更多页面MockUI实现
```

先把界面搭出来，数据用假的，结构稳了再接真的。

## 版本号从 3.3.0 退回 0.1.0

7 月 7 日，`12b733a00 chore(version): 修改版本号为0.1.0`。前一天 `pubspec.yaml` 里还是 `3.3.0+77`，那天之后是 `0.1.0+1`。

这个退回不是笔误。前面那些 3.0.0、3.1.0-alpha、3.3.0 是自己用的应用的第几个迭代，0.1.0 是准备给别人用的项目的第一个版本。中间隔着 5 月 30 日那次重置。

同一个七月还做了几件底层的事。迁到 forui 组件库，7 月 2 日到 3 日两天里上百条 `refactor(xxx): 迁移至forui`；引入 drift 做本地数据库；把错误处理统一成 Result 类型。

## 再往后

六月开始做桌面端响应式，十月接生成式 UI（A2UI），十一月升到 1.0。这些都是结构定下来之后往上加东西，没有再来一次推倒。

三次写下来，好看的其实是时间上的对比。第二次重写用十一天攒了六十个提交，第三次重写用一个提交删掉四万行。
