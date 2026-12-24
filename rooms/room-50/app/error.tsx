"use client";

/** The last resort. The bookings are safe on the server, only this page has to start again. */
export default function Trouble() {
  return (
    <main className="hotel still">
      <section className="sorry dark" role="alertdialog" aria-label="Something broke">
        <p>Something broke, and it was not you. Your bookings are safe.</p>
        <button type="button" onClick={() => location.reload()}>
          Start again
        </button>
      </section>
    </main>
  );
}
