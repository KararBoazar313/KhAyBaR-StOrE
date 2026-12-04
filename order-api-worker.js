/**
 * معاملات خيبر — Cloudflare Worker + D1
 * TEST MODE ONLY: no real payment or supplier fulfillment is enabled.
 * Bindings: DB (D1). Variables: ALLOWED_ORIGIN. Secret: ADMIN_TOKEN.
 */
const json = (data, status = 200, origin = '*') => new Response(JSON.stringify(data), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': origin,
    'vary': 'Origin',
    'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
    'access-control-allow-headers': 'Content-Type,Authorization'
  }
});
const clean = (v, max = 120) => String(v ?? '').trim().slice(0, max);
const makeId = () => 'KHK-' + crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase();
const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
};
const sha256 = async value => {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
};
const authorized = (request, env) => {
  const supplied = request.headers.get('Authorization') || '';
  return Boolean(env.ADMIN_TOKEN) && supplied === 'Bearer ' + env.ADMIN_TOKEN;
};

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = env.ALLOWED_ORIGIN || 'https://kararboazar313.github.io';
    if (origin && origin !== allowed) return json({ error: 'Origin not allowed' }, 403, allowed);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      'access-control-allow-origin': allowed,
      'vary': 'Origin',
      'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
      'access-control-allow-headers': 'Content-Type,Authorization'
    }});
    if (!env.DB) return json({ error: 'D1 binding DB is not configured' }, 503, allowed);

    const url = new URL(request.url);
    if (url.pathname === '/health' && request.method === 'GET') {
      return json({ ok: true, mode: 'TEST_ONLY', payments: 'disabled', fulfillment: 'disabled' }, 200, allowed);
    }

    if (url.pathname === '/orders' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400, allowed); }
      const product = clean(body.product, 100);
      const buyer = clean(body.buyer, 80);
      const playerId = clean(body.playerId, 100);
      const sku = clean(body.sku, 80);
      if (!product || !buyer || !playerId || !sku) {
        return json({ error: 'product, buyer, playerId and sku are required' }, 400, allowed);
      }

      // TEST display only. Never use client-supplied amount to charge or fulfill.
      const id = makeId();
      const trackingToken = randomToken();
      const trackingHash = await sha256(trackingToken);
      const now = new Date().toISOString();
      await env.DB.prepare(`
        INSERT INTO orders (id, tracking_hash, sku, product, buyer, player_id, display_amount, currency, payment_status, fulfillment_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'IRR', 'TEST_ONLY', 'NOT_STARTED', ?, ?)
      `).bind(id, trackingHash, sku, product, buyer, playerId, Math.max(0, Math.floor(Number(body.amount) || 0)), now, now).run();

      // The tracking token is returned once. Store only its SHA-256 hash.
      return json({
        id,
        trackingToken,
        paymentStatus: 'TEST_ONLY',
        fulfillmentStatus: 'NOT_STARTED',
        message: 'Test order created. No payment was collected.'
      }, 201, allowed);
    }

    if (url.pathname === '/admin/orders' && request.method === 'GET') {
      if (!authorized(request, env)) return json({ error: 'Unauthorized' }, 401, allowed);
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50));
      const rows = await env.DB.prepare(
        'SELECT id, sku, product, buyer, player_id, display_amount, currency, payment_status, fulfillment_status, created_at, updated_at FROM orders ORDER BY created_at DESC LIMIT ?'
      ).bind(limit).all();
      return json({ mode: 'TEST_ONLY', orders: rows.results || [] }, 200, allowed);
    }

    const orderMatch = url.pathname.match(/^\/orders\/([A-Z0-9-]{8,40})$/);
    if (orderMatch && request.method === 'GET') {
      const token = clean(url.searchParams.get('token'), 100);
      if (!token) return json({ error: 'Tracking token required' }, 401, allowed);
      const tokenHash = await sha256(token);
      const row = await env.DB.prepare(
        'SELECT id, sku, product, display_amount, currency, payment_status, fulfillment_status, created_at, updated_at FROM orders WHERE id = ? AND tracking_hash = ?'
      ).bind(orderMatch[1], tokenHash).first();
      return row ? json({ order: row }, 200, allowed) : json({ error: 'Order not found' }, 404, allowed);
    }

    const adminMatch = url.pathname.match(/^\/admin\/orders\/([A-Z0-9-]{8,40})$/);
    if (adminMatch && request.method === 'PATCH') {
      if (!authorized(request, env)) return json({ error: 'Unauthorized' }, 401, allowed);
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400, allowed); }
      // "PAID" is intentionally not accepted. Real payment status must come from a verified provider webhook.
      const allowedPayment = ['PENDING_REVIEW', 'FAILED', 'REFUNDED'];
      const allowedFulfillment = ['WAITING_SUPPLIER', 'PROCESSING', 'DELIVERED', 'FAILED'];
      const payment = clean(body.paymentStatus, 30);
      const fulfillment = clean(body.fulfillmentStatus, 30);
      if (!allowedPayment.includes(payment) && !allowedFulfillment.includes(fulfillment)) {
        return json({ error: 'No valid status supplied' }, 400, allowed);
      }
      const now = new Date().toISOString();
      if (allowedPayment.includes(payment)) {
        await env.DB.prepare('UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?')
          .bind(payment, now, adminMatch[1]).run();
      }
      if (allowedFulfillment.includes(fulfillment)) {
        await env.DB.prepare('UPDATE orders SET fulfillment_status = ?, updated_at = ? WHERE id = ?')
          .bind(fulfillment, now, adminMatch[1]).run();
      }
      const row = await env.DB.prepare('SELECT id, payment_status, fulfillment_status, updated_at FROM orders WHERE id = ?')
        .bind(adminMatch[1]).first();
      return row ? json({ order: row }, 200, allowed) : json({ error: 'Order not found' }, 404, allowed);
    }

    return json({ error: 'Not found' }, 404, allowed);
  }
};
