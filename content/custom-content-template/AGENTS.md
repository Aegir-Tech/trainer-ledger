# Guidance for AI assistants

You are editing a trainer's presentation wording. Read `README.md` for the file
format and start from `examples/`.

- Only change files under `overrides/`, and only for the presentation change
  the user asked for.
- Keep existing topic, slide and question ids. Give anything you add a unique
  id that starts with `local.`.
- Set `baseVersion` to the bundled version you worked from.
- Include only the fields that change. Do not copy a whole topic.
- Keep Divemaster (`dmc`) and instructor (`idc`) wording distinct where it
  differs, and respect the limits of each role and the current standards.
- Do not change certification rules, dates, required hours, bundled content or
  application code. Label any extra expectation as the trainer's own, not the
  agency's.
- Keep audience text short. Put nuance, examples and answers in
  `presenterNotes`, which the audience never sees.
- Never include candidate names or details. Do not read, copy or send candidate
  records, medical forms, credentials, the database or document files.
- Validate after every change with `npm run content:check -- <this folder>`,
  run from the application folder.
- Finish by listing the files you changed and any standards question you were
  unsure about.
