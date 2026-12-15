import {
  Activity,
  Bell,
  Bug,
  Cable,
  Construction,
  Database,
  FileText,
  FileX,
  HelpCircle,
  Lamp,
  ListChecks,
  ListTodo,
  Lock,
  MessagesSquare,
  MessageSquareText,
  Monitor,
  Package,
  Palette,
  Plug,
  ScrollText,
  ServerOff,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCog,
  UserRound,
  UserX,
  Utensils,
  Wrench,
} from 'lucide-react'
import { ClerkLogo } from '@/assets/clerk-logo'
import type { SidebarData } from '../types'

export const sidebarData: SidebarData = {
  user: { name: '', email: '', avatar: '' },
  teams: [{ name: 'Lucent Admin', logo: Lamp, plan: 'Management console' }],
  navGroups: [
    {
      title: 'Overview',
      items: [{ title: 'Dashboard', url: '/', icon: Activity }],
    },
    {
      title: 'Accounts',
      items: [
        { title: 'Users', url: '/users', icon: UserRound },
        { title: 'Administrators', url: '/admins', icon: Shield },
        { title: 'Shares', url: '/shares', icon: Share2 },
        { title: 'Data browser', url: '/data', icon: Database },
      ],
    },
    {
      title: 'Content',
      items: [
        {
          title: 'Legal documents',
          url: '/content/legal',
          icon: FileText,
        },
        { title: 'Safety tips', url: '/content/safety-tips', icon: Utensils },
        {
          title: 'QA corpus',
          url: '/content/qa-chunks',
          icon: MessageSquareText,
        },
      ],
    },
    {
      title: 'Metrics & audit',
      items: [
        { title: 'Product funnel', url: '/metrics/funnel', icon: TrendingUp },
        { title: 'Audit logs', url: '/audit-logs', icon: ScrollText },
      ],
    },
    {
      title: 'Operations',
      items: [
        { title: 'Connectors', url: '/connectors', icon: Plug },
        { title: 'Skills', url: '/skills', icon: Sparkles },
        { title: 'Dependencies', url: '/dependencies', icon: Cable },
        { title: 'Notifications', url: '/notifications', icon: Bell },
        // Served by the backend on the same origin, outside the SPA router.
        // bull-board cannot send `Authorization`, so the access token travels
        // in the URL once and is swapped for a path-scoped HttpOnly cookie.
        {
          title: 'Queues',
          external: '/admin/queues',
          externalAuth: 'accessToken',
          icon: ListChecks,
        },
      ],
    },
    {
      title: 'Template',
      items: [
        { title: 'Tasks', url: '/tasks', icon: ListTodo },
        { title: 'Apps', url: '/apps', icon: Package },
        { title: 'Chats', url: '/chats', icon: MessagesSquare },
        {
          title: 'Secured by Clerk',
          icon: ClerkLogo,
          items: [
            { title: 'Sign In', url: '/clerk/sign-in' },
            { title: 'Sign Up', url: '/clerk/sign-up' },
            { title: 'User Management', url: '/clerk/user-management' },
          ],
        },
        { title: 'Help Center', url: '/help-center', icon: HelpCircle },
      ],
    },
    {
      title: 'Template · Forms',
      items: [
        {
          title: 'Auth',
          icon: ShieldCheck,
          items: [
            { title: 'Sign In', url: '/sign-in' },
            { title: 'Sign In (2 Col)', url: '/sign-in-2' },
            { title: 'Sign Up', url: '/sign-up' },
            { title: 'Forgot Password', url: '/forgot-password' },
            { title: 'OTP', url: '/otp' },
          ],
        },
        {
          title: 'Settings',
          icon: Settings,
          items: [
            { title: 'Profile', url: '/settings', icon: UserCog },
            { title: 'Account', url: '/settings/account', icon: Wrench },
            { title: 'Appearance', url: '/settings/appearance', icon: Palette },
            {
              title: 'Notifications',
              url: '/settings/notifications',
              icon: Bell,
            },
            { title: 'Display', url: '/settings/display', icon: Monitor },
          ],
        },
        {
          title: 'Errors',
          icon: Bug,
          items: [
            { title: 'Unauthorized', url: '/401', icon: Lock },
            { title: 'Forbidden', url: '/403', icon: UserX },
            { title: 'Not Found', url: '/404', icon: FileX },
            {
              title: 'Internal Server Error',
              url: '/500',
              icon: ServerOff,
            },
            { title: 'Maintenance Error', url: '/503', icon: Construction },
          ],
        },
      ],
    },
  ],
}
