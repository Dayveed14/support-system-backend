// Every model function that touches tenant data calls this first.
// A missing or invalid orgId is a programming error, so it fails loudly
// instead of silently running a query across every organization.
export function requireOrgId(orgId) {
  const id = Number(orgId);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error('Tenant scope missing: model called without a valid organization id.');
  }
  return id;
}
