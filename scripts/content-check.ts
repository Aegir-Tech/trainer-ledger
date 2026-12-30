// Checks custom presentation content without the app or its database.
// Usage: node scripts/content-check.ts [custom-content folder]
import { existsSync } from 'node:fs';
import path from 'node:path';
import { resolveContentDir, resolveCustomContentDir } from '../src/lib/server/config.ts';
import { loadTopics } from '../src/lib/server/presentations/content.ts';
import { checkOverrides } from '../src/lib/server/presentations/custom.ts';

const given = process.argv[2];
const customDir = given ? path.resolve(given) : resolveCustomContentDir(process.env, process.cwd());
if (!existsSync(customDir)) {
	console.error(`CONTENT: FAIL (no such folder: ${customDir})`);
	process.exit(1);
}
const { topics, errors } = loadTopics(path.join(resolveContentDir(process.env, process.cwd()), 'presentations'));
const files = checkOverrides(customDir, topics);
let failed = errors.length > 0;

for (const e of errors) for (const p of e.problems) console.error(`bundled ${e.file}: ${p}`);
for (const f of files) {
	for (const p of f.problems) console.error(`${f.name}: ${p}`);
	if (f.problems.length) failed = true;
	const topic = topics.find((t) => t.id === f.override?.topic);
	if (f.override && !topic) console.warn(`${f.name}: topic ${f.override.topic} is not in this version of the app, so the file has no effect`);
	else if (topic && topic.version !== f.override!.baseVersion) {
		console.warn(`${f.name}: written against version ${f.override!.baseVersion}; the topic is now ${topic.version}. Review it on the Content page`);
	}
}
console.log(`CONTENT: ${failed ? 'FAIL' : 'PASS'} (${files.length} override files in ${customDir})`);
process.exit(failed ? 1 : 0);
