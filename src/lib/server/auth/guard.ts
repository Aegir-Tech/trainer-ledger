export interface GuardInput {
	pathname: string;
	hasOwner: boolean;
	authenticated: boolean;
	/** The owner signs in through a provider, so there is no password to set up. */
	provider?: boolean;
}

const PUBLIC = new Set(['/health']);
/** Where a sign-in provider returns the browser. */
export const CALLBACK = '/auth/callback';
/** An audience display and its state. The route itself answers only to a live link. */
const AUDIENCE = /^\/audience\/[A-Za-z0-9_-]{43}(\/state)?$/;
export const isAudience = (pathname: string) => AUDIENCE.test(pathname);

/** Where to redirect this request, or null to let it through. */
export function guard({ pathname, hasOwner, authenticated, provider = false }: GuardInput): string | null {
	if (PUBLIC.has(pathname) || isAudience(pathname)) return null;
	if (provider && pathname === CALLBACK) return null;
	if (!hasOwner && !provider) return pathname === '/setup' ? null : '/setup';
	if (pathname === '/setup') return authenticated ? '/' : '/login';
	if (pathname === '/login') return authenticated ? '/' : null;
	return authenticated ? null : '/login';
}
