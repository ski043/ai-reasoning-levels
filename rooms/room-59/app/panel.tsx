import { useEffect, useState } from 'react'
import { Booking, date, day, nights, room } from './hotel'
const usd = (n: number) => '$' + (n / 100).toLocaleString('en-US')
async function api(path: string, method = 'GET', body?: unknown) {
  const r = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await r.json()
  if (!r.ok) throw Error(data.error)
  return data
}
export default function BookingPanel({ close }: { close: () => void }) {
  const [a, start] = useState(date(Date.now() + day)),
    [b, end] = useState(date(Date.now() + day * 3))
  const [guestName, name] = useState(''),
    [list, setList] = useState<Booking[]>([]),
    [edit, setEdit] = useState(''),
    [manage, tab] = useState(false)
  const [busy, save] = useState(false),
    [err, error] = useState(''),
    [occupied, setOccupied] = useState<string[] | null>(null),
    [revision, refresh] = useState(0)
  const n = nights(a, b),
    valid = n > 0 && n <= 30 && a >= date(Date.now())
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', esc)
    const timer = setInterval(() => refresh((v) => v + 1), 4000)
    return () => {
      window.removeEventListener('keydown', esc)
      clearInterval(timer)
    }
  }, [close])
  useEffect(() => {
    let active = true
    api('bookings')
      .then(({ bookings }) => {
        if (active) setList(bookings.reverse())
      })
      .catch((e) => error(e.message))
    if (valid)
      api('availability?from=' + a + '&to=' + b)
        .then(({ nights }) => {
          if (active)
            setOccupied(
              nights
                .filter((v: { available: boolean }) => !v.available)
                .map((v: { date: string }) => v.date),
            )
        })
        .catch((e) => error(e.message))
    return () => {
      active = false
    }
  }, [a, b, revision, valid])
  const old = list.find((s) => s.id === edit)
  const taken = occupied?.filter(
    (d) => !old || d < old.checkIn || d >= old.checkOut,
  )
  function change(show: boolean) {
    tab(show)
    error('')
    setEdit('')
  }
  async function send(method: string, id = '', extra?: object) {
    save(true)
    error('')
    try {
      const result: Booking = await api(
        'bookings' + (id ? '/' + id : ''),
        method,
        extra ? { checkIn: a, checkOut: b, ...extra } : undefined,
      )
      setList((l) => [result, ...l.filter((s) => s.id !== result.id)])
      change(true)
    } catch (e) {
      error((e as Error).message)
    } finally {
      save(false)
      refresh((v) => v + 1)
    }
  }
  return (
    <div
      className="veil"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <aside role="dialog" aria-label="Reservations">
        <button className="close" onClick={close} aria-label="Close">
          ×
        </button>
        <small>ROOM 59 · RESERVATIONS</small>
        <h2>The Koi Suite</h2>
        <nav>
          <button
            className={!manage ? 'active' : ''}
            onClick={() => change(false)}
          >
            Plan a stay
          </button>
          <button
            className={manage ? 'active' : ''}
            onClick={() => change(true)}
          >
            Manage stays
          </button>
        </nav>
        {err && <p role="alert">{err}</p>}
        {manage ? (
          <>
            {!list.length && <p>No stays yet.</p>}
            {list.map((s) => (
              <article key={s.id}>
                <small>{s.status.toUpperCase()}</small>
                <h3>{s.guestName}</h3>
                {s.checkIn} → {s.checkOut} · {usd(s.totalPrice)}
                {s.holdExpiresAt && (
                  <p>
                    Hold until {new Date(s.holdExpiresAt).toLocaleTimeString()}{' '}
                    local time
                  </p>
                )}
                {s.status === 'cancelled' && (
                  <p>Refund {usd(s.refundAmount)}</p>
                )}
                <div className="row">
                  {s.status === 'held' && (
                    <button
                      disabled={busy}
                      onClick={() => send('POST', s.id + '/confirm')}
                    >
                      Confirm
                    </button>
                  )}
                  {s.status === 'confirmed' && (
                    <button
                      onClick={() => {
                        change(false)
                        setEdit(s.id)
                        start(s.checkIn)
                        end(s.checkOut)
                        setOccupied(null)
                      }}
                    >
                      Change dates
                    </button>
                  )}
                  {['waiting', 'confirmed', 'held'].includes(s.status) && (
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (confirm('Cancel the stay for ' + s.guestName + '?'))
                          send('DELETE', s.id)
                      }}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </article>
            ))}
          </>
        ) : (
          <>
            {old ? (
              <h3>Change dates for {old.guestName}</h3>
            ) : (
              <label>
                Guest name
                <input
                  value={guestName}
                  placeholder="Full name"
                  onChange={(e) => name(e.target.value)}
                />
              </label>
            )}
            <div className="row">
              <label>
                Check-in
                <input
                  type="date"
                  value={a}
                  min={date(Date.now())}
                  onChange={(e) => {
                    const v = e.target.value
                    start(v)
                    if (v && v >= b) end(date(Date.parse(v) + day))
                    setOccupied(null)
                  }}
                />
              </label>
              <label>
                Check-out
                <input
                  type="date"
                  value={b}
                  min={a}
                  onChange={(e) => {
                    end(e.target.value)
                    setOccupied(null)
                  }}
                />
              </label>
            </div>
            <p>
              {!valid
                ? 'Choose 1–30 nights starting today or later.'
                : !taken
                  ? 'Checking availability…'
                  : taken.length
                    ? 'Unavailable nights · ' + taken.join(', ')
                    : '✓ Available for your dates'}
            </p>
            {valid && (
              <h3>
                {usd(room.pricePerNight)} × {n} night{n !== 1 ? 's' : ''}{' '}
                <strong>{usd(n * room.pricePerNight)}</strong>
              </h3>
            )}
            <fieldset
              disabled={busy || !valid || !taken || (!old && !guestName.trim())}
            >
              {edit ? (
                <button
                  disabled={!!taken?.length}
                  onClick={() => send('PATCH', edit, {})}
                >
                  Save changes
                </button>
              ) : taken?.length ? (
                <button
                  onClick={() =>
                    send('POST', '', { guestName, waitlist: true })
                  }
                >
                  Join waiting list
                </button>
              ) : (
                <>
                  <button onClick={() => send('POST', '', { guestName })}>
                    Book now
                  </button>
                  <button
                    onClick={() => send('POST', '', { guestName, hold: true })}
                  >
                    Hold dates
                  </button>
                </>
              )}
            </fieldset>
            <p>
              Waiting list stays confirm automatically when all nights become
              available.
            </p>
            <p>
              Cancel 7+ days before arrival for a full refund, or 2–6 days
              before for half. No refund within 2 days.
            </p>
          </>
        )}
      </aside>
    </div>
  )
}
