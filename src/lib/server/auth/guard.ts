export interface GuardInput {
	pathname: string;
	hasOwner: boolean;
	authenticated: boolean;
}

const PUBLIC = new Set(['/health']);

/** Where to redirect this request, or null to let it through. */
export function guard({ pathname, hasOwner, authenticated }: GuardInput): string | null {
	if (PUBLIC.has(pathname)) return null;
	if (!hasOwner) return pathname === '/setup' ? null : '/setup';
	if (pathname === '/setup') return authenticated ? '/' : '/login';
	if (pathname === '/login') return authenticated ? '/' : null;
	return authenticated ? null : '/login';
}
