const RINGS = 14;

/** What the guest sees while the room is being fetched and prepared, and before they are let in. */
export function Title({ progress, phase, onEnter }: { progress: number; phase: "loading" | "outside" | "gliding" | "inside"; onEnter: () => void }) {
  return (
    <div className="title" data-phase={phase} aria-hidden={phase === "gliding" || phase === "inside"}>
      {/* The great lens from the front. Ring by ring it lights up until everything is ready. */}
      <svg className="rings" viewBox="-100 -100 200 200" aria-hidden="true">
        <circle r="5" style={{ opacity: 0.35 + 0.65 * progress }} className="wick" />
        {Array.from({ length: RINGS }, (_, i) => (
          // The rings never change places, so their number will do as a key.
          <circle key={i} r={11 + i * 6.6 - i * i * 0.06} style={{ opacity: progress * RINGS >= i + 0.5 ? 0.85 - i * 0.045 : 0.09 }} />
        ))}
      </svg>
      <div className="words">
        <h1>The Drowned Light</h1>
        <p>Vesper Rock. Lit 1871, sunk 1911, still burning.</p>
        {phase === "loading" ? (
          <p className="progress" role="status">{progress < 0.6 ? "Trimming the lamp" : "Opening the hatch"}</p>
        ) : (
          <button type="button" onClick={onEnter} tabIndex={phase === "outside" ? 0 : -1}>Come in</button>
        )}
      </div>
    </div>
  );
}
