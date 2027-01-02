import { AssistantRuntimeProvider } from '@assistant-ui/react'
import { useCallback, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { ApiStatus } from './api/ApiStatus'
import type { Account } from './auth/AuthGate'
import type { Availability } from './chat/availability'
import { toRemember } from './chat/remember'
import { useChatRuntime } from './chat/useChatRuntime'
import { Avatar } from './components/Avatar'
import { DetailsButton, PrivacyButton, SearchButton } from './components/DockButtons'
import { InstructionsButton, InstructionsPanel } from './components/Instructions'
import { useSideMenu } from './components/menu'
import { useClosePanel, type Panel } from './components/panels'
import { CompareNote } from './components/Compare'
import { MemoryButton, MemoryPanel } from './components/Memory'
import { MenuSection } from './components/MenuSection'
import { ModelPicker } from './components/ModelPicker'
import { ModelChecked, ModelStatus } from './components/ModelStatus'
import { ProjectLine, ProjectsPanel } from './components/Projects'
import { Retention } from './components/Retention'
import { SavedList } from './components/SavedList'
import { SearchPanel } from './components/Search'
import { MenuButton, SideMenu } from './components/SideMenu'
import { ThemeButton } from './components/ThemeButton'
import { Thread } from './components/Thread'
import { ToolMenu } from './components/Tools'
import { BudgetLeft, ConversationUsage } from './components/Usage'
import { Welcome } from './components/Welcome'
import { welcomeHidden } from './components/welcomeChoice'
import { Diagnostics } from './diagnostics/Diagnostics'
import { Version } from './Version'

type Section = 'saved' | 'projects' | 'memory' | 'instructions'

export function App({
  account,
  apiUrl,
  models,
}: {
  account: Account
  apiUrl?: string | null
  /** A model list already in hand, for tests. */
  models?: Availability
}) {
  // The side menu (#302) holds the sections, which open in place (#315).
  const menu = useSideMenu()
  const menuButton = useRef<HTMLButtonElement>(null)
  /** Back to what opened something, or to the menu button if the menu is closed. */
  const returnTo = (opener: RefObject<HTMLButtonElement | null>) =>
    ((menu.open && opener.current) || menuButton.current)?.focus()
  /** On a phone, picking from the menu puts it away. */
  const putAway = () => {
    if (menu.phone) menu.setOpen(false)
  }
  // One section of the menu is open at a time. `opened` starts a fresh one for
  // each new memory draft, or project to show.
  const [section, setSection] = useState<{ name: Section; draft?: string; id?: string | null; opened: number } | null>(
    null,
  )
  const listButton = useRef<HTMLButtonElement>(null)
  const memoryButton = useRef<HTMLButtonElement>(null)
  const projectsButton = useRef<HTMLButtonElement>(null)
  const instructionsButton = useRef<HTMLButtonElement>(null)
  const buttons = {
    saved: listButton,
    projects: projectsButton,
    memory: memoryButton,
    instructions: instructionsButton,
  }
  // The list stays open during a delete from it, so its outcome is always seen.
  const [deleting, setDeleting] = useState<string | null>(null)
  const open = (name: Section, extra?: { draft?: string; id?: string | null }) => {
    if (deleting) return
    setSection((was) => ({ ...extra, name, opened: (was?.opened ?? 0) + 1 }))
  }
  const close = (name: Section) => {
    if (deleting) return
    setSection(null)
    returnTo(buttons[name])
  }
  const toggle = (name: Section) => (section?.name === name ? close(name) : open(name))
  /** Opened from outside the menu, which is opened too if need be. */
  const show = (name: Section, extra: { draft?: string; id?: string | null }) => {
    if (deleting) return
    flushSync(() => {
      menu.reveal()
      open(name, extra)
    })
  }
  const openMemory = (draft = '') => show('memory', { draft })
  // One panel over the message box at a time (#263).
  const [panel, setPanel] = useState<Panel | null>(null)
  const [seen, setSeen] = useState<Partial<Record<Panel, boolean>>>({})
  const { runtime, store, state, api, edit, discard } = useChatRuntime(
    apiUrl,
    account.getAccessToken,
    account.getIdToken,
    models,
    (text) => {
      const words = toRemember(text)
      if (words) openMemory(words)
    },
  )
  // Shown after sign-in until the user asks not to see it (#167).
  const [welcome, setWelcome] = useState(() => !welcomeHidden())
  const aboutButton = useRef<HTMLButtonElement>(null)
  const closeWelcome = () => {
    setWelcome(false)
    returnTo(aboutButton)
  }
  const press = (which: Panel) => {
    setPanel((was) => (was === which ? null : which))
    setSeen((was) => ({ ...was, [which]: true }))
  }
  useClosePanel(
    panel !== null,
    useCallback(() => setPanel(null), []),
  )
  /** A chat was started or opened from a section, which closes. */
  const toChat = () => {
    flushSync(() => {
      setSection(null)
      putAway()
    })
    // The messages, not the message box, which would raise a phone's keyboard.
    document.querySelector<HTMLElement>('[role="log"]')?.focus()
  }
  const newChat = () => {
    store.newChat()
    if (menu.phone) {
      menu.setOpen(false)
      menuButton.current?.focus()
    }
  }
  const covered = menu.phone && menu.open

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {!covered && (
        <a className="skip-link" href="#composer-input">
          Skip to message input
        </a>
      )}
      <div className="app">
        <header
          className="header"
          // A tap beside the menu closes it, here too.
          onClick={(event) => {
            if (covered && !menuButton.current?.contains(event.target as Node)) menu.setOpen(false)
          }}
        >
          <MenuButton ref={menuButton} open={menu.open} onClick={() => menu.setOpen(!menu.open)} />
          <h1 className="brand">ConceptChat</h1>
        </header>
        <div className={menu.open ? 'body body-with-menu' : 'body'}>
          <SideMenu
            open={menu.open}
            phone={menu.phone}
            onDismiss={() => {
              menu.setOpen(false)
              menuButton.current?.focus()
            }}
          >
            <button type="button" className="button" disabled={state.busy !== null} onClick={newChat}>
              New chat
            </button>
            <MenuSection
              open={section?.name === 'saved'}
              onClose={() => close('saved')}
              button={
                <button
                  type="button"
                  className="button menu-opener"
                  ref={listButton}
                  aria-expanded={section?.name === 'saved'}
                  disabled={deleting !== null}
                  onClick={() => toggle('saved')}
                >
                  Saved conversations
                </button>
              }
            >
              <SavedList
                api={api}
                store={store}
                state={state}
                deleting={deleting}
                setDeleting={setDeleting}
                onOpened={() => {
                  setSection(null)
                  if (menu.phone) {
                    menu.setOpen(false)
                    menuButton.current?.focus()
                  } else returnTo(listButton)
                }}
                onFailed={menu.reveal}
              />
            </MenuSection>
            <MenuSection
              open={section?.name === 'projects'}
              onClose={() => close('projects')}
              button={
                <button
                  type="button"
                  className="button menu-opener"
                  ref={projectsButton}
                  aria-expanded={section?.name === 'projects'}
                  disabled={deleting !== null}
                  onClick={() => toggle('projects')}
                >
                  Projects
                </button>
              }
            >
              <ProjectsPanel
                key={section?.opened}
                api={api}
                store={store}
                state={state}
                initial={section?.id ?? null}
                onChat={toChat}
              />
            </MenuSection>
            {apiUrl && (
              <MenuSection
                open={section?.name === 'memory'}
                onClose={() => close('memory')}
                button={
                  <MemoryButton
                    ref={memoryButton}
                    state={state}
                    expanded={section?.name === 'memory'}
                    onClick={() => toggle('memory')}
                  />
                }
              >
                <MemoryPanel key={section?.opened} store={store} state={state} draft={section?.draft} />
              </MenuSection>
            )}
            {apiUrl && (
              <MenuSection
                open={section?.name === 'instructions'}
                onClose={() => close('instructions')}
                button={
                  <InstructionsButton
                    ref={instructionsButton}
                    state={state}
                    expanded={section?.name === 'instructions'}
                    onClick={() => toggle('instructions')}
                  />
                }
              >
                <InstructionsPanel store={store} state={state} />
              </MenuSection>
            )}
            <div className="menu-foot">
              <button
                type="button"
                className="button"
                ref={aboutButton}
                aria-haspopup="dialog"
                onClick={() => {
                  putAway()
                  setWelcome(true)
                }}
              >
                About ConceptChat
              </button>
              <ThemeButton labelled />
              <div className="account">
                <Avatar name={account.label} src={account.picture} />
                <span className="account-label" title={account.label}>
                  {account.label}
                </span>
              </div>
              <button type="button" className="button" onClick={account.onSignOut}>
                Sign out
              </button>
              <Version />
            </div>
          </SideMenu>
          <div className="content" inert={covered}>
          <main className="main">
            <Thread
              onRemember={apiUrl && state.memories.error !== 'saving_unavailable' ? openMemory : undefined}
              compare={{
                running: state.running,
                onPick: store.pick,
                onRetry: (replyId) => void store.retrySide(replyId),
                onDiscard: discard,
              }}
              controls={
                <>
                  <ModelPicker store={store} state={state} />
                  {/* Tools and web search are off while comparing (#199). */}
                  {!state.compare && (
                    <>
                      <ToolMenu store={store} state={state} />
                      <SearchButton
                        store={store}
                        state={state}
                        open={panel === 'search'}
                        seen={!!seen.search}
                        onPress={() => press('search')}
                      />
                    </>
                  )}
                  <PrivacyButton
                    state={state}
                    open={panel === 'privacy'}
                    seen={!!seen.privacy}
                    onPress={() => press('privacy')}
                  />
                  <DetailsButton open={panel === 'details'} onPress={() => press('details')} />
                </>
              }
              tools={{
                serverName: (id) => state.offer.toolServers?.find((server) => server.id === id)?.name ?? id,
                onDecide: (replyId, callId, decision) => void store.decide(replyId, callId, decision),
              }}
              edits={{ onEdit: edit, onShow: store.showVersion }}
              above={
                <>
                  <ProjectLine state={state} onShow={(id) => show('projects', { id })} />
                  <CompareNote state={state} />
                  <SearchPanel store={store} state={state} open={panel === 'search' && !state.compare} />
                  <Retention store={store} state={state} open={panel === 'privacy'} />
                  <div className={panel === 'details' ? 'panel' : undefined} hidden={panel !== 'details'}>
                    <BudgetLeft budget={state.offer.budget} />
                    <ConversationUsage state={state} />
                    <ModelChecked offer={state.offer} />
                  </div>
                </>
              }
              below={
                <>
                  <ModelStatus offer={state.offer} />
                  {apiUrl && <ApiStatus apiUrl={apiUrl} getAccessToken={account.getAccessToken} />}
                  <Diagnostics />
                </>
              }
            />
          </main>
          </div>
        </div>
      </div>
      {welcome && <Welcome onClose={closeWelcome} />}
    </AssistantRuntimeProvider>
  )
}
