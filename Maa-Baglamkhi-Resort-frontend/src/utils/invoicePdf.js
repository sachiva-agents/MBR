// Capture at desktop width even when the download starts on a phone.
export async function saveInvoicePdf(sheet, invoiceNo) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas"), import("jspdf"),
  ]);
  const scale = 2;
  let rows = [];
  await sheet.ownerDocument.fonts?.ready;
  const canvas = await html2canvas(sheet, {
    scale, useCORS: true, windowWidth: 1024, backgroundColor: "#ffffff",
    onclone: (doc, copy) => {
      if (copy.classList.contains("invoice-a4-sheet")) {
        copy.classList.add("pdf-snapshot");
        copy.style.cssText = "width:794px;max-width:none;box-shadow:none";
        // Tailwind 4 colors use OKLCH, unsupported by html2canvas.
        const style = doc.createElement("style");
        style.textContent = `.pdf-snapshot, .pdf-snapshot * {
          color:#111827 !important; border-color:#64748b !important;
          background:#fff !important; box-shadow:none !important;
        }
        .pdf-snapshot th { background:#e2e8f0 !important; }
        .pdf-snapshot .overflow-x-auto { overflow:visible; }`;
        doc.head.appendChild(style);
      }
      const top = copy.getBoundingClientRect().top;
      rows = [...copy.querySelectorAll("tr")].map(row => {
        const rect = row.getBoundingClientRect();
        return [Math.floor((rect.top - top) * scale), Math.ceil((rect.bottom - top) * scale)];
      });
    },
  });
  if (!canvas.width || !canvas.height) throw new Error("Empty invoice capture");
  const pdf = new jsPDF("p", "mm", "a4");
  const margin = 8;
  const width = pdf.internal.pageSize.getWidth() - 2 * margin;
  const maxHeight = pdf.internal.pageSize.getHeight() - 2 * margin;
  const pixels = Math.floor(maxHeight * canvas.width / width);
  const page = document.createElement("canvas");
  page.width = canvas.width;
  for (let start = 0; start < canvas.height;) {
    let end = Math.min(start + pixels, canvas.height);
    const crossing = rows.find(([a,b]) => a > start && a < end && b > end);
    if (crossing && end < canvas.height) end = crossing[0];
    page.height = end - start;
    page.getContext("2d").drawImage(canvas, 0, -start);
    if (start) pdf.addPage();
    pdf.addImage(page.toDataURL("image/jpeg", 0.95), "JPEG", margin, margin,
      width, page.height * width / canvas.width);
    start = end;
  }
  const name = String(invoiceNo || "invoice").replace(/[^a-zA-Z0-9._-]+/g, "_");
  pdf.save("Tax_Invoice_" + name + ".pdf");
}
