"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Booking, Night, nightsBetween, plusDays, refund, room, utcDate } from "./stay"
import { Icon } from "./icons"

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100)
const pretty = (
  day: string,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" },
) => new Date(day + "T00:00:00Z").toLocaleDateString("en-US", { ...options, timeZone: "UTC" })
const monthOf = (date: string) => date.slice(0, 7) + "-01"
function nextMonth(month: string, step: number) {
  const first = new Date(month)
  first.setUTCMonth(first.getUTCMonth() + step)
  return utcDate(+first)
}
const titles: Record<Booking["status"], string> = {
  confirmed: "Stay confirmed",
  held: "Room on hold",
  cancelled: "Stay cancelled",
  waiting: "On the waiting list",
  expired: "Hold expired",
}
const storageKey = "starlight:reservations"
function readIds(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(storageKey) ?? "[]")
    if (Array.isArray(ids)) return ids.filter((x) => typeof x === "string")
  } catch {}
  return []
}
async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await res.json()
  if (!res.ok) throw new Error(result.error || "Could not complete the request.")
  return result
}
type Mode = "new" | "change" | "stays" | "detail" | "cancel"

export function BookingDesk({ close, ids }: { close: () => void; ids: { current: string[] } }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<Mode>("new")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [name, setName] = useState("")
  const [lookup, setLookup] = useState("")
  const [records, setRecords] = useState<Booking[]>([])
  const [selected, setSelected] = useState<Booking | null>(null)
  const [now, setNow] = useState(Date.now)
  const today = utcDate(now)
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(plusDays(today, 1))
  const [month, setMonth] = useState(monthOf(today))
  const [days, setDays] = useState<Map<string, boolean>>(new Map())
  const [refresh, setRefresh] = useState(0)
  const [copied, setCopied] = useState(false)
  const [fetching, setFetching] = useState(false)
  const form = mode === "new" || mode === "change"
  const change = mode === "change"
  const nights = nightsBetween(start, end)
  const valid = Boolean(start && end && start >= today && end > start && nights <= 30 && end.length === 10)
  const cost = valid ? nights * room.pricePerNight : 0
  const available = (date: string) =>
    change && selected && date >= selected.checkIn && date < selected.checkOut ? true : days.get(date)
  const requested = valid ? Array.from({ length: nights }, (_, i) => available(plusDays(start, i))) : []
  const checked = valid && !requested.includes(undefined)
  const taken = checked && requested.includes(false)
  const expires = selected?.holdExpiresAt
  const seconds = expires ? Math.max(0, Math.ceil((Date.parse(expires) - now) / 1000)) : 0
  const timeLeft =
    String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0")
  const saving =
    selected?.status === "confirmed" ? refund(selected.totalPrice, nightsBetween(today, selected.checkIn)) : 0

  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    ids.current = Array.from(new Set([...ids.current, ...readIds()]))
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => {
      el.close()
      clearInterval(timer)
    }
  }, [ids])
  useEffect(() => {
    content.current?.scrollTo(0, 0)
  }, [mode, selected?.id])
  useEffect(() => {
    if (!form) return
    let alive = true
    const next = nextMonth(month, 1)
    setDays(new Map())
    async function read() {
      const get = (from: string, to: string) =>
        api<{ nights: Night[] }>("availability?from=" + from + "&to=" + to)
      try {
        const batch = [get(month, next)]
        if (valid && (start < month || end > next)) batch.push(get(start, end))
        const results = await Promise.all(batch)
        if (alive) {
          setDays(new Map(results.flatMap((x) => x.nights).map((n) => [n.date, n.available])))
          setNotice("")
        }
      } catch {
        if (alive) setNotice("Availability is temporarily unavailable. Retrying…")
      }
    }
    read()
    const timer = setInterval(read, 4000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [form, valid, start, end, month, refresh])
  const reload = useCallback(async (id: string) => api<Booking>("bookings/" + encodeURIComponent(id)), [])
  useEffect(() => {
    if (mode !== "stays" || busy) return
    let alive = true
    setFetching(true)
    const read = async () => {
      const all = await Promise.allSettled(ids.current.map(reload))
      if (alive) {
        setRecords(all.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])))
        setFetching(false)
      }
    }
    read()
    const timer = setInterval(read, 4000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [mode, busy, ids, reload])
  useEffect(() => {
    if (
      !selected ||
      form ||
      mode === "stays" ||
      busy ||
      selected.status === "cancelled" ||
      selected.status === "expired"
    )
      return
    let alive = true
    const read = () =>
      reload(selected.id)
        .then((b) => {
          if (alive) {
            setSelected(b)
            setNotice("")
            if (b.status !== selected.status) setMode("detail")
          }
        })
        .catch(() => {
          if (alive) setNotice("Unable to sync this stay. Retrying…")
        })
    const timer = setInterval(read, 3000)
    const deadline = expires
      ? setTimeout(read, Math.max(0, Date.parse(expires) - Date.now() + 60))
      : undefined
    return () => {
      alive = false
      clearInterval(timer)
      clearTimeout(deadline)
    }
  }, [mode, selected?.id, selected?.status, expires, busy, form, reload])

  function navigate(next: Mode) {
    setError("")
    setNotice("")
    setCopied(false)
    setMode(next)
    if (next === "new") {
      setStart(today)
      setEnd(plusDays(today, 1))
      setMonth(monthOf(today))
      setName("")
      setSelected(null)
    }
    if (next === "change" && selected) {
      setStart(selected.checkIn)
      setEnd(selected.checkOut)
      setName(selected.guestName)
      setMonth(monthOf(selected.checkIn < today ? today : selected.checkIn))
    }
  }
  async function submit(request: () => Promise<Booking>) {
    if (busy) return
    setError("")
    setBusy(true)
    try {
      const b = await request()
      ids.current = Array.from(new Set([b.id, ...ids.current, ...readIds()]))
      try {
        localStorage.setItem(storageKey, JSON.stringify(ids.current))
      } catch {}
      setSelected(b)
      setNow(Date.now())
      setLookup("")
      navigate("detail")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.")
      setRefresh((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }
  function reserve(hold = false) {
    if (!checked || busy || (taken && change)) return
    const range = { checkIn: start, checkOut: end }
    if (change && selected) submit(() => api("bookings/" + selected.id, "PATCH", range))
    else submit(() => api("bookings", "POST", { guestName: name, ...range, hold, waitlist: taken }))
  }
  function pick(date: string) {
    setError("")
    if (!start || end || date <= start) {
      setStart(date)
      setEnd("")
    } else setEnd(date)
  }
  const length = nightsBetween(month, nextMonth(month, 1))
  const daysInMonth = Array.from({ length }, (_, i) => plusDays(month, i))
  const mainLabel = change ? "Save new dates" : taken ? "Join waiting list" : "Book now"
  return (
    <dialog
      ref={dialog}
      className="desk"
      aria-label="Reservations"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current && !busy) close()
      }}
    >
      <div className="sheet" ref={content}>
        <div className="desk-title">
          <div>
            <div className="eyebrow">
              Starlight Suite <span>✦</span> 61
            </div>
            <h2>Reservations</h2>
          </div>
          <button className="circle glass" disabled={busy} aria-label="Close reservations" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <div className="tabs">
          <button disabled={busy} aria-pressed={mode === "new"} onClick={() => navigate("new")}>
            New stay
          </button>
          <button disabled={busy} aria-pressed={mode !== "new"} onClick={() => navigate("stays")}>
            My stays
          </button>
        </div>
        {notice && <p role="status">{notice}</p>}
        {form && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              reserve()
            }}
          >
            {change && <h3>Change your dates</h3>}
            <div className="month">
              <button
                type="button"
                aria-label="Previous month"
                disabled={month <= monthOf(today)}
                onClick={() => setMonth(nextMonth(month, -1))}
              >
                <Icon name="chevron" />
              </button>
              <strong>{pretty(month, { month: "long", year: "numeric" })}</strong>
              <button type="button" aria-label="Next month" onClick={() => setMonth(nextMonth(month, 1))}>
                <Icon name="chevron" />
              </button>
            </div>
            <div className="calendar">
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                <span key={d}>{d}</span>
              ))}
              {daysInMonth.map((date, i) => {
                const free = available(date)
                const taken = free === false
                return (
                  <button
                    type="button"
                    key={date}
                    disabled={date < today}
                    className={[
                      date === start || date === end ? "chosen" : "",
                      date > start && date < end ? "range" : "",
                      taken ? "taken" : free ? "free" : "",
                    ].join(" ")}
                    style={i ? undefined : { gridColumnStart: new Date(date).getUTCDay() + 1 }}
                    aria-label={pretty(date) + (taken ? ", taken" : free ? ", available" : "")}
                    onClick={() => pick(date)}
                  >
                    {i + 1}
                  </button>
                )
              })}
            </div>
            <div className="key">
              <span className="free">Available</span>
              <span className="taken">Taken</span>
              <span>{!end ? "Pick check-out" : "Select dates"}</span>
            </div>
            <div className="dates">
              <label>
                Check-in
                <input
                  type="date"
                  min={today}
                  max="9999-12-30"
                  required
                  value={start}
                  onChange={(e) => {
                    const d = e.target.value
                    setStart(d)
                    setError("")
                    if (d && d.length === 10) {
                      setMonth(monthOf(d))
                      if (end <= d || nightsBetween(d, end) > 30) setEnd(plusDays(d, 1))
                    }
                  }}
                />
              </label>
              <label>
                Check-out
                <input
                  type="date"
                  min={start ? plusDays(start, 1) : today}
                  max={start ? plusDays(start, 30) : undefined}
                  required
                  value={end}
                  onChange={(e) => {
                    const d = e.target.value
                    setEnd(d)
                    setError("")
                    if (d && d.length === 10) setMonth(monthOf(d))
                  }}
                />
              </label>
            </div>
            {!change && (
              <label>
                Guest name
                <input
                  autoComplete="name"
                  placeholder="Full name"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    setError("")
                  }}
                />
              </label>
            )}
            <div className="total">
              <span>
                {money(room.pricePerNight)} × {valid ? nights : 0} {nights === 1 ? "night" : "nights"}
              </span>
              <strong>{money(cost)}</strong>
            </div>
            {start && end && !valid && (
              <p role="alert">Choose a future stay or start today, for 1 to 30 nights.</p>
            )}
            {taken && (
              <p className="warning">
                {change
                  ? "Some of these nights are taken. Select different dates."
                  : "These dates are taken. Join the list to book automatically when all nights are free."}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              {change ? (
                <button type="button" disabled={busy} onClick={() => navigate("detail")}>
                  Go back
                </button>
              ) : (
                !taken && (
                  <button
                    type="button"
                    disabled={!checked || !name.trim() || busy}
                    onClick={() => reserve(true)}
                  >
                    Hold room
                  </button>
                )
              )}
              <button className="primary" disabled={!checked || !name.trim() || busy || (taken && change)}>
                {busy ? "Saving…" : mainLabel}
              </button>
            </div>
            <p className="policy">
              Cancel at least 7 days before check-in for a full refund, 2–6 days before for half, or later for
              no refund. Dates use UTC.
            </p>
          </form>
        )}
        {mode === "stays" && (
          <>
            <h3>Your stays</h3>
            {!records.length && (
              <p>{fetching ? "Checking reservations…" : "No stays saved on this device."}</p>
            )}
            {records.map((b) => (
              <button className="entry" key={b.id} disabled={busy} onClick={() => submit(() => reload(b.id))}>
                <div>
                  <span>{titles[b.status]}</span>
                  <strong>{b.guestName}</strong>
                  {pretty(b.checkIn)} – {pretty(b.checkOut)}
                </div>
                <Icon name="chevron" />
              </button>
            ))}
            <form
              className="find"
              onSubmit={(e) => {
                e.preventDefault()
                submit(() => reload(lookup.trim()))
              }}
            >
              <label>
                Look up a reservation
                <input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="Booking ID" />
              </label>
              <button className="primary" disabled={busy || !lookup.trim()}>
                Find stay
              </button>
            </form>
            {error && <p role="alert">{error}</p>}
          </>
        )}
        {(mode === "detail" || mode === "cancel") && selected && (
          <>
            <div className="ticket">
              <div className="seal">✦</div>
              <h3 aria-live="polite">{mode === "cancel" ? "Cancel your stay?" : titles[selected.status]}</h3>
              <p className="guest">{selected.guestName}</p>
              {selected.status === "held" && (
                <p className="timer">{seconds ? "Time to confirm · " + timeLeft : "Checking hold…"}</p>
              )}
              {selected.status === "waiting" && (
                <p>
                  We'll confirm your stay automatically when all your nights are free. Check here for updates.
                </p>
              )}
              <div className="dates">
                <div>
                  Check-in<strong>{pretty(selected.checkIn)}</strong>
                </div>
                <div>
                  Check-out<strong>{pretty(selected.checkOut)}</strong>
                </div>
              </div>
              <div className="total">
                <span>
                  {nightsBetween(selected.checkIn, selected.checkOut)}{" "}
                  {nightsBetween(selected.checkIn, selected.checkOut) === 1 ? "night" : "nights"} · USD
                </span>
                <strong>{money(selected.totalPrice)}</strong>
              </div>
              {(mode === "cancel" || selected.status === "cancelled") && (
                <div className="total">
                  <span>Refund</span>
                  <strong>{money(mode === "cancel" ? saving : selected.refundAmount)}</strong>
                </div>
              )}
              <div className="reference">
                Booking ID
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(selected.id)
                      setCopied(true)
                    } catch {
                      setNotice("Select the booking ID to copy it manually.")
                    }
                  }}
                >
                  {copied ? "Copied" : "Copy ID"}
                </button>
                <code>{selected.id}</code>
              </div>
            </div>
            {error && <p role="alert">{error}</p>}
            {mode === "cancel" ? (
              <div className="actions">
                <button disabled={busy} onClick={() => navigate("detail")}>
                  Keep stay
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => submit(() => api("bookings/" + selected.id, "DELETE"))}
                >
                  Confirm cancellation
                </button>
              </div>
            ) : (
              <>
                <div className="actions">
                  {selected.status === "confirmed" && (
                    <button className="primary" disabled={busy} onClick={() => navigate("change")}>
                      Change dates
                    </button>
                  )}
                  {selected.status === "held" && (
                    <button
                      className="primary"
                      disabled={busy || seconds === 0}
                      onClick={() => submit(() => api("bookings/" + selected.id + "/confirm", "POST"))}
                    >
                      Confirm booking
                    </button>
                  )}
                  {["cancelled", "expired"].includes(selected.status) && (
                    <button className="primary" onClick={() => navigate("new")}>
                      Plan another stay
                    </button>
                  )}
                </div>
                {["waiting", "held", "confirmed"].includes(selected.status) && (
                  <button className="cancel" disabled={busy} onClick={() => navigate("cancel")}>
                    {selected.status === "waiting"
                      ? "Leave waiting list"
                      : selected.status === "held"
                        ? "Release hold"
                        : "Cancel stay"}
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
    </dialog>
  )
}
