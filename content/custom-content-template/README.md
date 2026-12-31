# Custom presentation content

Change the wording of Trainer Ledger's presentations here, without touching the
application. Nothing in this folder can change certification requirements,
hours or candidate records.

1. Create a file in `overrides/`, one per topic, holding only what you want to
   change. Start from `examples/`.
2. Check it: in the application folder run `npm run content:check -- <this folder>`.
   The app runs the same checks.
3. In the app open **Presentations**, then **Content**, and choose
   **Reload content**.

Topic, slide and question ids are listed on that page and in the application's
`content/presentations/` folder. `schema.json` lets an editor check the file as
you type.

| Field | Effect |
|---|---|
| `topic`, `baseVersion` | Which topic, and the bundled version you started from (required) |
| `title`, `takeaway`, `presenterNotes`, `tracks` | Replace the topic's own values |
| `slides.<id>` | Change one slide: `title`, `questions`, `addQuestions`, `presenterNotes`, `takeaway`, `tracks`, or `hidden: true` |
| `slides.<id>.questions.<id>` | New wording, or `null` to hide the question |
| `slides.<id>.addQuestions` | Your own questions, each with `id`, `text` and, to ask only some tracks, `tracks` |
| `addSlides` | Your own slides; `after` places one after another slide |
| `order` | The slide order; slides you leave out keep their usual place |

- Ids you add must start with `local.` and must not change later.
- Text is shown as plain text. HTML and scripts are not run.
- If a file has a mistake, the app says what is wrong and keeps using the last
  valid copy. Deleting a file returns that topic to the default.
- When an update changes text you customized, your version stays and the Content
  page asks you to review it.
- Files changed by the app's **Use default** button are first copied to
  `previous/`.
- A session already started keeps the wording it started with.
