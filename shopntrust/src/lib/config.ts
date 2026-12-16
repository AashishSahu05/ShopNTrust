// ============================================================
// ShopNTrust — Application Configuration
// ============================================================
// Centralized configuration. All environment variables and app-wide
// constants are accessed through this module.
//
// WHY: Prevents scattering process.env references across components
// and makes it easy to see what configuration the app depends on.
// ============================================================

/**
 * n8n webhook configuration.
 *
 * These URLs are read from environment variables.
 * If a URL is empty/missing, the integration layer will
 * return a clear error instead of making a bad request.
 */
/**
 * Centralized n8n and server-side webhook configuration.
 *
 * URLs are authoritatively read from server-side environment variables:
 * - SHOPPING_AGENT_WEBHOOK_URL
 * - CAMPAIGN_ORCHESTRATOR_WEBHOOK_URL
 * - RAZORPAY_PAYMENT_WEBHOOK_URL
 * - PAYMENT_STATUS_WEBHOOK_URL
 * - RAZORPAY_WEBHOOK_SECRET
 *
 * If a URL is empty/missing, the integration layer returns a clear,
 * graceful error instead of making an unvalidated request.
 */
export const n8nConfig = {
  /** AI Shopping Agent webhook URL */
  agentWebhookUrl:
    process.env.SHOPPING_AGENT_WEBHOOK_URL ||
    process.env.NEXT_PUBLIC_N8N_AGENT_WEBHOOK_URL ||
    'https://shop11.app.n8n.cloud/webhook/shopntrust-shopping-agent',

  /** Razorpay Payment Workflow webhook URL */
  paymentWebhookUrl:
    process.env.RAZORPAY_PAYMENT_WEBHOOK_URL ||
    process.env.NEXT_PUBLIC_N8N_PAYMENT_WEBHOOK_URL ||
    'https://shop11.app.n8n.cloud/webhook/shopntrust-create-payment',

  /** Payment Capture / Failure Webhook URL (Razorpay -> n8n) */
  paymentCaptureWebhookUrl:
    process.env.NEXT_PUBLIC_N8N_PAYMENT_CAPTURE_WEBHOOK_URL ||
    'https://shop11.app.n8n.cloud/webhook/shopntrust-create-payment',

  /** Payment Status Checking Agent webhook URL */
  paymentStatusCheckUrl:
    process.env.PAYMENT_STATUS_WEBHOOK_URL ||
    process.env.NEXT_PUBLIC_N8N_PAYMENT_STATUS_CHECK_URL ||
    'https://shop11.app.n8n.cloud/webhook/shopntrust-payment-status',

  /** Payment Status Check Webhook Test URL (ShopNTrust -> n8n test node fallback) */
  paymentStatusCheckTestUrl:
    process.env.PAYMENT_STATUS_WEBHOOK_URL ||
    process.env.NEXT_PUBLIC_N8N_PAYMENT_STATUS_CHECK_TEST_URL ||
    'https://shop11.app.n8n.cloud/webhook/shopntrust-payment-status',

  /** AI Campaign Orchestrator webhook URL */
  campaignOrchestratorWebhookUrl:
    process.env.CAMPAIGN_ORCHESTRATOR_WEBHOOK_URL ||
    process.env.NEXT_PUBLIC_N8N_CAMPAIGN_WEBHOOK_URL ||
    'https://shop11.app.n8n.cloud/webhook/campaign-orchestrator',

  /** Razorpay Webhook Secret for signature verification */
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',

  /** Request timeout in milliseconds */
  requestTimeoutMs: 30_000,
} as const;

export const serverWebhookConfig = n8nConfig;

/**
 * Supabase client configuration.
 */
export const supabaseConfig = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://qfjifooftpdcgvmlargl.supabase.co',
  anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_7TT8bexG_KxbIovXyAxi1Q_kdQsVYA8',
} as const;

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseConfig.url && supabaseConfig.anonKey);
}

/**
 * Application-wide constants.
 */
export const appConfig = {
  /** Application name */
  name: 'ShopNTrust',

  /** Application tagline */
  tagline: 'AI-Powered Shopping, Real Results',

  /** Default currency */
  currency: 'INR',

  /** Currency symbol */
  currencySymbol: '₹',

  /** Maximum cart quantity per product */
  maxCartQuantity: 10,

  /** Local storage keys */
  storageKeys: {
    cart: 'shopntrust-cart',
    aiSession: 'shopntrust-ai-session',
  },
} as const;

/**
 * Check whether a required n8n integration is configured.
 */
export function isAgentConfigured(): boolean {
  return n8nConfig.agentWebhookUrl.length > 0;
}

export function isPaymentConfigured(): boolean {
  return n8nConfig.paymentWebhookUrl.length > 0;
}
