// @vitest-environment node
import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { lireFichier, ErreurDepot, type CodeErreurDepot as CodeErreur } from "@/lib/depot/lecture";

const utf16le = (s: string) => new Uint8Array(Buffer.from(s, "utf16le"));
const utf8 = (s: string) => new Uint8Array(Buffer.from(s, "utf8"));

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof ErreurDepot) return e.code;
    throw e;
  }
  return undefined;
}

describe("lireFichier", () => {
  it("lit un UTF-16 LE sans BOM, ';', CRLF, ligne finale vide, N/A conservé", () => {
    const txt = "Nom;ISIN;Perf 1 an\r\nFonds A;FR0000000001;0,1234\r\nFonds B;FR0000000002;N/A\r\n\r\n";
    const t = lireFichier(utf16le(txt), "export.csv");
    expect(t.entetes).toEqual(["Nom", "ISIN", "Perf 1 an"]);
    expect(t.lignes).toEqual([
      ["Fonds A", "FR0000000001", "0,1234"],
      ["Fonds B", "FR0000000002", "N/A"],
    ]);
  });

  it("lit un UTF-8 avec BOM sans résidu dans le premier en-tête", () => {
    const txt = "﻿Nom;Perf\nFonds A;12,5\n";
    const t = lireFichier(utf8(txt), "a.csv");
    expect(t.entetes[0]).toBe("Nom");
    expect(t.lignes).toEqual([["Fonds A", "12,5"]]);
  });

  it("lit un UTF-8 ',' avec champs entre guillemets contenant une virgule", () => {
    const txt = 'Nom,Cat\n"Fonds, A","Actions, monde"\nB,C\n';
    const t = lireFichier(utf8(txt), "a.csv");
    expect(t.entetes).toEqual(["Nom", "Cat"]);
    expect(t.lignes[0]).toEqual(["Fonds, A", "Actions, monde"]);
  });

  it("lit une tabulation", () => {
    const t = lireFichier(utf8("Nom\tPerf\nA\t1,5\n"), "a.txt");
    expect(t.entetes).toEqual(["Nom", "Perf"]);
    expect(t.lignes).toEqual([["A", "1,5"]]);
  });

  it("complète les lignes courtes, tronque les longues, supprime les lignes vides", () => {
    const t = lireFichier(utf8("A;B;C\n1;2\n;;\n1;2;3;4\n"), "a.csv");
    expect(t.lignes).toEqual([
      ["1", "2", ""],
      ["1", "2", "3"],
    ]);
  });

  it("lit un xlsx avec la valeur brute d'une cellule en %", () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ["Nom", "Perf"],
      ["Fonds A", 0.0123],
    ]);
    ws["B2"].z = "0.00%";
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "S");
    const octets = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
    const t = lireFichier(octets, "fonds.xlsx");
    expect(t.entetes).toEqual(["Nom", "Perf"]);
    expect(t.lignes).toEqual([["Fonds A", "0.0123"]]);
  });

  it("refuse plus de 30 Mo", () => {
    expect(code(() => lireFichier(new Uint8Array(30 * 1024 * 1024 + 1), "a.csv"))).toBe("trop_volumineux");
  });

  it("accepte 50 000 lignes, refuse 50 001", () => {
    const corps = (n: number) => "A;B\n" + Array.from({ length: n }, (_, i) => `x${i};1`).join("\n");
    expect(lireFichier(utf8(corps(50000)), "a.csv").lignes).toHaveLength(50000);
    expect(code(() => lireFichier(utf8(corps(50001)), "a.csv"))).toBe("trop_volumineux");
  });

  it("signale un en-tête sans ligne", () => {
    expect(code(() => lireFichier(utf8("Nom;Perf\n"), "a.csv"))).toBe("vide");
  });

  it("signale un binaire aléatoire", () => {
    const b = new Uint8Array(4000);
    let s = 12345;
    for (let i = 0; i < b.length; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      b[i] = (s >> 8) & 0xff;
    }
    expect(code(() => lireFichier(b, "a.csv"))).toBe("format_illisible");
  });

  it("lit un CSV Windows-1252 (Excel Windows) sans corrompre les accents", () => {
    const b = new Uint8Array(Buffer.from("Nom;Catégorie;Société\nFonds A;Actions;Amundi", "latin1"));
    const t = lireFichier(b, "a.csv");
    expect(t.entetes).toEqual(["Nom", "Catégorie", "Société"]);
    expect(t.lignes).toEqual([["Fonds A", "Actions", "Amundi"]]);
  });

  it("garde les en-têtes dupliqués ou vides tels quels (rognés)", () => {
    const t = lireFichier(utf8(" Nom ;Perf; Perf ;\nA;1;2;3\n"), "a.csv");
    expect(t.entetes).toEqual(["Nom", "Perf", "Perf", ""]);
    expect(t.lignes).toEqual([["A", "1", "2", "3"]]);
  });

  it("messages français sans cadratin ni point d'exclamation", () => {
    const cas: [Uint8Array, CodeErreur][] = [
      [new Uint8Array(30 * 1024 * 1024 + 1), "trop_volumineux"],
      [utf8("A;B\n"), "vide"],
      [new Uint8Array([0, 1, 2, 3]), "format_illisible"],
    ];
    for (const [octets, attendu] of cas) {
      let err: unknown;
      expect(() => {
        try {
          lireFichier(octets, "a.csv");
        } catch (e) {
          err = e;
          throw e;
        }
      }).toThrow(ErreurDepot);
      expect((err as ErreurDepot).code).toBe(attendu);
      expect((err as Error).message).toMatch(/\. ?|\)\.$/);
      expect((err as Error).message).not.toMatch(/[—!]/);
    }
  });
});
