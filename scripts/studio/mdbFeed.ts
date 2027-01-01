/** A MobilityDatabase dataset's public zip: mdb-<feed>-<stamp> lives at files.mobilitydatabase.org/mdb-<feed>/<id>/<id>.zip. */
export const mdbUrl = (id: string): string => `https://files.mobilitydatabase.org/${id.slice(0, id.lastIndexOf('-'))}/${id}/${id}.zip`;

/** When a dataset was saved there, by its id: mdb-3140-202605111616 on May 11, 2026. */
export const mdbSavedAt = (id: string): number => {
  const [, y, m, d, h, min] = /-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(id) ?? [];
  return Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h), Number(min)) || 0;
};

export async function fetchMdb(id: string): Promise<Buffer | null> {
  const res = await fetch(mdbUrl(id));
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}
