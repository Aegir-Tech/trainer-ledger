import { json } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { schemaVersion } from '#lib/server/db/migrate.ts';

export const GET = () => json({ status: 'ok', schemaVersion: schemaVersion(app().db) });
