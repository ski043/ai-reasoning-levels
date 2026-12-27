/** On a weak line a file may get lost, and the room needs all of them: every one is asked for up to three times. */
export async function insist<T>(load: () => Promise<T>): Promise<T> {
  for (const pause of [500, 2000]) {
    try {
      return await load();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
  return load();
}

/** The answer to a request, or an error if it is not the file. */
export async function ask(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}
