import { ownerExists } from "@/lib/auth";

/** Only send the user back into the OAuth consent screen. Anything else goes home. */
export function safeAuthorizeNext(raw: string | undefined): string {
  if (!raw) return "/";
  try {
    const url = new URL(raw, "http://local");
    if (url.origin !== "http://local" || url.pathname !== "/oauth/authorize") return "/";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/";
  }
}

/**
 * Props for GET /login. The only database read is `ownerExists()`, which is
 * cached for the current UTC day once an owner exists (and never when the
 * instance is still empty). Creating the account drops that cache.
 */
export async function loadLoginPage(rawNext?: string): Promise<{ signupAllowed: boolean; nextPath: string }> {
  return {
    nextPath: safeAuthorizeNext(rawNext),
    signupAllowed: !(await ownerExists()),
  };
}
