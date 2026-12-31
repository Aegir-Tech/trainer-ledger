/**
 * The text of a text area, with the line breaks it was typed with. Browsers send each one as CRLF or LF depending on how the
 * form is sent, so without this the same text saved with and without scripts would differ.
 */
export const areaText = (data: FormData, key: string) => String(data.get(key) ?? '').replaceAll('\r\n', '\n');
