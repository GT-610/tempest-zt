import { createContext, lazy, useContext, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Alert, Button } from '@mui/material'
import { useTranslation } from '../i18n'

const retryKey = 'tempest-zt.console-reload'
const entrySelector = 'script[type="module"][src^="/assets/"]'

// A tab can outlive a deployment. Only check for a new build after a route
// import fails, never while the user is working or on a normal navigation.
export async function recoverPage(signal: AbortSignal, reload = () => window.location.reload()) {
  try {
    const current = document.querySelector(entrySelector)?.getAttribute('src')
    if (!current || sessionStorage.getItem(retryKey)) return

    const response = await fetch('/index.html', { cache: 'no-store', redirect: 'error', signal })
    if (!response.ok) return
    const shell = new DOMParser().parseFromString(await response.text(), 'text/html')
    const next = shell.querySelector(entrySelector)?.getAttribute('src')
    if (!next || current === next || signal.aborted) return

    // Keep the guard through a full reload, including an inconsistent rollout.
    // Only a successful lazy import can make another automatic reload safe.
    if (sessionStorage.getItem(retryKey)) return
    sessionStorage.setItem(retryKey, '1')
    reload()
  } catch {
    // Offline, navigated away, or unable to guard against a reload loop.
    // The manual reload action stays available.
  }
}

// Track input conservatively for the lifetime of this signed-in layout.
// A route change can unmount an editor before its replacement finishes loading.
const AllowReload = createContext(false)

export function PageRecovery({ children }: { children: ReactNode }) {
  const [edited, setEdited] = useState(false)

  // Only the routed content counts. React capture handlers follow the React
  // tree rather than the DOM tree, so edits inside route-owned portals — MUI
  // modals render under document.body — arm the guard, while a theme toggle
  // or a dismissible notice in the drawer cannot.
  const markEdited = () => setEdited((current) => current || true)

  return (
    <AllowReload.Provider value={!edited}>
      <div onInputCapture={markEdited} onChangeCapture={markEdited}>{children}</div>
    </AllowReload.Provider>
  )
}

function PageLoadError() {
  const { t } = useTranslation()
  const allowed = useContext(AllowReload)
  useEffect(() => {
    if (!allowed) return
    const controller = new AbortController()
    void recoverPage(controller.signal)
    return () => controller.abort()
  }, [allowed])

  return (
    <Alert severity="error" action={
      <Button size="small" color="inherit" onClick={() => window.location.reload()}>
        {t('app.reload')}
      </Button>
    }>
      {t('app.pageUnavailable')}
    </Alert>
  )
}

// Handle just the failed import. A render error inside a loaded page is not
// evidence of an upgrade and must not trigger a reload.
export function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  return lazy(async () => {
    let page
    try {
      page = await load()
    } catch {
      return { default: PageLoadError }
    }
    try {
      sessionStorage.removeItem(retryKey)
    } catch {
      // Storage is optional for navigation.
    }
    return page
  })
}
