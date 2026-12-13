import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { AxiosError } from 'axios'
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import { accessControlProvider } from '@/providers/access-control-provider'
import { authProvider } from '@/providers/auth-provider'
import { dataProvider } from '@/providers/data-provider'
import { Refine } from '@refinedev/core'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth-store'
import { handleServerError } from '@/lib/handle-server-error'
import { DirectionProvider } from './context/direction-provider'
import { FontProvider } from './context/font-provider'
import { ThemeProvider } from './context/theme-provider'
// Generated Routes
import { routeTree } from './routeTree.gen'
// Styles
import './styles/index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        // eslint-disable-next-line no-console
        if (import.meta.env.DEV) console.log({ failureCount, error })

        if (failureCount >= 0 && import.meta.env.DEV) return false
        if (failureCount > 3 && import.meta.env.PROD) return false

        return !(
          error instanceof AxiosError &&
          [401, 403].includes(error.response?.status ?? 0)
        )
      },
      refetchOnWindowFocus: import.meta.env.PROD,
      staleTime: 10 * 1000, // 10s
    },
    mutations: {
      onError: (error) => {
        handleServerError(error)

        if (error instanceof AxiosError) {
          if (error.response?.status === 304) {
            toast.error('Content not modified!')
          }
        }
      },
    },
  },
  queryCache: new QueryCache({
    onError: (error) => {
      if (error instanceof AxiosError) {
        if (error.response?.status === 401) {
          toast.error('Session expired!')
          useAuthStore.getState().auth.reset()
          const redirect = `${router.history.location.href}`
          router.navigate({ to: '/sign-in', search: { redirect } })
        }
        if (error.response?.status === 500) {
          toast.error('Internal Server Error!')
          // Only navigate to error page in production to avoid disrupting HMR in development
          if (import.meta.env.PROD) {
            router.navigate({ to: '/500' })
          }
        }
        if (error.response?.status === 403) {
          // router.navigate("/forbidden", { replace: true });
        }
      }
    },
  }),
})

// Create a new router instance
const router = createRouter({
  routeTree,
  // Served from /admin by the Lucent backend (see admin/vite.config.ts `base`).
  basepath: '/admin',
  context: { queryClient },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
})

// Register the router instance for type safety
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// Render the app
const rootElement = document.getElementById('root')!
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <FontProvider>
            <DirectionProvider>
              <Refine
                authProvider={authProvider}
                accessControlProvider={accessControlProvider}
                dataProvider={dataProvider}
                resources={[
                  { name: 'metrics', list: '/' },
                  { name: 'users', list: '/users', show: '/users/:id' },
                  { name: 'admins', list: '/admins' },
                  { name: 'data', list: '/data' },
                  { name: 'audit-logs', list: '/audit-logs' },
                  {
                    name: 'legal',
                    list: '/content/legal',
                    edit: '/content/legal/:id',
                  },
                  {
                    name: 'safety-tips',
                    list: '/content/safety-tips',
                    create: '/content/safety-tips/new',
                    edit: '/content/safety-tips/:id',
                  },
                  {
                    name: 'qa-chunks',
                    list: '/content/qa-chunks',
                    edit: '/content/qa-chunks/:id',
                  },
                  { name: 'funnel', list: '/metrics/funnel' },
                  { name: 'connectors', list: '/connectors' },
                  { name: 'skills', list: '/skills' },
                  { name: 'dependencies', list: '/dependencies' },
                ]}
                options={{
                  disableTelemetry: true,
                  syncWithLocation: false,
                  warnWhenUnsavedChanges: true,
                }}
              >
                <RouterProvider router={router} />
              </Refine>
            </DirectionProvider>
          </FontProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </StrictMode>
  )
}
