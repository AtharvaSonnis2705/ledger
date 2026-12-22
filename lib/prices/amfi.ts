// Pure parser for AMFI's NAVAll.txt (shared by price refresh and ISIN matching).

/** AMFI publishes every scheme's latest NAV in one text file. */
export function parseAmfi(text: string): Map<string, { nav: number; date: string; name: string }> {
  const months: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
  const out = new Map<string, { nav: number; date: string; name: string }>();
  for (const line of text.split(/\r?\n/)) {
    const cols = line.split(";");
    if (cols.length < 6 || !/^\d+$/.test(cols[0].trim())) continue;
    const nav = Number(cols[cols.length - 2]);
    const m = cols[cols.length - 1].trim().match(/^(\d{2})-([A-Za-z]{3})-(\d{4})$/);
    if (!isFinite(nav) || nav <= 0 || !m || !months[m[2]]) continue;
    const name = cols.length >= 8 ? `${cols[3]} – ${cols[4]} – ${cols[5]}` : cols[3];
    out.set(cols[0].trim(), { nav, date: `${m[3]}-${months[m[2]]}-${m[1]}`, name: name.trim() });
  }
  return out;
}
