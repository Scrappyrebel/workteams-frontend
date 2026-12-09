// Printing must preserve the entire typed value, including line breaks,
// zero, long text and the actual checkbox state. Nothing is persisted.
export function starterPrintValue(field, values) {
  const value = values[field.name];
  if (field.type === "checkbox") return value === true ? "Checked" : "Not checked";
  return value === null || value === undefined ? "" : String(value);
}

// Only active while a starter sheet exists and printing is requested.
// Remove unrelated shell/UI from print layout; leave the sheet in normal
// flow so long text can wrap and span physical pages.
export const starterPrintCss = `
  .starter-print-sheet { display: none; }
  @media print {
    body:has(.starter-print-sheet) *:not(:has(.starter-print-sheet)):not(.starter-print-sheet):not(.starter-print-sheet *) {
      display: none !important;
    }
    body:has(.starter-print-sheet), body:has(.starter-print-sheet) *:has(.starter-print-sheet) {
      display: block !important;
      position: static !important;
      height: auto !important;
      min-height: 0 !important;
      max-height: none !important;
      width: auto !important;
      max-width: none !important;
      overflow: visible !important;
      transform: none !important;
      margin: 0 !important;
      padding: 0 !important;
      background: white !important;
      border: 0 !important;
      box-shadow: none !important;
    }
    .starter-print-sheet {
      display: block !important;
      color: black !important;
      background: white !important;
      font-size: 11pt;
      line-height: 1.4;
    }
    .starter-print-sheet h1 { font-size: 20pt; margin: 0 0 6pt; }
    .starter-print-sheet h2 { font-size: 11pt; margin: 12pt 0 2pt; break-after: avoid; }
    .starter-print-value { white-space: pre-wrap; overflow-wrap: anywhere; min-height: 18pt; border-bottom: 1px solid #bbb; }
  }
`;
