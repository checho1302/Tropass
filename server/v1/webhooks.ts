import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { webhookDeliveries, webhookSubscriptions } from '../../src/db/schema.ts';
import {
  decryptWebhookSecret,
  signWebhookPayload,
  validateWebhookTargetUrl,
} from './crypto.ts';

export const WEBHOOK_EVENT_CATALOG = [
  'vehicle.registered',
  'vehicle.updated',
  'credential.issued',
  'credential.updated',
  'wallet.recharged',
  'toll.charged',
  'notification.created',
  'partner.nomelavo.linked',
  'partner.nomelavo.event_received',
  'webhook.test',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_CATALOG)[number];

async function deliverToSubscription(
  sub: typeof webhookSubscriptions.$inferSelect,
  eventType: string,
  data: Record<string, unknown>
) {
  const eventId = `evt_${crypto.randomBytes(10).toString('hex')}`;
  const envelope: Record<string, unknown> = {
    id: eventId,
    type: eventType,
    apiVersion: 'v1',
    createdAt: new Date().toISOString(),
    partnerSlug: sub.partnerSlug ?? undefined,
    data,
  };

  const bodyString = JSON.stringify(envelope);
  const signingSecret = decryptWebhookSecret(sub.signingSecretEnc) || sub.signingSecretHash;
  const signatureHeader = signWebhookPayload(signingSecret, bodyString);

  const urlCheck = validateWebhookTargetUrl(sub.targetUrl);
  let httpStatus: number | null = null;
  let delivered = false;
  let responseExcerpt = '';

  if (!urlCheck.ok) {
    responseExcerpt = `Bloqueado por validación de seguridad: ${urlCheck.reason}`;
  } else {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(urlCheck.url, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'TroPass-Webhooks/1.0',
          'X-TroPass-Event': eventType,
          'X-TroPass-Delivery': eventId,
          'X-TroPass-Signature': signatureHeader,
        },
        body: bodyString,
      });
      httpStatus = response.status;
      delivered = response.ok;
      const text = await response.text().catch(() => '');
      responseExcerpt = text.slice(0, 240) || `HTTP ${response.status}`;
    } catch (err) {
      responseExcerpt =
        err instanceof Error
          ? `Entrega no alcanzada (${err.name}): ${err.message.slice(0, 140)}`
          : 'No se pudo conectar con el destino HTTPS.';
    } finally {
      clearTimeout(timeout);
    }
  }

  const inserted = await db
    .insert(webhookDeliveries)
    .values({
      subscriptionId: sub.id,
      eventId,
      eventType,
      signatureHeader,
      payload: envelope,
      httpStatus,
      delivered,
      responseExcerpt,
    })
    .returning();

  return inserted[0];
}

export async function dispatchTroPassEvent(
  ownerUserId: number,
  eventType: WebhookEventType,
  data: Record<string, unknown>
): Promise<void> {
  try {
    const subs = await db
      .select()
      .from(webhookSubscriptions)
      .where(
        and(
          eq(webhookSubscriptions.ownerUserId, ownerUserId),
          eq(webhookSubscriptions.active, true)
        )
      );

    const matching = subs.filter(
      (sub) => Array.isArray(sub.events) && (sub.events.includes('*') || sub.events.includes(eventType))
    );

    if (matching.length === 0) return;

    await Promise.allSettled(
      matching.map((sub) => deliverToSubscription(sub, eventType, data))
    );
  } catch (error) {
    console.error('Webhook dispatch failed:', error);
  }
}

export async function testWebhookSubscription(
  sub: typeof webhookSubscriptions.$inferSelect
) {
  return deliverToSubscription(sub, 'webhook.test', {
    message: 'Prueba de entrega firmada HMAC-SHA256 desde TroPass API v1.',
    subscriptionId: sub.id,
    partnerSlug: sub.partnerSlug ?? null,
  });
}
