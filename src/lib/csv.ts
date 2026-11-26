/**
 * CSV for spreadsheets: every cell quoted, quotes doubled, and cells a spreadsheet would read as a
 * formula (starting with = + - @, a tab or a carriage return) prefixed with a single quote so
 * they show as text. Files start with a UTF-8 byte order mark so Excel reads accents correctly.
 */

export type CsvValue = string | number | boolean | Date | null | undefined;

/** Byte order mark: Excel reads the file as UTF-8 only when it starts with this. */
export const CSV_BOM = "﻿";

export const CSV_LINE_END = "\r\n";

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvValue): string {
  let text: string;
  if (value == null) text = "";
  else if (value instanceof Date) text = value.toISOString();
  else text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvRow(values: readonly CsvValue[]): string {
  return values.map(csvCell).join(",");
}

/** A whole CSV document: BOM, header, rows, each line ending in CRLF. */
export function csvDocument(headers: readonly string[], rows: readonly (readonly CsvValue[])[]) {
  return CSV_BOM + [headers, ...rows].map((row) => csvRow(row) + CSV_LINE_END).join("");
}

/**
 * Streams a CSV document from batches of rows, so a large export never holds every row in
 * memory: the next batch is only fetched when the previous one has been sent.
 */
export function csvStream(
  headers: readonly string[],
  batches: AsyncIterable<readonly (readonly CsvValue[])[]>,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const iterator = batches[Symbol.asyncIterator]();
  let started = false;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true;
        controller.enqueue(encoder.encode(CSV_BOM + csvRow(headers) + CSV_LINE_END));
        return;
      }
      try {
        // Skip empty batches: a pull that enqueues nothing isn't called again.
        for (;;) {
          const { value, done } = await iterator.next();
          if (done) {
            controller.close();
            return;
          }
          if (value.length > 0) {
            controller.enqueue(
              encoder.encode(value.map((row) => csvRow(row) + CSV_LINE_END).join("")),
            );
            return;
          }
        }
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}

/** A file name safe for Content-Disposition: letters, digits and dashes. */
export function csvFilename(...parts: string[]): string {
  const name = parts
    .join("-")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${name || "export"}.csv`;
}
