import type { ReactNode } from 'react'
import { useRouterState } from '@tanstack/react-router'

import { IdeShell } from '@/components/shell/IdeShell'
import { cls } from '@/components/shell/cls'
import { railEntryIsCurrent } from '@/lib/shell/railCurrent'

export interface ShellFile {
  href: string
  label: string
}

export function ShellLayout({
  workspace,
  nav,
  files,
  children,
}: {
  workspace: string
  /** The page id from `lib/shell/projects.ts`; the shell derives the project. */
  nav: string
  files: readonly ShellFile[]
  children: ReactNode
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  return (
    <IdeShell
      workspace={workspace}
      nav={nav}
      skipHref="#page-content"
      filetree={files.map((file, index) => {
        const active = railEntryIsCurrent(files, pathname, index)
        return (
          <a
            key={file.href}
            className={cls(['ft-row', 'file', { active }])}
            href={file.href}
            aria-current={active ? 'page' : undefined}
          >
            <svg className="i" aria-hidden="true">
              <use href="#i-file-text" />
            </svg>
            {file.label}
          </a>
        )
      })}
    >
      {/* The client script turns `.filetree` rows into editor tabs when this
       * element exists (`lib/client/main.ts`). The landing page renders it via
       * `IdeShell` directly; every other shell page went without until now. */}
      <nav className="tabstrip" aria-label="Editor tabs"></nav>

      <main className="editor" id="editor-scroll" aria-label="Page content">
        <div className="page-main" id="page-content">
          {children}
        </div>
      </main>
    </IdeShell>
  )
}
