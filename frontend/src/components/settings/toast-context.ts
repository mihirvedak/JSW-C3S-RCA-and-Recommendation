/** The Settings page's toasts: what `ToastProvider` (ui.tsx) shares, and the hook that shows one. */

import { createContext, useContext } from 'react'

export interface ToastOptions {
  content: string
  tone?: 'neutral' | 'ok' | 'info' | 'warn'
  action?: { text: string; onClick: (meta: { toastId: string }) => void }
  /** Default true; off for a toast with an action the reader may need. */
  autoDismiss?: boolean
}

export interface ToastEntry extends ToastOptions {
  id: string
}

export const ToastContext = createContext<{ show: (t: ToastOptions) => string; dismiss: (id: string) => void } | null>(null)

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast() outside a ToastProvider')
  return ctx
}
