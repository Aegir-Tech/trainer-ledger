// Production entry point: applies Trainer Ledger defaults, then starts the SvelteKit Node server.
// Uploads are capped at 25 MB in the app; the request limit leaves room for form overhead.
process.env.BODY_SIZE_LIMIT ??= '30M';
// Resolved at run time: the build output is not part of the type-checked source.
await import(new URL('./build/index.js', import.meta.url).href);
