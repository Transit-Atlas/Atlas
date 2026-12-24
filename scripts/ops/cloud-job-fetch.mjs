// CIV-6880: loaded before a cloud job's scripts (node --import), so a read of the public data address goes to the copy that
// cloud-job-data.ts serves on the runner. Scripts keep the address they use on the Mac.
// ATLAS_CLOUD_DATA is that copy's address (worker-check-tag.yml), ATLAS_PUBLIC_DATA the public one (cloud-job.sh).
const PUBLIC = `${process.env.ATLAS_PUBLIC_DATA}/`, copy = process.env.ATLAS_CLOUD_DATA;
if (copy && process.env.ATLAS_PUBLIC_DATA) {
  const real = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(PUBLIC)) return real(input, init);
    const at = `${copy}/${url.slice(PUBLIC.length)}`;
    return real(input instanceof Request ? new Request(at, input) : at, init);
  };
}
