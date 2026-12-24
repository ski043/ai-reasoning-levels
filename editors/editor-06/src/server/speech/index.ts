// Transcripts: takes the wishes of the editors, hears one file after the other and keeps what was found.
//
// Every step is in the database before anybody hears of it, so a server that was killed goes on where it stopped. While
// a file is heard anew, its finished transcript from before stays underneath: it goes when the new one is done, and
// comes back when the new one fails or is stopped.
import { setTimeout as sleep } from 'node:timers/promises';
import type { SpokenWord, SpeechInfo, Transcript, TranscriptNews, TranscriptStatus } from '@shared/speech';
import type { AppContext, SpeechManager } from '../context';
import { transaction } from '../db';
import { HttpError, logError } from '../errors';
import { LANGUAGES } from './languages';
import { findModel, type Model } from './model';
import { SpeechWorker } from './worker';

/** Gives the memory of the model back when nobody has needed it for so long. */
const IDLE = 60_000;
/** How often the same place of a file is tried before the transcript counts as failed. */
const TRIES = 3;
const PAUSE = 1000;

interface Row { id: number; media_id: string; status: TranscriptStatus; language: string | null; /** Seconds of the file that are done. */ heard: number; error: string | null; words: number }
interface Job { row: Row; stop: AbortController }

const COLUMNS = 'id, media_id, status, language, heard, error, (SELECT coalesce(sum(count), 0) FROM transcript_parts WHERE transcript_id = t.id) AS words';

export const createSpeechManager = (ctx: AppContext): SpeechManager => new Speech(ctx);

class Speech implements SpeechManager {
  readonly #sql;
  #started = false;
  #stopping = false;
  #busy = false;
  #job: Job | null = null;
  #worker: SpeechWorker | null = null;
  /** The model the worker has loaded. */
  #loaded: string | null = null;
  #idle: NodeJS.Timeout | undefined;
  /** Failures in a row without any progress. */
  #failures = { id: 0, heard: 0, count: 0 };

  constructor(private readonly ctx: AppContext) {
    const { db, events } = ctx;
    this.#sql = {
      // Newest first: that is the one people see.
      ofMedia: db.prepare(`SELECT ${COLUMNS} FROM transcripts t WHERE media_id = ? ORDER BY id DESC`),
      next: db.prepare(`SELECT ${COLUMNS} FROM transcripts t WHERE status IN ('queued', 'running') AND media_id IN (SELECT id FROM media WHERE deleted_at IS NULL) ORDER BY id LIMIT 1`),
      newest: db.prepare(`SELECT ${COLUMNS} FROM transcripts t WHERE id IN (SELECT max(id) FROM transcripts GROUP BY media_id) AND media_id IN (SELECT id FROM media WHERE deleted_at IS NULL)`),
      parts: db.prepare('SELECT words FROM transcript_parts WHERE transcript_id = ? ORDER BY until'),
      insert: db.prepare("INSERT INTO transcripts (media_id, status, language) VALUES (?, 'queued', ?)"),
      insertPart: db.prepare('INSERT INTO transcript_parts (transcript_id, until, count, words) VALUES (?, ?, ?, ?)'),
      heard: db.prepare('UPDATE transcripts SET heard = ? WHERE id = ?'),
      language: db.prepare('UPDATE transcripts SET language = ? WHERE id = ?'),
      status: db.prepare('UPDATE transcripts SET status = ?, error = ? WHERE id = ?'),
      remove: db.prepare('DELETE FROM transcripts WHERE id = ?'),
    };
    events.on('media-removed', ({ id }) => { if (this.#job?.row.media_id === id) this.#job.stop.abort(); });
    // A deleted file that comes back brings its unfinished work with it.
    events.on('media', () => this.#wake());
  }

  start(): void { this.#started = true; this.#wake(); }

  stop(): void {
    this.#stopping = true;
    clearTimeout(this.#idle);
    this.#job?.stop.abort();
    this.#worker?.kill();
  }

  info(): SpeechInfo {
    const model = findModel();
    return { available: !!model, model: model?.name ?? null, languages: LANGUAGES };
  }

  get(mediaId: string): Transcript | undefined {
    const row = this.#rows(mediaId)[0];
    return row && this.#describe(row);
  }

  list(): TranscriptNews[] {
    return (this.#sql.newest.all() as unknown as Row[]).map((row) => this.#news(row));
  }

  request(mediaId: string, language: string, again: boolean): { transcript: Transcript; started: boolean } {
    const item = this.ctx.media.get(mediaId);
    if (!item) throw new HttpError(404, 'This file does not exist. It may have been deleted.');
    if (!item.hasAudio) throw new HttpError(400, `${item.name} has no sound, so there is nothing to listen to.`);
    const now = this.#rows(mediaId)[0];
    const fits = now && now.status !== 'failed' && (language === 'auto' || now.language === language);
    if (fits && !(again && now.status === 'done')) return { transcript: this.#describe(now), started: false };
    if (!findModel()) throw new HttpError(409, 'Speech recognition is not installed. Run "node scripts/get-speech-model.mjs" in the folder of Rushes, with an internet connection.');
    transaction(this.ctx.db, () => {
      if (now && now.status !== 'done') this.#sql.remove.run(now.id);
      this.#sql.insert.run(mediaId, language === 'auto' ? null : language);
    });
    if (this.#job?.row.id === now?.id) this.#job?.stop.abort();
    this.#tell(mediaId);
    this.#wake();
    return { transcript: this.get(mediaId)!, started: true };
  }

  remove(mediaId: string): boolean {
    const [now, before] = this.#rows(mediaId);
    if (!now) return false;
    this.#sql.remove.run(now.id);
    if (this.#job?.row.id === now.id) this.#job.stop.abort();
    if (before) this.#tell(mediaId); else this.ctx.events.emit('transcript-removed', { mediaId });
    return true;
  }

  // -------------------------------------------------------------- one after the other

  #wake(): void {
    if (this.#busy || !this.#started || this.#stopping) return;
    if (!this.#sql.next.get()) return;
    this.#busy = true;
    clearTimeout(this.#idle);
    this.#work().catch((e) => logError('speech recognition', e)).finally(() => {
      this.#busy = false;
      this.#idle = setTimeout(() => this.#dismiss(), IDLE).unref();
    });
  }

  async #work(): Promise<void> {
    while (!this.#stopping) {
      const row = this.#sql.next.get() as unknown as Row | undefined, model = findModel();
      if (!row || !model) return;
      const job = this.#job = { row, stop: new AbortController() };
      try { await this.#listen(job, model); } catch (e) {
        if (!job.stop.signal.aborted) await this.#stumble(row, e);
      } finally { this.#job = null; }
    }
  }

  /** Hears one file from where it stopped up to its end. */
  async #listen({ row, stop: { signal } }: Job, model: Model): Promise<void> {
    const pcm = await this.ctx.media.ensurePcm(row.media_id);
    signal.throwIfAborted();
    if (row.status !== 'running') { this.#sql.status.run('running', null, row.id); this.#tell(row.media_id); }
    await this.#workerFor(model).run({ model, pcm, from: row.heard, language: row.language }, signal, (m) => {
      if (m.type === 'language') this.#sql.language.run(m.language, row.id);
      else this.#keep(row.id, m.until, m.words);
      this.#tell(row.media_id);
    });
    transaction(this.ctx.db, () => {
      this.#sql.status.run('done', null, row.id);
      for (const old of this.#rows(row.media_id)) if (old.id < row.id) this.#sql.remove.run(old.id);
    });
    this.#tell(row.media_id);
  }

  #keep(id: number, until: number, words: SpokenWord[]): void {
    transaction(this.ctx.db, () => {
      if (words.length) this.#sql.insertPart.run(id, until, words.length, JSON.stringify(words));
      this.#sql.heard.run(until, id);
    });
  }

  /** Tries again after a crash, or gives up when it is always the same place. */
  async #stumble(row: Row, e: unknown): Promise<void> {
    const name = this.ctx.media.getAny(row.media_id)?.name ?? row.media_id;
    logError(`transcript of ${name}`, e);
    const { heard } = this.#rows(row.media_id).find((r) => r.id === row.id) ?? row;
    const same = this.#failures.id === row.id && this.#failures.heard === heard;
    this.#failures = { id: row.id, heard, count: same ? this.#failures.count + 1 : 1 };
    if (this.#failures.count < TRIES && !(e instanceof HttpError)) { await sleep(PAUSE); return; }
    try { this.#giveUp(row, e instanceof HttpError ? e.message : `The speech in ${name} could not be recognised, because the recognition keeps stopping.`); } catch (problem) {
      // With a full disk not even this can be written down.
      logError(`transcript of ${name}`, problem);
      await sleep(PAUSE * 5);
    }
  }

  #giveUp(row: Row, error: string): void {
    const before = this.#rows(row.media_id).find((r) => r.id < row.id);
    transaction(this.ctx.db, () => {
      if (before) this.#sql.remove.run(row.id);
      this.#sql.status.run(before ? 'done' : 'failed', error, before?.id ?? row.id);
    });
    this.#tell(row.media_id);
  }

  #workerFor(model: Model): SpeechWorker {
    if (!this.#worker?.usable || this.#loaded !== model.whisper) {
      this.#dismiss();
      this.#worker = new SpeechWorker();
      this.#loaded = model.whisper;
    }
    return this.#worker!;
  }

  #dismiss(): void { this.#worker?.kill(); this.#worker = null; }

  // -------------------------------------------------------------- what others see

  #rows(mediaId: string): Row[] { return this.#sql.ofMedia.all(mediaId) as unknown as Row[]; }

  #describe(row: Row): Transcript {
    const words = (this.#sql.parts.all(row.id) as { words: string }[]).flatMap((p) => JSON.parse(p.words) as SpokenWord[]);
    return { ...this.#outline(row), words };
  }

  #outline({ media_id, status, language, heard, error }: Row): Omit<Transcript, 'words'> {
    const duration = this.ctx.media.getAny(media_id)?.duration || Infinity;
    const progress = status === 'done' ? 1 : Math.min(0.99, Math.round((heard / duration) * 1000) / 1000);
    return { mediaId: media_id, status, progress, language, error };
  }

  #tell(mediaId: string): void {
    const row = this.#rows(mediaId)[0];
    if (row) this.ctx.events.emit('transcript', this.#news(row));
  }

  #news(row: Row): TranscriptNews { return { ...this.#outline(row), wordCount: row.words }; }
}
