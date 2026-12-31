import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Suspense } from 'react'
import { createPortal } from 'react-dom'
import { fireEvent, render } from '@testing-library/react'
import { useTestDOM } from '../test/dom'
import { LanguageProvider } from '../i18n'
import { lazyPage, PageRecovery, recoverPage } from './lazyPage'

useTestDOM()

const oldShell = '<script type="module" src="/assets/index-old.js"></script>'
const newShell = '<script type="module" src="/assets/index-new.js"></script>'

beforeEach(() => {
  const entry = document.createElement('script')
  entry.type = 'application/json'
  entry.src = '/assets/index-old.js'
  document.head.append(entry)
  entry.type = 'module'
  localStorage.setItem('tempest-zt.language', 'zh-CN')
})

afterEach(() => {
  vi.restoreAllMocks()
  document.head.innerHTML = ''
  sessionStorage.clear()
  localStorage.clear()
})

describe('console upgrades', () => {
  test('reloads once for a changed entry, even with concurrent failures', async () => {
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(newShell))
      .mockResolvedValueOnce(new Response(newShell))
    const reload = vi.fn(() => {})
    const { signal } = new AbortController()
    await Promise.all([recoverPage(signal, reload), recoverPage(signal, reload)])
    await recoverPage(signal, reload)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('/index.html', { cache: 'no-store', redirect: 'error', signal })
  })

  test('never reloads on an unchanged, invalid, or unavailable shell', async () => {
    const request = vi.spyOn(globalThis, 'fetch')
    const reload = vi.fn(() => {})
    const { signal } = new AbortController()
    for (const response of [new Response(oldShell), new Response('offline'), new Response(newShell, { status: 503 })]) {
      request.mockResolvedValueOnce(response)
      await recoverPage(signal, reload)
    }
    request.mockRejectedValueOnce(new Error('offline'))
    await recoverPage(signal, reload)
    expect(reload).not.toHaveBeenCalled()
    expect(request).toHaveBeenCalledTimes(4)
  })

  test('leaving while the new build is being checked cancels recovery', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(newShell))
    const reload = vi.fn(() => {})
    const controller = new AbortController()
    const pending = recoverPage(controller.signal, reload)
    controller.abort()
    await pending
    expect(reload).not.toHaveBeenCalled()
  })

  test('after editing, a failed route keeps manual recovery without checking for updates', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(newShell))
    const Failed = lazyPage(() => Promise.reject(new Error('missing module')))
    const view = (failed = false) => (
      <LanguageProvider>
        <PageRecovery>
          <Suspense fallback={null}>{failed ? <Failed /> : <input />}</Suspense>
        </PageRecovery>
      </LanguageProvider>
    )
    const page = render(view())
    fireEvent.input(page.getByRole('textbox'), { target: { value: 'draft' } })
    page.rerender(view(true))
    expect(await page.findByRole('button', { name: '刷新页面' })).toBeTruthy()
    expect(request).not.toHaveBeenCalled()
  })

  test('an edit inside a route-owned portal arms the manual-only path', async () => {
    // MUI modals portal their content to document.body, outside this wrapper
    // in the DOM tree. React capture handlers still see the edit because they
    // follow the React tree.
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(newShell))
    const Failed = lazyPage(() => Promise.reject(new Error('missing module')))
    const RoutedModal = () => createPortal(<input aria-label="portaled draft" />, document.body)
    const view = (failed = false) => (
      <LanguageProvider>
        <PageRecovery>
          <Suspense fallback={null}>{failed ? <Failed /> : <RoutedModal />}</Suspense>
        </PageRecovery>
      </LanguageProvider>
    )
    const page = render(view())
    fireEvent.input(page.getByLabelText('portaled draft'), { target: { value: 'draft' } })
    page.rerender(view(true))
    expect(await page.findByRole('button', { name: '刷新页面' })).toBeTruthy()
    expect(request).not.toHaveBeenCalled()
  })

  test('a control outside the routed content cannot disable recovery', async () => {
    // The drawer holds a theme switch and the dismissible notice. Toggling
    // either must not look like an unsaved draft.
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(oldShell))
    const Failed = lazyPage(() => Promise.reject(new Error('missing module')))
    const page = render(
      <LanguageProvider>
        <input aria-label="drawer control" />
        <PageRecovery>
          <Suspense fallback={null}><Failed /></Suspense>
        </PageRecovery>
      </LanguageProvider>,
    )
    fireEvent.change(page.getByLabelText('drawer control'), { target: { value: 'dark' } })
    expect(await page.findByRole('button', { name: '刷新页面' })).toBeTruthy()
    expect(request).toHaveBeenCalledTimes(1)
  })

  test('loading a page successfully resets the guard without fetching HTML', async () => {
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(newShell))
      .mockResolvedValueOnce(new Response(newShell))
    const reload = vi.fn(() => {})
    const { signal } = new AbortController()
    await recoverPage(signal, reload)
    const Loaded = lazyPage(async () => ({ default: () => <div>ready</div> }))
    const page = render(<Suspense fallback={null}><Loaded /></Suspense>)
    expect(await page.findByText('ready')).toBeTruthy()
    expect(request).toHaveBeenCalledTimes(1)
    await recoverPage(signal, reload)
    expect(reload).toHaveBeenCalledTimes(2)
  })
})
