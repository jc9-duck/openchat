// The icons in the message box (#263). Each opens one short panel above it, so
// that nothing but a problem is written under the box.
import { canSearch, searchOn, type ChatStore, type Snapshot } from '../chat/store'
import { SEARCH_ID } from '../chat/tools'
import { saveAttention } from './panels'

/**
 * The first press turns web search on and shows what that means. Later presses
 * only open the panel, where the switch is. Shown only where search is offered.
 */
export function SearchButton({
  store,
  state,
  open,
  seen,
  onPress,
}: {
  store: ChatStore
  state: Snapshot
  open: boolean
  /** The panel has been shown in this tab. */
  seen: boolean
  onPress: () => void
}) {
  if (!canSearch(state)) return null
  const on = searchOn(state)
  const label = on ? 'Web search is on. Details' : 'Web search is off. Details'
  return (
    <button
      type="button"
      className={on ? 'icon-button icon-button-amber pulse' : 'icon-button'}
      aria-expanded={open}
      aria-label={label}
      title={on ? 'Web search is on' : 'Web search'}
      onClick={() => {
        if (!on && !seen) store.toggleTool(SEARCH_ID)
        onPress()
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" />
      </svg>
      {on && <span>Search</span>}
    </button>
  )
}

/**
 * Only opens and closes the privacy panel: the switch there is what changes
 * Zero Data Retention (#336). Lit with a filled shield and "ZDR" while on, amber
 * and "Saved" while off; a dot says there is something to read.
 */
export function PrivacyButton({
  state,
  open,
  seen,
  onPress,
}: {
  state: Snapshot
  open: boolean
  seen: boolean
  onPress: () => void
}) {
  const on = state.retention === 'on'
  const off = state.retention === 'off'
  const attention = saveAttention(state)
  const words = on ? 'Zero Data Retention is on' : 'Zero Data Retention is off'
  const shown = on ? 'ZDR' : off && !attention ? 'Saved' : ''
  const className = ['icon-button', on && 'icon-button-private', off && 'icon-button-amber', (off || attention) && 'pulse']
    .filter(Boolean)
    .join(' ')
  return (
    <button
      type="button"
      className={className}
      aria-expanded={open}
      // The word on the button is part of its name, so that saying it works (#39).
      aria-label={`Privacy: ${shown && `${shown}. `}${words}. Details`}
      title={words}
      onClick={onPress}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3l8 3v6c0 4.6-3.3 8-8 9-4.7-1-8-4.4-8-9V6z" />
      </svg>
      {shown && <span>{shown}</span>}
      {(attention || !seen) && <span className="icon-dot" aria-hidden="true" />}
    </button>
  )
}

/** Budget, cost and when the models were checked. */
export function DetailsButton({ open, onPress }: { open: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-expanded={open}
      aria-label="Chat details: cost and models"
      title="Chat details"
      onClick={onPress}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 7.5v.5" />
      </svg>
    </button>
  )
}
