/**
 * The app: sign in, load the account's Settings, then the page the address names.
 *
 *   ThemeProvider + ToastContainer (main.tsx)
 *   └─ sign-in gate                 nothing renders without a session
 *      └─ SettingsProvider          the account's Settings document and who may edit it
 *         └─ UnsavedChangesProvider the leave guard, above the pages
 *            └─ DashboardPage | SettingsPage   (?page=settings)
 */

import { useAuth, LoginGate } from './auth/LoginGate'
import { SettingsProvider } from './services/settings/SettingsProvider'
import { UnsavedChangesProvider } from './services/settings/UnsavedChanges'
import { useUrlState } from './services/url-state'
import { DashboardPage } from './components/dashboard/DashboardPage'
import { SettingsPage } from './components/settings/SettingsPage'

function Pages() {
  const { page } = useUrlState()
  return page === 'settings' ? <SettingsPage /> : <DashboardPage />
}

export default function App() {
  // No Sign out in the app: the launchpad's link signs in (a new link replaces the session), and a
  // session the platform rejects returns to the gate by itself (useAuth).
  const { token, exchanging, error, signIn } = useAuth()

  if (!token) {
    return <LoginGate exchanging={exchanging} error={error} onSignIn={signIn} />
  }

  return (
    // Keyed by the session: signing in as another account starts from nothing.
    <SettingsProvider key={token}>
      <UnsavedChangesProvider>
        <Pages />
      </UnsavedChangesProvider>
    </SettingsProvider>
  )
}
