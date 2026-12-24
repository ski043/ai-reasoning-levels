declare module "node:sqlite" {
  export type SQLInputValue =
    | null
    | number
    | bigint
    | string
    | NodeJS.ArrayBufferView;

  export interface StatementResultingChanges {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  }

  export class StatementSync {
    all(...anonymousParameters: SQLInputValue[]): Record<string, unknown>[];
    get(
      ...anonymousParameters: SQLInputValue[]
    ): Record<string, unknown> | undefined;
    run(...anonymousParameters: SQLInputValue[]): StatementResultingChanges;
  }

  export class DatabaseSync {
    constructor(location: string, options?: { open?: boolean; readOnly?: boolean });
    close(): void;
    exec(sql: string): void;
    open(): void;
    prepare(sql: string): StatementSync;
  }
}
