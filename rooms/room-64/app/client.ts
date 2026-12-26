export class DeskError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}
export async function api<T>(url: string, params: RequestInit = {}): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...params });
  const data = await res.json();
  if (!res.ok) throw new DeskError(res.status, data.error || "Could not complete that request.");
  return data;
}
export const body = (fields: object) => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(fields),
});

const key = "tsukimi-suite-64";
let remembered: string[] = [];
export function saved() {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) || "[]");
    if (Array.isArray(parsed))
      remembered = [...new Set([...remembered, ...parsed.filter((id) => typeof id === "string")])];
  } catch {
    /* Storage may be blocked in an embedded hotel page. */
  }
  return remembered;
}
export function remember(id: string) {
  remembered = [id, ...saved().filter((item) => item !== id)];
  try {
    window.localStorage.setItem(key, JSON.stringify(remembered));
  } catch {}
  return remembered;
}
