/** Credentials stay in the fragment: never sent in the initial URL or referrer. */
export function invitationLink(base: string, credential: string) {
  const url = new URL('/', base);
  url.hash = new URLSearchParams({ invite: credential }).toString();
  return url.toString();
}

export function hostEntryLink(base: string, port = 3333) {
  const url = new URL('/', base);
  url.port = String(port);
  return url.toString();
}
