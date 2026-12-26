import { useState } from 'react'
import { AsyncView } from '../_templates.jsx'
import { Card, Button, Badge, ConfirmDialog, useToast } from '../../components/ui.jsx'
import { numCol, imageCol } from '../../components/cells.jsx'
import DataTable from '../../components/DataTable.jsx'
import { useAsyncData } from '../../lib/useAsync.js'
import { getWebGameSwitches, listWebGames, setWebGamesHidden, getWebGameLimits, saveWebGameLimits, listHeldCoins, reviewHeldCoins } from '../../lib/games.js'
import { WEB_GAMES_NOT_INSTALLED, webGamesStatusText } from '../../lib/webGames.js'
import { relativeTime } from '../../lib/format.js'

const LIMITS = [
  { key: 'max_visit_win', label: 'Profit paid back by itself', hint: 'Per visit. Anything above it waits in the list above for you.' },
]

/* The web games that hold the player's coins (lib/webGames.js): coins waiting for a decision, the profit limit, and hide / show per game. */
export default function WebGames() {
  const toast = useToast()
  const switches = useAsyncData(getWebGameSwitches)
  const games = useAsyncData(listWebGames)
  const held = useAsyncData(listHeldCoins)
  const limits = useAsyncData(getWebGameLimits)
  const [form, setForm] = useState(null)
  const [decide, setDecide] = useState(null) // { row, release }
  const [busy, setBusy] = useState(false)
  const v = form || limits.data || {}
  const notInstalled = WEB_GAMES_NOT_INSTALLED.test(String(games.error || ''))

  const run = async (work, done) => {
    setBusy(true)
    try { await work(); toast(done) }
    catch (e) { toast(e.message || 'Could not do that') }
    finally { setBusy(false) }
  }
  const hide = (r, hidden) => run(async () => { await setWebGamesHidden([r.id], hidden); games.reload() }, hidden ? `${r.name} is hidden` : `${r.name} is shown again`)

  return (
    <Card
      title="Web games (coins go into the game)"
      sub="The 20 web games of the fourth game company. A player's coins move into the game when it opens and come back about 2 minutes after it closes. Switch: Application Config > Release controls (needs Games on too). They open in the Android app only."
      className="mb-16"
      action={<Button icon="refresh" onClick={() => { games.reload(); switches.reload(); held.reload(); limits.reload() }}>Refresh</Button>}
    >
      {notInstalled ? (
        <div className="card__body muted" style={{ fontSize: 13 }}>These games need the database update <code>20261226100000_gamevendor_games</code>, which has not been applied yet.</div>
      ) : (
        <>
          <div className="card__body hstack gap-8 wrap" style={{ paddingBottom: 0 }}>
            {switches.data && <Badge tone={switches.data.web && switches.data.games ? 'success' : 'muted'}>{webGamesStatusText(switches.data)}</Badge>}
            {held.data?.length > 0 && <Badge tone="warning">{`${held.data.length} waiting for a decision`}</Badge>}
          </div>

          <div className="card__body" style={{ paddingBottom: 0 }}><strong style={{ fontSize: 13 }}>Coins waiting for a decision</strong></div>
          <AsyncView loading={held.loading} error={held.error} reload={held.reload}>
            <DataTable
              rows={held.data || []}
              searchKeys={['player', 'displayId', 'game']}
              columns={[
                { key: 'when', header: 'When', sortable: true, render: (r) => relativeTime(r.when) },
                { key: 'player', header: 'Player', sortable: true, render: (r) => <span>{r.player} <span className="mono muted">{r.displayId}</span></span> },
                { key: 'game', header: 'Game', sortable: true },
                numCol('brought', 'Went in'), numCol('cameOut', 'Came out'), numCol('paid', 'Already paid'), numCol('held', 'Waiting'),
                { key: 'why', header: 'Why', render: (r) => <span style={{ fontSize: 12 }}>{r.why}</span> },
                // plain buttons, not a row menu: a menu is cut off in a table with one row
                { key: 'decide', header: 'Decide', render: (r) => (
                  <div className="hstack gap-8">
                    <Button size="sm" variant="primary" disabled={busy} onClick={() => setDecide({ row: r, release: true })}>Release</Button>
                    <Button size="sm" disabled={busy} onClick={() => setDecide({ row: r, release: false })}>Dismiss</Button>
                  </div>
                ) },
              ]}
              emptyText="Nothing is waiting."
            />
          </AsyncView>

          <div className="card__body">
            <AsyncView loading={limits.loading} error={limits.error} reload={limits.reload}>
              <div className="form-grid">
                {LIMITS.map((f) => (
                  <div className="field" key={f.key}>
                    <label>{f.label}</label>
                    <input className="input" type="number" min="0" step="1" value={v[f.key] ?? ''} onChange={(e) => setForm({ ...(form || limits.data), [f.key]: e.target.value })} />
                    <span className="hint">{f.hint}</span>
                  </div>
                ))}
              </div>
              <div className="hstack" style={{ marginTop: 14 }}>
                <Button variant="primary" icon={busy ? 'refresh' : 'check'} disabled={busy || !form}
                  onClick={() => run(async () => { await saveWebGameLimits(form); setForm(null); limits.reload() }, 'Limits saved')}>Save limits</Button>
                {form && <Button onClick={() => setForm(null)}>Discard</Button>}
              </div>
            </AsyncView>
          </div>

          <AsyncView loading={games.loading} error={games.error} reload={games.reload}>
            <DataTable
              rows={games.data || []}
              searchKeys={['name', 'slug']}
              filters={[{ label: 'In the app', options: ['Shown', 'Hidden by us', 'Off'], get: (r) => r.inApp }]}
              rowActions={(r) => [r.hidden
                ? { label: 'Show in the app', icon: 'check', onClick: () => hide(r, false) }
                : { label: 'Hide from the app', icon: 'x', onClick: () => hide(r, true) }]}
              columns={[
                imageCol('image', 'Picture'),
                { key: 'name', header: 'Name', sortable: true },
                { key: 'category', header: 'Kind', sortable: true },
                { key: 'inApp', header: 'In the app', sortable: true, render: (r) => <Badge tone={r.inApp === 'Shown' ? 'success' : 'muted'}>{r.inApp}</Badge> },
                numCol('order', 'Order'),
              ]}
              emptyText="No games."
            />
          </AsyncView>
        </>
      )}
      {decide && (
        <ConfirmDialog
          busy={busy}
          danger={!decide.release}
          title={decide.release ? `Release ${decide.row.held.toLocaleString()} coins?` : `Dismiss ${decide.row.held.toLocaleString()} coins?`}
          message={decide.release
            ? `They are added to ${decide.row.player}'s wallet. This cannot be undone.`
            : `${decide.row.player} does not get them. This cannot be undone.`}
          confirmLabel={decide.release ? 'Release' : 'Dismiss'}
          onClose={() => setDecide(null)}
          onConfirm={async () => {
            await run(async () => { await reviewHeldCoins(decide.row.id, decide.release); held.reload() }, decide.release ? 'Coins released' : 'Dismissed')
            setDecide(null)
          }}
        />
      )}
    </Card>
  )
}
