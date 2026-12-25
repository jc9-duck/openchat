import model from '../../../../config/model.json'

/** The server chooses the model; this only names it. */
export function ModelDisplay() {
  return (
    <p className="model">
      <span className="model-label">Model</span> {model.name}
    </p>
  )
}
