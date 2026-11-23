// ============================================================
// ShopNTrust — Authoritative Payment Status Check via n8n Webhook (/api/payment/status-check)
// ============================================================
// Connects to the Payment Status Checking Agent webhook:
// Expected request to webhook:
// { "order_id": "ORD1001" }
//
// Expected customer-facing statuses:
// - PAID: "Payment successful. Your order is confirmed."
// - PENDING: "Your payment is still being processed."
// - FAILED: "Your payment was unsuccessful. Please try again."
// - REFUNDED: "Your payment has been refunded."
// - NOT FOUND: "I couldn't find this order. Please check your Order ID."
// ============================================================

import { NextRequest, NextResponse } from 'next/server';
import { n8nConfig } from '@/lib/config';
import { getOrderById, updateOrderStatus } from '@/lib/orders/order-service';
import { recordCommerceEvent } from '@/lib/analytics/events-service';

export const STATUS_MESSAGES = {
  PAID: 'Payment successful. Your order is confirmed.',
  PENDING: 'Your payment is still being processed.',
  FAILED: 'Your payment was unsuccessful. Please try again.',
  REFUNDED: 'Your payment has been refunded.',
  NOT_FOUND: "I couldn't find this order. Please check your Order ID.",
} as const;

export async function POST(req: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON body.' },
        { status: 400 }
      );
    }

    const { orderId, order_id } = (body || {}) as {
      orderId?: string;
      order_id?: string;
    };

    const targetOrderId = (orderId || order_id || '').trim();

    if (!targetOrderId) {
      return NextResponse.json(
        {
          success: false,
          status: 'NOT FOUND',
          message: STATUS_MESSAGES.NOT_FOUND,
          error: 'Order ID is required.',
        },
        { status: 400 }
      );
    }

    const order = await getOrderById(targetOrderId);

    // If order not found locally or in database
    if (!order) {
      // Query n8n status webhook in case order is stored in external Google Sheet
      const webhookUrl = n8nConfig.paymentStatusCheckUrl;
      if (webhookUrl) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 15000);
          const extRes = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order_id: targetOrderId }),
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (extRes.ok) {
            const extText = (await extRes.text()).toLowerCase();
            if (extText.includes('paid') || extText.includes('success')) {
              return NextResponse.json({
                success: true,
                status: 'PAID',
                message: STATUS_MESSAGES.PAID,
                order_id: targetOrderId,
              });
            }
          }
        } catch {
          // ignore error and return standard NOT FOUND
        }
      }

      return NextResponse.json(
        {
          success: false,
          status: 'NOT FOUND',
          message: STATUS_MESSAGES.NOT_FOUND,
          error: `Order ${targetOrderId} not found.`,
        },
        { status: 404 }
      );
    }

    // If order is already recorded as successful in database
    if (order.paymentStatus === 'successful') {
      return NextResponse.json({
        success: true,
        status: 'PAID',
        message: STATUS_MESSAGES.PAID,
        order,
      });
    }

    // Call Payment Status Checking Agent webhook in n8n
    const webhookPayload = {
      order_id: order.orderId,
    };

    const primaryUrl = n8nConfig.paymentStatusCheckUrl;
    const fallbackUrl = n8nConfig.paymentStatusCheckTestUrl;

    const callStatusWebhook = async (url: string) => {
      if (!url) return null;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(webhookPayload),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (res.ok) {
          const text = await res.text();
          try {
            return JSON.parse(text);
          } catch {
            return text;
          }
        }
        return null;
      } catch {
        clearTimeout(timeoutId);
        return null;
      }
    };

    let webhookResponse = await callStatusWebhook(primaryUrl);
    if (!webhookResponse && fallbackUrl && fallbackUrl !== primaryUrl) {
      webhookResponse = await callStatusWebhook(fallbackUrl);
    }

    let parsedStatus: 'PAID' | 'PENDING' | 'FAILED' | 'REFUNDED' | 'NOT FOUND' =
      order.paymentStatus === 'failed' || order.paymentStatus === 'cancelled'
        ? 'FAILED'
        : 'PENDING';

    let razorpayPaymentId: string | undefined = undefined;

    if (webhookResponse) {
      let rawText = '';
      if (typeof webhookResponse === 'string') {
        rawText = webhookResponse.toLowerCase();
      } else if (typeof webhookResponse === 'object' && webhookResponse !== null) {
        rawText = JSON.stringify(webhookResponse).toLowerCase();
        const record = webhookResponse as Record<string, unknown>;
        const rawPaymentId =
          record.payment_id || record.razorpay_payment_id || record.razorpayPaymentId;
        if (typeof rawPaymentId === 'string') {
          razorpayPaymentId = rawPaymentId;
        }
      }

      if (rawText.includes('refund')) {
        parsedStatus = 'REFUNDED';
      } else if (
        rawText.includes('paid') ||
        rawText.includes('captured') ||
        rawText.includes('success') ||
        rawText.includes('confirmed')
      ) {
        parsedStatus = 'PAID';
      } else if (
        rawText.includes('fail') ||
        rawText.includes('cancel') ||
        rawText.includes('decline')
      ) {
        parsedStatus = 'FAILED';
      } else if (
        rawText.includes('not found') ||
        rawText.includes("couldn't find") ||
        rawText.includes('not_found')
      ) {
        parsedStatus = 'NOT FOUND';
      }
    }

    // Update order status only on verified terminal outcomes
    let updatedOrder = order;
    if (parsedStatus === 'PAID') {
      const updated = await updateOrderStatus(
        order.orderId,
        'order_confirmed',
        'successful',
        razorpayPaymentId
      );
      if (updated) {
        updatedOrder = updated;
        if (updated.isAiAssisted && updated.aiSessionId) {
          await recordCommerceEvent({
            sessionId: updated.aiSessionId,
            eventType: 'AI_PAYMENT_SUCCESS',
            userId: updated.userId || null,
            orderId: updated.orderId,
            metadata: {
              totalAmount: updated.total,
              attributionType: updated.attributionType,
              source: 'payment_status_webhook',
            },
          });
        }
      }
    } else if (parsedStatus === 'FAILED' && order.paymentStatus === 'pending') {
      const updated = await updateOrderStatus(order.orderId, 'checkout', 'failed');
      if (updated) {
        updatedOrder = updated;
      }
    }

    const message =
      parsedStatus === 'PAID'
        ? STATUS_MESSAGES.PAID
        : parsedStatus === 'REFUNDED'
        ? STATUS_MESSAGES.REFUNDED
        : parsedStatus === 'FAILED'
        ? STATUS_MESSAGES.FAILED
        : parsedStatus === 'NOT FOUND'
        ? STATUS_MESSAGES.NOT_FOUND
        : STATUS_MESSAGES.PENDING;

    return NextResponse.json({
      success: true,
      status: parsedStatus,
      message,
      order: updatedOrder,
    });
  } catch (error) {
    console.error('Error checking payment status:', error);
    return NextResponse.json(
      {
        success: false,
        status: 'PENDING',
        message: STATUS_MESSAGES.PENDING,
        error: 'Failed to verify payment status.',
      },
      { status: 500 }
    );
  }
}
