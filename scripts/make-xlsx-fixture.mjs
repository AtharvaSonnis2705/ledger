// Builds tests/fixtures/indmoney-holdings.xlsx: same layout as INDmoney's Excel holdings report
// (3 title rows incl. a FAKE account number, then the header), made-up numbers only.
import { strToU8, zipSync } from "fflate";
import fs from "node:fs";

const shared = ["Holdings Details", "As Of Date", "Account Number", "Symbol", "Name", "Quantity", "($) Cost Price", "($) Invested Value", "($) Market Price", "($) Market Value", "($) Unrealized Returns", "Broker", "INDMONEY GLOBAL"];
const s = (t) => ({ s: shared.indexOf(t) });
const rows = [
  [s("Holdings Details")],
  [s("As Of Date"), { t: "2026-12-06" }],
  [s("Account Number"), { t: "000000000" }],
  [s("Symbol"), s("Name"), s("Quantity"), s("($) Cost Price"), s("($) Invested Value"), s("($) Market Price"), s("($) Market Value"), s("($) Unrealized Returns"), s("Broker")],
  [{ t: "DIS" }, { t: "Walt Disney" }, { n: 2.5 }, { n: 180.25 }, { n: 450.625 }, { n: 230.1 }, { n: 575.25 }, { n: 124.625 }, s("INDMONEY GLOBAL")],
  [{ t: "PFE" }, { t: "Pfizer" }, { n: "1.0000000000000001E-9" }, { n: 150.5 }, { n: 0 }, { n: 330.2 }, { n: 0 }, { n: 0 }, s("INDMONEY GLOBAL")],
  [{ t: "IWM" }, { t: "iShares Trust, Russell 2000 ETF" }, { n: 1.75 }, { n: 480.5 }, { n: 840.875 }, { n: 610.4 }, { n: 1068.2 }, { n: 227.325 }, s("INDMONEY GLOBAL")],
  [{ t: "JNJ" }, { t: "Johnson & Johnson" }, { n: 12.345678901 }, { n: 95.123456789 }, { n: 1174.36 }, { n: 180.5 }, { n: 2228.39 }, { n: 1054.03 }, s("INDMONEY GLOBAL")],
  [{ t: "F" }, { t: "Ford Motor" }, { n: "1E-9" }, { n: 22.5 }, { n: 0 }, { n: 30.1 }, { n: 0 }, { n: 0 }, s("INDMONEY GLOBAL")],
  [],
  [{ t: "Total" }, {}, {}, {}, { n: 2465.86 }, {}, { n: 3871.84 }, { n: 1405.98 }],
  [{ t: "Disclaimer:-" }],
  [{ t: "* The details on this report could be different from expected, and may not reflect every account activity." }],
];
const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const col = (i) => String.fromCharCode(65 + i);
const sheetRows = rows
  .map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
    const ref = `${col(ci)}${ri + 1}`;
    if (c.s !== undefined) return `<c r="${ref}" t="s"><v>${c.s}</v></c>`;
    if (c.t !== undefined) return `<c r="${ref}" t="inlineStr"><is><t>${esc(c.t)}</t></is></c>`;
    if (c.n !== undefined) return `<c r="${ref}"><v>${c.n}</v></c>`;
    return "";
  }).join("")}</row>`)
  .join("");
const files = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Holdings Report" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((t) => `<si><t>${esc(t)}</t></si>`).join("")}</sst>`,
  "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
};
fs.writeFileSync("tests/fixtures/indmoney-holdings.xlsx", zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
console.log("wrote tests/fixtures/indmoney-holdings.xlsx");
