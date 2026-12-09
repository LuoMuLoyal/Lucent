---
id: submodule-website-vibecoding
type: submodule-design
status: active
title: Vibecoding landing experience
parent: module-website
tags: [website, marketing, vibecoding, react]
---

## Responsibility

The audience-specific experience directly served at `https://lumi.devluo.com/write/` and, as
further routes over the same module, at `https://lumi.devluo.com/note/` and
`https://lumi.devluo.com/thread/`: its header (navigation, GitHub and email links, install command and Install popover), hero and quick start, desktop download controls, scripted chat, principles and capabilities, orchestration animation, workflow explanations, call to action, metadata, and route-local presentation. It preserves the approved visual design while the parent website owns route composition, analytics, SEO aggregation, deployment, and cross-route validation.

`index.ts` is the only public surface. Each route receives crawlable server-rendered content, then hydrates one React island for stateful interactions.

Two props parameterize `Landing` per route. `heroTitle` defaults to "Write one line. Get a conclusion."
`/note/` passes "It starts from the note you already wrote." `/thread/` passes "The more you write, the more it can tell you." `positioning` (`"control" | "compounding"`, default `control`) selects the copy variant. The three routes share `siteMetadata` and canonicalize to `https://lumi.devluo.com/write/`. `og:image` and `twitter:image` use `openGraphImagePath`, the Luminous card at `socialPreviewImage`. The page icon is `public/favicon.svg`.

## Boundary

- May depend on React and Lucide plus its own Tailwind entry stylesheet and checked-in assets under `public/vibecoding/`, and on the parent's framework-free `src/installLinkShare.ts`, `src/installCommands.ts`, `src/installPlatform.ts`, and `src/githubStars.ts` helpers (the only parent files it may import; the edge lives in [[module-website]]). It has no workspace dependency.
- Must not import the parent IDE-shell components or hand-written stylesheet, blog modules, analytics, Astro page composition, package-wide build validation, deployment configuration, another workspace, or a copied UI kit.
- Tailwind uses `source(none)` and scans this module only. Its preflight, fonts, tokens, utilities, and animations are emitted only in the stylesheet referenced by `/write/`; the parent landing and blog must never reference that stylesheet or the React renderer/component chunks.
- The page body presents desktop applications only. One typed download model drives compact macOS / Windows / Linux tabs with one compatibility line and restrained actions; macOS exposes Apple Silicon plus Intel, Windows exposes x64, and Linux exposes x64 plus ARM64 without browser architecture guessing. The only command line on the route is the header's install chip (decision, 2026-11: the same install control as the IDE-shell title bar); no CLI disclosure, Windows shell state, or analytics import reaches the experience. The parent website's document-level delegation observes its static download links and derives `quick_start`, `final_cta`, or `header` from the containing section; it also observes the GitHub links (`hero` from `#top`, `header`) and the chip's `data-copy` button (`header`). On a detected phone or tablet, the quick-start picker adds a "Send link to my computer" action above the OS tabs (after hydration; the static HTML stays desktop-first). It uses the parent helper with the `quick-start` anchor, shows "Link copied" after a clipboard fallback, and carries only the `data-share-install-link` marker that the parent delegation reads. The final CTA does not repeat the picker: it detects a supported desktop OS for one compact download action — on macOS the Apple Silicon build, or the Intel build only when the browser explicitly reports an x86 CPU (User-Agent Client Hints; Safari never does, so an Intel Safari visitor takes "All platforms" to Quick start) — and links Linux, unknown/mobile, or alternate-platform visitors back to Quick start. Every download uses GitHub's versionless `releases/latest/download` aliases.
- The header (`SiteHeader` + `HeaderActions`) always shows GitHub (with the star count from the parent's `fetchStarCount`, absent until it returns) and an email icon link (`mailto:` plus `site.email`). On desktops it then shows a `$ <command>` chip for the detected OS (the parent's `installCommandFor`; from 1080px, narrower below 1280px) and an accent **Install ▾** `popovertarget` button. The native popover holds the route's `InstallPicker` plus "Star on GitHub" and "Questions? Email". Its placement is CSS-only — under the Install button, derived from the header's fixed height and content width — so it opens in place before hydration and without JavaScript. On a detected phone or tablet (after hydration) the chip and Install give way to an icon "Send link to my computer" button that shares the `quick-start` link through the same helper and hook as the quick start, reported as `header`.
- The initial HTML contains the complete marketing message. JavaScript enhances controls and animation rather than making content discoverable.
- Every control is keyboard-operable. Motion-heavy effects resolve to a stable final state under `prefers-reduced-motion`; canvas animation pauses when reduced motion is requested or the document is hidden.
- Components use local Tailwind utilities mapped to this module's semantic tokens. They do not carry raw colour literals or inline style objects; runtime geometry uses DOM/SVG attributes or stylesheet-owned custom properties.
