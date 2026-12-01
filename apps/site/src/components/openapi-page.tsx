import { createOpenAPIPage } from 'fumadocs-openapi/ui'

/**
 * Renderer for the virtual `api/**` pages.
 *
 * `createOpenAPIPage()` is a client-component factory: it must run in a module
 * that can be imported by the client bundle, not inside a server-only path.
 * Creating it once at module scope is enough — the component holds no state of
 * its own.
 */
export const OpenAPIPage = createOpenAPIPage()
