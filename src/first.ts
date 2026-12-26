// With `safety` on, somebody who has not said when they were born can look around, set up their account and protect themselves. Everything that reaches
// other people waits for the answer. This is a list of what is open, so whatever is added later stays closed until somebody thinks about it.
const OPEN = [
  /^\/(me|logout|sessions|push|e2ee|rooms|blocks|oauth|admin)(\/|$)/, /^\/(messages|users)\/[^/]+\/report$/, /^\/invites\/[^/]+\/join$/,
  /^\/communities\/[^/]+\/(join|leave|accept-rules|my-roles|mls\/\w+|front\/\w+)$/, /^\/channels\/[^/]+\/read$/, /^\/dms\/[^/]+\/mls$/, /^\/papers\/[^/]+\/(want|give)$/,
];
/** Parts of your own account that others see. */
const SEEN = /^\/(me\/(profile|status|image)|oauth\/apps)$/;
export const openToAll = (method: string, path: string) => method === 'GET' || method === 'HEAD' || (OPEN.some((x) => x.test(path)) && !SEEN.test(path));
