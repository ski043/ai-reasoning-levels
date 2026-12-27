// The installed @types/node (20) does not describe node:sqlite yet. This is the part that we use.
// Delete this file once @types/node is 22.5 or newer.
declare module "node:sqlite" {
  type SqlValue = null | number | bigint | string | Uint8Array;

  export class StatementSync {
    run(...parameters: SqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    get(...parameters: SqlValue[]): unknown;
    all(...parameters: SqlValue[]): unknown[];
  }

  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
