import type { JSX } from 'preact'
import type { SpendView } from './model.ts'

/** Cost, tokens and dispatches on one line; with rows, the tokens open the breakdown on hover or focus. */
export function Spend(props: { view: SpendView; tip: 'below' | 'above' }): JSX.Element {
  const v = props.view
  if (v.cost === null) return <span class="spend">{v.dispatches}</span>
  return (
    <span class="spend">
      <b>{v.cost}</b>
      <span class="spend-tokens" tabIndex={0}>
        {v.tokens}
        {v.rows.length > 0 && (
          <table class={`spend-tip ${props.tip}`}>
            <thead>
              <tr>
                <th>Spent by</th>
                <th>Dispatches</th>
                <th>Tokens</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {v.rows.map((r) => (
                <tr key={r.model}>
                  <th>{r.model}</th>
                  <td>{r.dispatches}</td>
                  <td>{r.tokens}</td>
                  <td>{r.cost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </span>
      <span>{v.dispatches}</span>
    </span>
  )
}
