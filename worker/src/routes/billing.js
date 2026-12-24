import { Hono } from 'hono';
import {
  hmacSha256Base64,
  hmacSha256Hex,
  randomToken,
  sha256Base64,
  sha256Hex,
  timingSafeEqualStr
} from '../lib/crypto.js';
import { activateProPlan } from '../lib/licenses.js';
import { getSessionUser } from './auth.js';

export const billingRoutes = new Hono();

async function buildDokuSignature({ clientId, requestId, timestamp, target, rawBody = null, secretKey }) {
  let component =
    `Client-Id:${clientId}\n` +
    `Request-Id:${requestId}\n` +
    `Request-Timestamp:${timestamp}\n` +
    `Request-Target:${target}`;
  if (rawBody !== null && rawBody !== undefined) {
    const digest = await sha256Base64(rawBody);
    component += `\nDigest:${digest}`;
  }
  const sig = await hmacSha256Base64(secretKey, component);
  return `HMACSHA256=${sig}`;
}

billingRoutes.post('/checkout', async (c) => {
  const user = await getSessionUser(c);
  if (!user) return c.json({ ok: false, error: 'Silakan login terlebih dahulu.' }, 401);

  const body = await c.req.json().catch(() => ({}));
  const provider = ['doku', 'duitku', 'midtrans', 'lemonsqueezy'].includes(body.provider) ? body.provider : 'doku';
  const period = body.period === 'yearly' ? 'yearly' : 'monthly';
  const now = Date.now();
  const orderId = randomToken('ORD-', 8).toUpperCase();
  const appUrl = c.env.APP_URL || 'https://dualsub.naufalputra.my.id';

  const isIdr = provider === 'doku' || provider === 'duitku' || provider === 'midtrans';
  const amount = isIdr
    ? Number(period === 'yearly' ? c.env.PRO_YEARLY_IDR || 290000 : c.env.PRO_PRICE_IDR || 29000)
    : Number(period === 'yearly' ? c.env.PRO_YEARLY_USD || 2990 : c.env.PRO_PRICE_USD || 299);
  const currency = isIdr ? 'IDR' : 'USD';

  await c.env.DB.prepare(
    `INSERT INTO payments (id, user_id, provider, external_id, plan_period, amount, currency, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
  )
    .bind(randomToken('pay_', 10), user.id, provider, orderId, period, amount, currency, now, now)
    .run();

  // 0. DOKU Checkout (Jokul Checkout: QRIS / VA / E-Wallet / Kartu Indonesia)
  if (provider === 'doku') {
    const clientId = (c.env.DOKU_CLIENT_ID || '').trim();
    const secretKey = (c.env.DOKU_SECRET_KEY || '').trim();
    if (!clientId || !secretKey) {
      return c.json({
        ok: false,
        configured: false,
        orderId,
        error: 'DOKU_CLIENT_ID / DOKU_SECRET_KEY belum dikonfigurasi di Cloudflare Worker secrets.'
      }, 503);
    }
    const isProd = (c.env.DOKU_IS_PROD || '').trim().toLowerCase() === 'true';
    const base = isProd ? 'https://api.doku.com' : 'https://api-sandbox.doku.com';
    const target = '/checkout/v1/payment';
    const requestId = `req-${orderId}-${now}`;
    const timestamp = new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const payload = {
      order: {
        amount,
        invoice_number: orderId,
        currency: 'IDR',
        callback_url: `${appUrl}/account?paid=1`,
        callback_url_cancel: `${appUrl}/pricing`,
        auto_redirect: true,
        line_items: [
          {
            id: `dualsub-pro-${period}`,
            name: `DualSub Pro (${period === 'yearly' ? 'Tahunan' : 'Bulanan'})`,
            quantity: 1,
            price: amount
          }
        ]
      },
      payment: {
        payment_due_date: 60
      },
      customer: {
        id: user.id,
        name: user.name || user.email.split('@')[0],
        email: user.email
      }
    };
    const rawBody = JSON.stringify(payload);
    const signature = await buildDokuSignature({
      clientId,
      requestId,
      timestamp,
      target,
      rawBody,
      secretKey
    });

    const res = await fetch(`${base}${target}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Client-Id': clientId,
        'Request-Id': requestId,
        'Request-Timestamp': timestamp,
        Signature: signature
      },
      body: rawBody
    });
    const data = await res.json().catch(() => ({}));
    const checkoutUrl = data?.response?.payment?.url;
    if (!res.ok || !checkoutUrl) {
      const errMsg = data?.error?.message || data?.message || 'Gagal membuat halaman pembayaran DOKU.';
      return c.json({ ok: false, error: errMsg, details: data?.error || null }, 502);
    }
    return c.json({ ok: true, provider, orderId, checkoutUrl });
  }

  // 1. Midtrans Snap (QRIS / VA / E-Wallet Indonesia)
  if (provider === 'midtrans') {
    if (!c.env.MIDTRANS_SERVER_KEY) {
      return c.json({
        ok: false,
        configured: false,
        orderId,
        error: 'MIDTRANS_SERVER_KEY belum dikonfigurasi di Cloudflare Worker secrets.'
      }, 503);
    }
    const base = c.env.MIDTRANS_IS_PROD === 'true' ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com';
    const auth = btoa(`${c.env.MIDTRANS_SERVER_KEY}:`);
    const res = await fetch(`${base}/snap/v1/transactions`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        transaction_details: { order_id: orderId, gross_amount: amount },
        customer_details: { email: user.email, first_name: user.name },
        item_details: [{ id: `dualsub-pro-${period}`, price: amount, quantity: 1, name: `DualSub Pro (${period})` }],
        callbacks: { finish: `${appUrl}/account?paid=1` }
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.redirect_url) {
      return c.json({ ok: false, error: data.error_messages?.join(', ') || 'Gagal membuat transaksi Midtrans.' }, 502);
    }
    return c.json({ ok: true, provider, orderId, checkoutUrl: data.redirect_url });
  }

  // 2. Duitku POP (QRIS / VA Indonesia)
  if (provider === 'duitku') {
    if (!c.env.DUITKU_MERCHANT_CODE || !c.env.DUITKU_API_KEY) {
      return c.json({
        ok: false,
        configured: false,
        orderId,
        error: 'DUITKU_MERCHANT_CODE / DUITKU_API_KEY belum dikonfigurasi di Cloudflare Worker secrets.'
      }, 503);
    }
    const ts = String(Date.now());
    const sig = await sha256Hex(`${c.env.DUITKU_MERCHANT_CODE}${ts}${c.env.DUITKU_API_KEY}`);
    const base = c.env.DUITKU_IS_PROD === 'true' ? 'https://api-prod.duitku.com' : 'https://api-sandbox.duitku.com';
    const res = await fetch(`${base}/api/merchant/createInvoice`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-duitku-signature': sig,
        'x-duitku-timestamp': ts,
        'x-duitku-merchantcode': c.env.DUITKU_MERCHANT_CODE
      },
      body: JSON.stringify({
        paymentAmount: amount,
        merchantOrderId: orderId,
        productDetails: `DualSub Pro (${period})`,
        email: user.email,
        callbackUrl: `${appUrl}/api/billing/webhook/duitku`,
        returnUrl: `${appUrl}/account?paid=1`
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.paymentUrl) {
      return c.json({ ok: false, error: data.Message || 'Gagal membuat invoice Duitku.' }, 502);
    }
    return c.json({ ok: true, provider, orderId, checkoutUrl: data.paymentUrl });
  }

  // 3. LemonSqueezy (Global USD / Card / PayPal)
  const variantId = period === 'yearly' ? c.env.LEMON_VARIANT_YEARLY : c.env.LEMON_VARIANT_MONTHLY;
  if (!c.env.LEMON_API_KEY || !c.env.LEMON_STORE_ID || !variantId) {
    return c.json({
      ok: false,
      configured: false,
      orderId,
      error: 'LEMON_API_KEY / LEMON_STORE_ID / LEMON_VARIANT_* belum dikonfigurasi di Cloudflare Worker secrets.'
    }, 503);
  }
  const lsRes = await fetch('https://api.lemonsqueezy.com/v1/checkouts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${c.env.LEMON_API_KEY}`,
      Accept: 'application/vnd.api+json',
      'Content-Type': 'application/vnd.api+json'
    },
    body: JSON.stringify({
      data: {
        type: 'checkouts',
        attributes: {
          checkout_data: { email: user.email, custom: { user_id: user.id, order_id: orderId, period } },
          product_options: { redirect_url: `${appUrl}/account?paid=1` }
        },
        relationships: {
          store: { data: { type: 'stores', id: String(c.env.LEMON_STORE_ID) } },
          variant: { data: { type: 'variants', id: String(variantId) } }
        }
      }
    })
  });
  const lsData = await lsRes.json().catch(() => ({}));
  const checkoutUrl = lsData?.data?.attributes?.url;
  if (!lsRes.ok || !checkoutUrl) {
    return c.json({ ok: false, error: 'Gagal membuat checkout LemonSqueezy.' }, 502);
  }
  return c.json({ ok: true, provider, orderId, checkoutUrl });
});

async function markPaidAndActivate(db, externalId, rawPayload) {
  const payment = await db.prepare('SELECT * FROM payments WHERE external_id = ?').bind(externalId).first();
  if (!payment || payment.status === 'paid') return payment;
  const days = payment.plan_period === 'yearly' ? 365 : 30;
  await db
    .prepare("UPDATE payments SET status = 'paid', raw_payload = ?, updated_at = ? WHERE external_id = ?")
    .bind(JSON.stringify(rawPayload).slice(0, 4000), Date.now(), externalId)
    .run();
  await activateProPlan(db, payment.user_id, days);
  return payment;
}

// Midtrans Webhook (SHA-512 signature_key verification)
billingRoutes.post('/webhook/midtrans', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  if (!c.env.MIDTRANS_SERVER_KEY) return c.json({ ok: false }, 503);

  const rawSig = `${body.order_id || ''}${body.status_code || ''}${body.gross_amount || ''}${c.env.MIDTRANS_SERVER_KEY}`;
  const digest = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(rawSig));
  const expected = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (!timingSafeEqualStr(body.signature_key, expected)) {
    return c.json({ ok: false, error: 'Invalid Midtrans signature' }, 401);
  }

  if (['settlement', 'capture'].includes(body.transaction_status)) {
    await markPaidAndActivate(c.env.DB, body.order_id, body);
  }
  return c.json({ ok: true });
});

// LemonSqueezy Webhook (HMAC-SHA256 X-Signature verification)
billingRoutes.post('/webhook/lemonsqueezy', async (c) => {
  const rawBody = await c.req.text();
  const sigHeader = c.req.header('X-Signature') || '';
  if (!c.env.LEMON_WEBHOOK_SECRET) return c.json({ ok: false }, 503);

  const expected = await hmacSha256Hex(c.env.LEMON_WEBHOOK_SECRET, rawBody);
  if (!timingSafeEqualStr(sigHeader, expected)) {
    return c.json({ ok: false, error: 'Invalid LemonSqueezy signature' }, 401);
  }

  const event = JSON.parse(rawBody);
  const eventName = event?.meta?.event_name;
  const custom = event?.meta?.custom_data || {};
  if (['order_created', 'subscription_payment_success'].includes(eventName)) {
    if (custom.order_id) {
      await markPaidAndActivate(c.env.DB, custom.order_id, event);
    } else if (custom.user_id) {
      await activateProPlan(c.env.DB, custom.user_id, custom.period === 'yearly' ? 365 : 30);
    }
  }
  return c.json({ ok: true });
});

// Duitku Callback Webhook
billingRoutes.post('/webhook/duitku', async (c) => {
  const body = await c.req.parseBody().catch(async () => await c.req.json().catch(() => ({})));
  if (!c.env.DUITKU_API_KEY) return c.json({ ok: false }, 503);
  if (String(body.resultCode) === '00' && body.merchantOrderId) {
    await markPaidAndActivate(c.env.DB, String(body.merchantOrderId), body);
  }
  return c.json({ ok: true });
});

// DOKU Checkout Notification Webhook (HMAC-SHA256 verification)
billingRoutes.post('/webhook/doku', async (c) => {
  const secretKey = (c.env.DOKU_SECRET_KEY || '').trim();
  const configuredClientId = (c.env.DOKU_CLIENT_ID || '').trim();
  if (!secretKey || !configuredClientId) return c.json({ ok: false }, 503);

  const rawBody = await c.req.text();
  const clientId = (c.req.header('Client-Id') || '').trim();
  const requestId = (c.req.header('Request-Id') || '').trim();
  const timestamp = (c.req.header('Request-Timestamp') || '').trim();
  const sigHeader = (c.req.header('Signature') || '').trim();

  if (!clientId || !requestId || !timestamp || !sigHeader) {
    return c.json({ ok: false, error: 'Missing DOKU signature headers' }, 400);
  }
  if (!timingSafeEqualStr(clientId, configuredClientId)) {
    return c.json({ ok: false, error: 'Client-Id mismatch' }, 401);
  }

  const targetPath = new URL(c.req.url).pathname;
  const expected = await buildDokuSignature({
    clientId,
    requestId,
    timestamp,
    target: targetPath,
    rawBody,
    secretKey
  });
  if (!timingSafeEqualStr(sigHeader, expected)) {
    return c.json({ ok: false, error: 'Invalid DOKU signature' }, 401);
  }

  const body = JSON.parse(rawBody || '{}');
  const status = String(body?.transaction?.status || '').toUpperCase();
  const invoiceNumber = body?.order?.invoice_number;
  if (status === 'SUCCESS' && invoiceNumber) {
    await markPaidAndActivate(c.env.DB, String(invoiceNumber), body);
  }
  return c.json({ ok: true });
});

// DOKU Check Status API fallback (called on /account?paid=1 or manual check)
billingRoutes.post('/verify-latest', async (c) => {
  const user = await getSessionUser(c);
  if (!user) return c.json({ ok: false, error: 'Unauthorized' }, 401);

  const clientId = (c.env.DOKU_CLIENT_ID || '').trim();
  const secretKey = (c.env.DOKU_SECRET_KEY || '').trim();
  if (!clientId || !secretKey) {
    return c.json({ ok: false, error: 'DOKU belum dikonfigurasi.' }, 503);
  }

  const pending = await c.env.DB.prepare(
    `SELECT external_id FROM payments
     WHERE user_id = ? AND provider = 'doku' AND status = 'pending'
     ORDER BY created_at DESC LIMIT 3`
  )
    .bind(user.id)
    .all();

  const rows = pending?.results || [];
  if (!rows.length) {
    return c.json({ ok: true, activated: false, checked: 0 });
  }

  const isProd = (c.env.DOKU_IS_PROD || '').trim().toLowerCase() === 'true';
  const base = isProd ? 'https://api.doku.com' : 'https://api-sandbox.doku.com';
  let activatedOrderId = null;

  for (const row of rows) {
    const invoice = String(row.external_id);
    const target = `/orders/v1/status/${encodeURIComponent(invoice)}`;
    const now = Date.now();
    const requestId = `chk-${invoice}-${now}`;
    const timestamp = new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const signature = await buildDokuSignature({
      clientId,
      requestId,
      timestamp,
      target,
      rawBody: null,
      secretKey
    });

    const res = await fetch(`${base}${target}`, {
      method: 'GET',
      headers: {
        'Client-Id': clientId,
        'Request-Id': requestId,
        'Request-Timestamp': timestamp,
        Signature: signature
      }
    });
    const data = await res.json().catch(() => ({}));
    const status = String(data?.transaction?.status || '').toUpperCase();
    if (res.ok && status === 'SUCCESS') {
      await markPaidAndActivate(c.env.DB, invoice, data);
      activatedOrderId = invoice;
      break;
    }
  }

  return c.json({
    ok: true,
    activated: Boolean(activatedOrderId),
    orderId: activatedOrderId,
    checked: rows.length
  });
});
