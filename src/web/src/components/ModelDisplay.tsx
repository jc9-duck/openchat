import { DEMO_MODEL_NAME } from '../demo/fixtures'

/** A single model is shown; selection stays hidden until a second is approved. */
export function ModelDisplay() {
  return (
    <p className="model">
      <span className="model-label">Model</span> {DEMO_MODEL_NAME}{' '}
      <span className="model-status">(planned, not connected)</span>
    </p>
  )
}
