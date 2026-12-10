import type { ReactNode } from 'react'
import { useRouterState } from '@tanstack/react-router'

import { IdeShell } from '@/components/shell/IdeShell'
import { cls } from '@/components/shell/cls'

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
  const normalize = (path: string) => path.replace(/\/+$/, '')
  const current = normalize(pathname)

  return (
    <IdeShell
      workspace={workspace}
      nav={nav}
      skipHref="#page-content"
      filetree={files.map((file) => {
        const active = current === normalize(file.href)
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
      <main className="editor" id="editor-scroll" aria-label="Page content">
        <div className="page-main" id="page-content">
          {children}
        </div>
      </main>
    </IdeShell>
  )
}
