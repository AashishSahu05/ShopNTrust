// ============================================================
// ShopNTrust — Razorpay Payment Link Creation API (/api/payment/create)
// ============================================================
// Phase 5 Route: Primary endpoint connecting checkout to authoritative
// Razorpay Payment Workflow in n8n. Re-exports handler from create-link
// for complete backwards and forwards compatibility.
// ============================================================

export { POST } from '../create-link/route';
