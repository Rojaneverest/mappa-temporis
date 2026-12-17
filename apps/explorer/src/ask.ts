// Asking again before giving up: a host now and then answers with an error page instead of the file, and trains go
// through tunnels. Three more tries, a little further apart each time, then the failure is passed on.
export async function again<T>(job: () => Promise<T>, tries = 4, wait = 400): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await job();
    } catch (err) {
      if (n >= tries) throw err;
      await new Promise((go) => setTimeout(go, wait * 2 ** (n - 1)));
    }
  }
}

/** Fetch, where an error page counts as a failure. */
export const ask = (url: string, init?: RequestInit): Promise<Response> => again(async () => {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r;
});
