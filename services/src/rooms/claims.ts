/**
 * The token's `cognito:groups`. API Gateway's JWT authorizer passes array claims as a bracketed, space-separated
 * string ("[creators admins]"), other emulators may pass JSON text ('["creators"]'), and a decoded token has a real
 * array; stripping brackets and quotes handles all three.
 */
function groupsOf(claims: Record<string, unknown>): string[] {
  const raw = claims["cognito:groups"];
  return Array.isArray(raw)
    ? raw.map(String)
    : typeof raw === "string" ? raw.replace(/[[\]"]/g, "").split(/[\s,]+/).filter(Boolean) : [];
}

/** In the app-level group that may create rooms (granted with `npm run grant -- <username> creators`). */
export const isCreator = (claims: Record<string, unknown>) => groupsOf(claims).includes("creators");

/** In the app-level group that curates the global skill library (granted with `npm run grant -- <username> admins`). */
export const isAdmin = (claims: Record<string, unknown>) => groupsOf(claims).includes("admins");
