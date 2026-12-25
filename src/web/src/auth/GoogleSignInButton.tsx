import { GoogleG } from './GoogleG'
import './google-button.css'

/** Custom button following Google's "Sign in with Google" branding guidelines. */
export function GoogleSignInButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="google-button" onClick={onClick}>
      <GoogleG />
      Sign in with Google
    </button>
  )
}
