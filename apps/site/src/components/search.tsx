import { useStaticSearch } from 'fumadocs-core/search/client'
import {
  SearchDialog as SearchDialogShell,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
  type SharedProps,
} from 'fumadocs-ui/components/dialog/search'

import { withBase } from '@/lib/sites'

/**
 * Search dialog for the static build.
 *
 * ## Why `useStaticSearch` instead of the default `useFetchSearch`
 *
 * The default client sends the query to `/api/search?query=...`. After a static
 * build that URL is a fixed JSON file: no process is around to handle query
 * parameters, so the default implementation silently returns nothing.
 *
 * `useStaticSearch` downloads the whole index once and searches it in the
 * browser — no request per keystroke, no server. The index is emitted at build
 * time by the `staticGET()` handler in `src/routes/api/search.json.ts`.
 *
 * The `from` URL must carry the deployment prefix: a bare `/api/search.json`
 * resolves against the domain root, while this site lives under `/Lucent/`.
 */
export function SearchDialog(props: SharedProps) {
  const search = useStaticSearch({ from: withBase('/api/search.json') })

  // `useStaticSearch` reports results as `{ query, items }`; the dialog list
  // wants the bare item array, or `null` when the query is still empty.
  const items = search.data?.items ?? null

  return (
    <SearchDialogShell {...search} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList items={items?.length ? items : null} />
      </SearchDialogContent>
    </SearchDialogShell>
  )
}
