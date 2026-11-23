// ============================================================
// ShopNTrust — Payment Status API (/api/payment/status)
// ============================================================
// Phase 5 Route: Primary endpoint connecting frontend and clients to
// the Payment Status Checking Agent workflow.
// Re-exports handler from status-check for full backwards & forwards compatibility.
// ============================================================

export { POST } from '../status-check/route';
