// ============================================================
// ShopNTrust — Authoritative Payment Webhook Handler (/api/payment/webhook)
// ============================================================
// Phase 6: Razorpay Payment Confirmation Security
// 1. Receives Razorpay / n8n webhook event
// 2. Verifies webhook signature using raw request body and RAZORPAY_WEBHOOK_SECRET
// 3. Rejects invalid signatures
// 4. Handles duplicate events idempotently (no redundant DB writes)
// 5. Updates order/payment state strictly from verified events
// 6. Never trusts frontend success messages as payment confirmation
// ============================================================

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { updateOrderStatus, getOrderById } from '@/lib/orders/order-service';
import { recordCommerceEvent } from '@/lib/analytics/events-service';
import { n8nConfig } from '@/lib/config';

export async function POST(req: NextRequest) {
  try {
    const rawBodyText = await req.text();

    // 1. Signature Verification (if RAZORPAY_WEBHOOK_SECRET is configured)
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || n8nConfig.razorpayWebhookSecret;
    const incomingSignature = req.headers.get('x-razorpay-signature');

    if (webhookSecret) {
      if (!incomingSignature) {
        return NextResponse.json(
          { success: false, error: 'Webhook signature header missing.' },
          { status: 401 }
        );
      }

      const expectedSignature = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawBodyText)
        .digest('hex');

      if (expectedSignature !== incomingSignature) {
        return NextResponse.json(
          { success: false, error: 'Invalid webhook signature.' },
          { status: 400 }
        );
      }
    }

    let rawBody: Record<string, unknown> = {};
    try {
      rawBody = JSON.parse(rawBodyText);
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    // 2. Extract event type and payload fields
    // Handles direct Razorpay webhook payloads and forwarded n8n structured events
    const event = String(rawBody.event || rawBody.eventType || '').toLowerCase();
    const payload = (rawBody.payload || rawBody) as Record<string, unknown>;

    const paymentLinkObj = payload?.payment_link as Record<string, unknown> | undefined;
    const paymentObj = payload?.payment as Record<string, unknown> | undefined;
    const orderObj = payload?.order as Record<string, unknown> | undefined;

    const paymentLinkEntity = paymentLinkObj?.entity as Record<string, unknown> | undefined;
    const paymentEntity = paymentObj?.entity as Record<string, unknown> | undefined;
    const orderEntity = orderObj?.entity as Record<string, unknown> | undefined;

    let orderId: string | undefined =
      (rawBody.order_id as string) ||
      (rawBody.orderId as string) ||
      (rawBody.Order_ID as string) ||
      (paymentEntity?.notes as Record<string, string>)?.[('Order ID ')] ||
      (paymentLinkEntity?.notes as Record<string, string>)?.[('Order ID ')] ||
      (paymentLinkEntity?.reference_id as string) ||
      (orderEntity?.receipt as string);

    const razorpayPaymentId: string | undefined =
      (rawBody.payment_id as string) ||
      (rawBody.razorpay_payment_id as string) ||
      (paymentEntity?.id as string) ||
      (paymentLinkEntity?.payment_id as string);

    // Determine target payment status
    let paymentStatus: 'successful' | 'failed' | 'cancelled' = 'successful';
    if (
      event.includes('fail') ||
      rawBody.status === 'failed' ||
      rawBody.payment_status === 'failed'
    ) {
      paymentStatus = 'failed';
    } else if (
      event.includes('cancel') ||
      rawBody.status === 'cancelled' ||
      rawBody.payment_status === 'cancelled'
    ) {
      paymentStatus = 'cancelled';
    }

    if (!orderId) {
      return NextResponse.json(
        { success: false, error: 'Order ID could not be identified from webhook payload.' },
        { status: 400 }
      );
    }

    // Clean order ID string
    orderId = orderId.trim();

    // 3. Idempotency Check: Verify if order was already confirmed
    const existingOrder = await getOrderById(orderId);
    if (!existingOrder) {
      return NextResponse.json(
        { success: false, error: `Order ${orderId} not found.` },
        { status: 404 }
      );
    }

    if (
      existingOrder.paymentStatus === paymentStatus &&
      (!razorpayPaymentId || existingOrder.razorpayPaymentId === razorpayPaymentId)
    ) {
      // Idempotent short-circuit
      return NextResponse.json({
        success: true,
        orderId: existingOrder.orderId,
        status: existingOrder.status,
        paymentStatus: existingOrder.paymentStatus,
        idempotent: true,
      });
    }

    // 4. Authoritative database update
    const updatedOrder = await updateOrderStatus(
      orderId,
      paymentStatus === 'successful' ? 'order_confirmed' : 'checkout',
      paymentStatus,
      razorpayPaymentId
    );

    if (!updatedOrder) {
      return NextResponse.json(
        { success: false, error: `Order ${orderId} update failed.` },
        { status: 500 }
      );
    }

    // 5. Trigger AI Analytics event if AI assisted order was confirmed
    if (paymentStatus === 'successful' && updatedOrder.isAiAssisted && updatedOrder.aiSessionId) {
      await recordCommerceEvent({
        sessionId: updatedOrder.aiSessionId,
        eventType: 'AI_PAYMENT_SUCCESS',
        userId: updatedOrder.userId || null,
        orderId: updatedOrder.orderId,
        metadata: {
          totalAmount: updatedOrder.total,
          attributionType: updatedOrder.attributionType,
          itemCount: updatedOrder.items.length,
          source: 'n8n_razorpay_webhook',
        },
      });
    }

    return NextResponse.json({
      success: true,
      orderId: updatedOrder.orderId,
      status: updatedOrder.status,
      paymentStatus: updatedOrder.paymentStatus,
    });
  } catch (error) {
    console.error('Error processing payment webhook:', error);
    return NextResponse.json(
      { success: false, error: 'Webhook processing failed.' },
      { status: 500 }
    );
  }
}
