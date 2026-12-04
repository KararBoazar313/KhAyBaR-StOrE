/**
 * معاملات خيبر — order API scaffold (TEST MODE ONLY)
 * Cloudflare Worker + D1. No real payment or supplier fulfillment is enabled.
 * Required bindings: DB (D1). Optional vars: ALLOWED_ORIGIN.
 * Required secret for admin actions: ADMIN_TOKEN.
 */
const json = (data, status = 200, origin = '*') => new Response(JSON.stringify(data), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
    'access-control-allow-headers': 'Content-Type,Authorization'
  }
});
const clean = (v, max = 120) => String(v ?? '').trim().slice(0, max);
const makeId = () => 'KHK-' + crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = env.ALLOWED_ORIGIN || 'https://kararboazar313.github.io';
    if (origin && origin !== allowed) return json({ error: 'Origin not allowed' }, 403, allowed);
    if (request.method === 'OPTIONS') return new Response(null, { headers: {
      'access-control-allow-origin': allowed,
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
      // Client-supplied amount is stored for TEST display only; never use it to charge or fulfill.
      const id = makeId();
      const now = new Date().toISOString();
      await env.DB.prepare(`
        INSERT INTO orders (id, sku, product, buyer, player_id, display_amount, currency, payment_status, fulfillment_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'IRR', 'TEST_ONLY', 'NOT_STARTED', ?, ?)
      `).bind(id, sku, product, buyer, playerId, Math.max(0, Math.floor(Number(body.amount) || 0)), now, now).run();
      return json({ id, paymentStatus: 'TEST_ONLY', fulfillmentStatus: 'NOT_STARTED', message: 'Test order created. No payment was collected.' }, 201, allowed);
    }

    // Protected admin order list. This endpoint remains TEST_ONLY.
    if (url.pathname === '/admin/orders' && request.method === 'GET') {
      const token = request.headers.get('Authorization') || '';
      if (!env.ADMIN_TOKEN || token !== 'Bearer ' + env.ADMIN_TOKEN) {
        return json({ error: 'Unauthorized' }, 401, allowed);
      }
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50));
      const rows = await env.DB.prepare(
        'SELECT id, sku, product, buyer, player_id, display_amount, currency, payment_status, fulfillment_status, created_at, updated_at FROM orders ORDER BY created_at DESC LIMIT ?'
      ).bind(limit).all();
      return json({ mode: 'TEST_ONLY', orders: rows.results || [] }, 200, allowed);
    }

    const orderMatch = url.pathname.match(/^\/orders\/([A-Z0-9-]{8,40})$/);
    if (orderMatch && request.method === 'GET') {
      const row = await env.DB.prepare(
        'SELECT id, sku, product, display_amount, currency, payment_status, fulfillment_status, created_at, updated_at FROM orders WHERE id = ?'
      ).bind(orderMatch[1]).first();
      return row ? json({ order: row }, 200, allowed) : json({ error: 'Order not found' }, 404, allowed);
    }

    const adminMatch = url.pathname.match(/^\/admin\/orders\/([A-Z0-9-]{8,40})$/);
    if (adminMatch && request.method === 'PATCH') {
      const token = request.headers.get('Authorization') || '';
      if (!env.ADMIN_TOKEN || token !== 'Bearer ' + env.ADMIN_TOKEN) {
        return json({ error: 'Unauthorized' }, 401, allowed);
      }
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400, allowed); }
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
