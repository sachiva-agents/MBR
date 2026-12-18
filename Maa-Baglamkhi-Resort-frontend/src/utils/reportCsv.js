// Keep amounts numeric and guard text cells against spreadsheet formulas.
function cell(value) {
  let text = String(value ?? "");
  if (/^\s*[=+@-]/.test(text) && !/^[+-]?\d+(\.\d+)?$/.test(text)) {
    text = "'" + text;
  }
  return '"' + text.replaceAll('"', '""') + '"';
}

export function formatCsv(rows) {
  return "\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function downloadCsv(filename, rows) {
  const blob = new Blob([formatCsv(rows)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
