import { json } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { schemaVersion } from '#lib/server/db/migrate.ts';

export const GET = () => json({ status: 'ok', schemaVersion: schemaVersion(db()) });
