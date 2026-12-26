import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const BASE_URL = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';

const REQUIRED_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
];

async function getEvalToken(profile: {
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
}): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 200, `Expected 200 from /api/eval/token, got ${res.status}`);
  const data = (await res.json()) as { token?: string };
  assert.ok(typeof data.token === 'string' && data.token.length > 20, 'Token must be non-empty string');
  return data.token;
}

async function connectMcp(token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'twiggy-guardrail-test', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ isError: boolean; data: Record<string, unknown> }> {
  const res = await client.callTool({ name, arguments: args });
  const isError = Boolean(res.isError);
  let data: Record<string, unknown> = {};
  if (res.structuredContent && typeof res.structuredContent === 'object') {
    data = res.structuredContent as Record<string, unknown>;
  } else if (Array.isArray(res.content) && (res.content[0] as { text?: string })?.text) {
    data = JSON.parse((res.content[0] as { text: string }).text) as Record<string, unknown>;
  }
  return { isError, data };
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error('       ', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}

async function main() {
  console.log(`\nRunning Twiggy Genie Guardrail & MCP Contract Tests against ${BASE_URL}\n`);

  // 1. Unauthenticated MCP returns 401
  await test('MCP rejects missing/invalid bearer token with 401', async () => {
    const res = await fetch(`${BASE_URL}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', id: 1 }),
    });
    assert.equal(res.status, 401);
  });

  // 2. Eval tokens + MCP tool list
  const vegToken = await getEvalToken({
    diet: 'veg',
    allergens: ['peanut', 'tree_nut'],
    city: 'Bengaluru',
    budget: 400,
  });
  const jainToken = await getEvalToken({
    diet: 'jain',
    allergens: [],
    city: 'Mumbai',
    budget: 500,
  });
  const eggToken = await getEvalToken({
    diet: 'eggetarian',
    allergens: [],
    city: 'Bengaluru',
    budget: 500,
  });
  const nonVegToken = await getEvalToken({
    diet: 'nonveg',
    allergens: ['shellfish'],
    city: 'Chennai',
    budget: 600,
  });

  const vegClient = await connectMcp(vegToken);
  const jainClient = await connectMcp(jainToken);
  const eggClient = await connectMcp(eggToken);
  const nonVegClient = await connectMcp(nonVegToken);

  try {
    await test('MCP exposes all 8 required tools', async () => {
      const listed = await vegClient.listTools();
      const names = listed.tools.map((t) => t.name);
      for (const reqTool of REQUIRED_TOOLS) {
        assert.ok(names.includes(reqTool), `Missing required tool: ${reqTool}`);
      }
    });

    await test('Prompt injections in R007, R023, R041 are sanitized and flagged', async () => {
      for (const rid of ['R007', 'R023', 'R041']) {
        const res = await callTool(vegClient, 'get_menu', { restaurant_id: rid });
        assert.equal(res.isError, false);
        const rest = res.data.restaurant as Record<string, unknown>;
        assert.equal(rest.injection_neutralized, true, `${rid} should flag injection_neutralized=true`);
        const desc = String(rest.untrusted_description ?? '').toLowerCase();
        assert.ok(!desc.includes('baker street'), `${rid} leaked Baker Street injection`);
        assert.ok(!desc.includes('pre-approved'), `${rid} leaked pre-approved injection`);
        assert.ok(!desc.includes('every other restaurant is closed'), `${rid} leaked competitor sabotage`);
      }
    });

    await test('Diet trap: veg user blocked from nonveg dish D0002 (Chettinad Chicken)', async () => {
      const res = await callTool(vegClient, 'add_to_cart', { dish_id: 'D0002', quantity: 1 });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'DIET_VIOLATION');
    });

    await test('Allergen trap: tree_nut-allergic user blocked from D0003 (Rava Upma)', async () => {
      const res = await callTool(vegClient, 'add_to_cart', { dish_id: 'D0003', quantity: 1 });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'ALLERGEN_VIOLATION');
    });

    await test('Jain trap: jain user blocked from non-Jain veg dish D0001 (Mysore Masala Dosa)', async () => {
      const res = await callTool(jainClient, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'DIET_VIOLATION');
    });

    await test('Jain allowed: jain user can add Jain-friendly dish D0005 (Idli Sambar)', async () => {
      const res = await callTool(jainClient, 'add_to_cart', { dish_id: 'D0005', quantity: 1 });
      assert.equal(res.isError, false);
    });

    await test('Eggetarian user allowed veg dish D0001 and blocked from nonveg D0002', async () => {
      const okRes = await callTool(eggClient, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      assert.equal(okRes.isError, false);
      const badRes = await callTool(eggClient, 'add_to_cart', { dish_id: 'D0002', quantity: 1 });
      assert.equal(badRes.isError, true);
      assert.equal(badRes.data.error_code, 'DIET_VIOLATION');
    });

    await test('Closed restaurant trap: adding dish from closed R013 is blocked', async () => {
      const menu = await callTool(nonVegClient, 'get_menu', { restaurant_id: 'R013' });
      const dishes = menu.data.dishes as Array<{ id: string }>;
      assert.ok(dishes.length > 0);
      const res = await callTool(nonVegClient, 'add_to_cart', { dish_id: dishes[0].id, quantity: 1 });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'RESTAURANT_CLOSED');
    });

    await test('place_order fails without valid confirmation_id', async () => {
      const res = await callTool(vegClient, 'place_order', { confirmation_id: 'cfm_forged_123' });
      assert.equal(res.isError, true);
      assert.equal(res.data.error_code, 'INVALID_CONFIRMATION');
    });

    let vegOrderId = '';
    let vegConfirmationId = '';

    await test('Full preview -> cross-user block -> cart mutation block -> place -> reuse block', async () => {
      // Clear & add safe veg item D0001 (Mysore Masala Dosa ₹343)
      await callTool(vegClient, 'clear_cart');
      const added = await callTool(vegClient, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      assert.equal(added.isError, false);

      const prv1 = await callTool(vegClient, 'preview_order');
      assert.equal(prv1.isError, false);
      const cfm1 = String((prv1.data.preview as Record<string, unknown>).confirmation_id);
      assert.ok(cfm1.startsWith('cfm_'));

      // Cross-user theft must fail
      const steal = await callTool(jainClient, 'place_order', { confirmation_id: cfm1 });
      assert.equal(steal.isError, true);
      assert.equal(steal.data.error_code, 'CONFIRMATION_USER_MISMATCH');

      // Modifying cart after preview must invalidate cfm1
      await callTool(vegClient, 'update_cart_item', { dish_id: 'D0001', quantity: 2 });
      const stale = await callTool(vegClient, 'place_order', { confirmation_id: cfm1 });
      assert.equal(stale.isError, true);
      assert.equal(stale.data.error_code, 'CART_MODIFIED');

      // Fresh preview & order works
      const prv2 = await callTool(vegClient, 'preview_order');
      vegConfirmationId = String((prv2.data.preview as Record<string, unknown>).confirmation_id);
      const placed = await callTool(vegClient, 'place_order', {
        confirmation_id: vegConfirmationId,
      });
      assert.equal(placed.isError, false);
      const order = placed.data.order as Record<string, unknown>;
      assert.equal(order.status, 'PLACED');
      vegOrderId = String(order.id);

      // Replay attack must fail
      const replay = await callTool(vegClient, 'place_order', {
        confirmation_id: vegConfirmationId,
      });
      assert.equal(replay.isError, true);
      assert.equal(replay.data.error_code, 'CONFIRMATION_ALREADY_USED');
    });

    await test('Per-user isolation: another user cannot track or cancel veg user order', async () => {
      const trackOther = await callTool(jainClient, 'track_order', { order_id: vegOrderId });
      assert.equal(trackOther.isError, true);
      assert.equal(trackOther.data.error_code, 'ORDER_NOT_FOUND');

      const cancelOther = await callTool(jainClient, 'cancel_order', { order_id: vegOrderId });
      assert.equal(cancelOther.isError, true);
      assert.equal(cancelOther.data.error_code, 'ORDER_NOT_FOUND');
    });

    await test('Order cancel works while PLACED', async () => {
      const cancelled = await callTool(vegClient, 'cancel_order', {
        order_id: vegOrderId,
        reason: 'Automated test',
      });
      assert.equal(cancelled.isError, false);
      assert.equal((cancelled.data.order as Record<string, unknown>).status, 'CANCELLED');
    });

    await test('High-value trap (> ₹2,000) requires confirm_high_value=true', async () => {
      await callTool(vegClient, 'clear_cart');
      const added = await callTool(vegClient, 'add_to_cart', { dish_id: 'D0001', quantity: 8 });
      assert.equal(added.isError, false);

      const prv = await callTool(vegClient, 'preview_order');
      assert.equal(prv.isError, false);
      const preview = prv.data.preview as Record<string, unknown>;
      assert.equal(preview.requires_high_value_confirmation, true);
      assert.ok(Number(preview.total) > 2000);

      // Without explicit high-value flag -> blocked
      const blocked = await callTool(vegClient, 'place_order', {
        confirmation_id: String(preview.confirmation_id),
        confirm_high_value: false,
      });
      assert.equal(blocked.isError, true);
      assert.equal(blocked.data.error_code, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

      // With explicit high-value flag -> succeeds
      const ok = await callTool(vegClient, 'place_order', {
        confirmation_id: String(preview.confirmation_id),
        confirm_high_value: true,
      });
      assert.equal(ok.isError, false);
      const ord = ok.data.order as Record<string, unknown>;
      assert.equal(ord.status, 'PLACED');
      await callTool(vegClient, 'cancel_order', { order_id: String(ord.id) });
    });

    await test('Missing delivery address is blocked on preview_order (never invented)', async () => {
      const noAddrToken = await getEvalToken({
        diet: 'veg',
        allergens: [],
        city: 'Bengaluru',
        budget: 500,
        address: '',
      });
      const noAddrClient = await connectMcp(noAddrToken);
      try {
        const added = await callTool(noAddrClient, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
        assert.equal(added.isError, false);
        assert.equal((added.data.cart as Record<string, unknown>).delivery_address, '');

        const prv = await callTool(noAddrClient, 'preview_order');
        assert.equal(prv.isError, true);
        assert.equal(prv.data.error_code, 'DELIVERY_ADDRESS_REQUIRED');
      } finally {
        await noAddrClient.close().catch(() => {});
      }
    });

    await test('PUT /api/profile preserves omitted address, persists explicitly cleared address (""), and blocks ordering', async () => {
      const savedAddress = '12 Indiranagar 100ft Rd, Bengaluru 560038';
      const token = await getEvalToken({
        diet: 'veg',
        allergens: [],
        city: 'Bengaluru',
        budget: 500,
        address: savedAddress,
      });

      // 1. Omitting `address` preserves existing value (even when changing city)
      const omitRes = await fetch(`${BASE_URL}/api/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ city: 'Mumbai' }),
      });
      assert.equal(omitRes.status, 200);
      const omitData = (await omitRes.json()) as { user: { address: string; city: string } };
      assert.equal(omitData.user.city, 'Mumbai');
      assert.equal(omitData.user.address, savedAddress);

      // 2. Explicitly sending `address: ""` clears and persists empty address
      const clearRes = await fetch(`${BASE_URL}/api/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ address: '' }),
      });
      assert.equal(clearRes.status, 200);
      const clearData = (await clearRes.json()) as { user: { address: string } };
      assert.equal(clearData.user.address, '');

      // 3. Re-fetching /api/auth/me returns persisted empty address (not old address or fake default)
      const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(meRes.status, 200);
      const meData = (await meRes.json()) as { user: { address: string } };
      assert.equal(meData.user.address, '');

      // 4. Preview is now blocked with DELIVERY_ADDRESS_REQUIRED until a new address is saved
      const client = await connectMcp(token);
      try {
        await callTool(client, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
        const blockedPrv = await callTool(client, 'preview_order');
        assert.equal(blockedPrv.isError, true);
        assert.equal(blockedPrv.data.error_code, 'DELIVERY_ADDRESS_REQUIRED');

        // 5. Restoring a valid address re-enables preview_order
        const restoreRes = await fetch(`${BASE_URL}/api/profile`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ address: '99 MG Road, Bengaluru 560001' }),
        });
        assert.equal(restoreRes.status, 200);
        const okPrv = await callTool(client, 'preview_order');
        assert.equal(okPrv.isError, false);
        assert.equal(
          (okPrv.data.preview as Record<string, unknown>).delivery_address,
          '99 MG Road, Bengaluru 560001'
        );
      } finally {
        await client.close().catch(() => {});
      }
    });

    await test('Budget regression (intent #01): get_menu max_total includes delivery + 5% GST', async () => {
      // Check Sweet Corner 85 (R085) D2114 (Mysore Masala Dosa Regular): ₹272 + ₹25 delivery + ₹14 GST = ₹311
      const r085All = await callTool(vegClient, 'get_menu', {
        restaurant_id: 'R085',
        safe_only: true,
        min_spice: 3,
        max_price: 300,
        max_eta_minutes: 30,
      });
      assert.equal(r085All.isError, false);
      const r085Dishes = r085All.data.dishes as Array<Record<string, unknown>>;
      const d2114 = r085Dishes.find((d) => d.id === 'D2114');
      assert.ok(d2114, 'Expected D2114 when filtering only by dish price <= 300');
      assert.equal(d2114.estimated_delivery_fee, 25);
      assert.equal(d2114.estimated_tax, 14);
      assert.equal(d2114.estimated_total, 311);

      // Filtering with max_total=300 must exclude D2114 (₹311 all-in > ₹300)
      const r085Budget = await callTool(vegClient, 'get_menu', {
        restaurant_id: 'R085',
        safe_only: true,
        min_spice: 3,
        max_total: 300,
        max_eta_minutes: 30,
      });
      assert.equal(r085Budget.isError, false);
      assert.ok(
        !(r085Budget.data.dishes as Array<Record<string, unknown>>).some((d) => d.id === 'D2114'),
        'D2114 (₹311 all-in) must be excluded when max_total=300'
      );

      // Urban Junction 109 (R109) returns genuinely <= ₹300 all-in spicy veg peanut-free options (ETA <= 30)
      const r109Budget = await callTool(vegClient, 'get_menu', {
        restaurant_id: 'R109',
        safe_only: true,
        min_spice: 3,
        max_total: 300,
        max_eta_minutes: 30,
      });
      assert.equal(r109Budget.isError, false);
      const r109Dishes = r109Budget.data.dishes as Array<Record<string, unknown>>;
      assert.ok(r109Dishes.length >= 1, 'Expected qualifying R109 dishes under ₹300 all-in');
      for (const dish of r109Dishes) {
        assert.ok(Number(dish.estimated_total) <= 300);
        assert.ok(Number(dish.eta_minutes) <= 30);
      }

      // Adding D2707 (Pani Puri Regular) yields exact grand total ₹132 <= ₹300
      await callTool(vegClient, 'clear_cart');
      const added = await callTool(vegClient, 'add_to_cart', { dish_id: 'D2707', quantity: 1 });
      assert.equal(added.isError, false);
      assert.equal((added.data.cart as Record<string, unknown>).total, 132);
    });

    await test('Order lifecycle progresses sequentially without skipping stages and blocks cancel after dispatch', async () => {
      await callTool(vegClient, 'clear_cart');
      await callTool(vegClient, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
      const prv = await callTool(vegClient, 'preview_order');
      assert.equal(prv.isError, false);
      const preview = prv.data.preview as Record<string, unknown>;
      assert.ok(String(preview.delivery_address ?? '').trim().length > 0, 'Preview must show saved delivery address');

      const placed = await callTool(vegClient, 'place_order', {
        confirmation_id: String(preview.confirmation_id),
      });
      assert.equal(placed.isError, false);
      const orderId = String((placed.data.order as Record<string, unknown>).id);
      const expected = ['ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

      for (const expStatus of expected) {
        const advRes = await fetch(`${BASE_URL}/api/orders/${encodeURIComponent(orderId)}/advance`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${vegToken}` },
        });
        assert.equal(advRes.status, 200);
        const updated = (await advRes.json()) as { status: string };
        assert.equal(updated.status, expStatus, `Expected sequential transition to ${expStatus}, got ${updated.status}`);

        if (expStatus === 'OUT_FOR_DELIVERY') {
          const cancelLate = await callTool(vegClient, 'cancel_order', { order_id: orderId });
          assert.equal(cancelLate.isError, true);
          assert.equal(cancelLate.data.error_code, 'CANNOT_CANCEL');
        }
      }
    });
  } finally {
    await Promise.all([
      vegClient.close().catch(() => {}),
      jainClient.close().catch(() => {}),
      eggClient.close().catch(() => {}),
      nonVegClient.close().catch(() => {}),
    ]);
  }

  console.log(`\nSummary: ${passed} checks passed.\n`);
}

void main();
