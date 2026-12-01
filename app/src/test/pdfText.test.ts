// @vitest-environment node
//
// pdfToLines s'appuie sur pdfjs (API Node) : env `node`, pas jsdom. On fabrique
// un vrai PDF à la main (sans dépendance : l'app ne GÉNÈRE plus de PDF, elle en
// LIT — @react-pdf a été retiré) puis on le relit — le seul test qui exerce le
// pipeline PDF de bout en bout (les autres testent les fonctions pures).
import { describe, it, expect } from "vitest";
import { pdfToLines, PDF_MAX_PAGES } from "@/lib/pdfText";

// PDF minimal valide : une page, police Helvetica (standard 14), une ligne de
// texte via un seul opérateur Tj. Table xref aux offsets réels pour que pdfjs
// parse sans mode récupération. Tout est ASCII/latin1 → offset octet = index.
function makePdf(line: string): Uint8Array {
  const esc = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const stream = `BT /F1 12 Tf 72 700 Td (${esc}) Tj ET`;
  const objs = [
    `<< /Type /Catalog /Pages 2 0 R >>`,
    `<< /Type /Pages /Kids [3 0 R] /Count 1 >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`,
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(body, "latin1");
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  const trailer = `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body + xref + trailer, "latin1"));
}

describe("pdfToLines", () => {
  it("reconstruit le texte d'un PDF (ISIN + montant sur la même ligne)", async () => {
    const buf = makePdf("FR0000295230  5 574,67 EUR");
    const text = await pdfToLines(buf);
    expect(text).toContain("FR0000295230");
    expect(text).toContain("5 574,67");
  });

  it("NE DÉTACHE PAS le buffer de l'appelant (régression: PDF vide envoyé à l'IA)", async () => {
    // pdfjs transfère l'ArrayBuffer passé à getDocument. La route relevé réutilise
    // ses octets après pdfToLines (base64 → Vision) : si le buffer était détaché,
    // elle enverrait un PDF vide à Claude (« PDF cannot be empty », 400). La copie
    // défensive dans pdfToLines doit garder l'entrée intacte.
    const input = makePdf("LU1234567890  10 000,00 EUR");
    const before = input.byteLength;
    expect(before).toBeGreaterThan(0);
    await pdfToLines(input);
    expect(input.byteLength).toBe(before);
  });

  it("🛑 ne lit pas au-delà du plafond de pages", async () => {
    const buf = makePdf("FR0000295230  5 574,67 EUR");
    expect(await pdfToLines(buf, { maxPages: 0 })).toBe("");
    expect(await pdfToLines(buf, { maxPages: 1 })).toContain("FR0000295230");
    expect(PDF_MAX_PAGES).toBeGreaterThanOrEqual(20);
  });
});
