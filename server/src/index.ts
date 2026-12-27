import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  createEvalUserWithToken,
  createUser,
  extractBearerToken,
  getUserByToken,
  loginUser,
  requireAuth,
  revokeSessionToken,
  updateUserProfile,
} from './auth.js';
import { runGenieTurn } from './agent.js';
import {
  addGroupOrderItem,
  addToCart,
  cancelOrder,
  clearCart,
  compareFoodOptions,
  createGroupOrder,
  findSafeDishesAcrossCity,
  getCart,
  getContextualSuggestions,
  getGroupOrder,
  getRestaurantMenu,
  getUserPreferencesAndUsuals,
  listOrders,
  mergeGroupOrderToCart,
  placeOrder,
  previewOrder,
  removeFromCart,
  searchRestaurants,
  trackOrder,
  updateCartItem,
} from './commerce.js';
import { CITIES, CONFIG, getActiveLlmProvider } from './config.js';
import { connectDb, getActiveMongoUri, redactMongoUri } from './db.js';
import { handleMcpHttpRequest } from './mcp.js';
import { ConversationModel, DishModel, MessageModel, RestaurantModel } from './models.js';
import { seedDatabase } from './seed.js';
import { orderSimulator } from './simulator.js';
import {
  AppError,
  EvalTokenSchema,
  LoginSchema,
  ProfileUpdateSchema,
  SignupSchema,
  type OrderView,
} from './types.js';

export function createApp(options?: { mcpLoopbackUrl?: string }) {
  const app = express();
  app.use(
    cors({
      origin: CONFIG.corsOrigin === '*' ? true : CONFIG.corsOrigin.split(','),
      credentials: true,
      exposedHeaders: ['mcp-session-id'],
    })
  );
  app.use(express.json({ limit: '2mb' }));

  // Health & meta
  app.get('/api/health', async (_req, res, next) => {
    try {
      const [restaurants, dishes] = await Promise.all([
        RestaurantModel.countDocuments(),
        DishModel.countDocuments(),
      ]);
      const llm = getActiveLlmProvider();
      res.json({
        status: 'ok',
        service: 'twiggy-genie',
        database: 'mongodb',
        restaurants,
        dishes,
        cities: Object.keys(CITIES),
        mcp_endpoint: '/mcp',
        agent_engine: llm,
      });
    } catch (err) {
      next(err);
    }
  });

  // ===== Required Contract: POST /api/eval/token =====
  app.post('/api/eval/token', async (req, res, next) => {
    try {
      const parsed = EvalTokenSchema.parse(req.body || {});
      const { user, token } = await createEvalUserWithToken({
        diet: parsed.diet,
        allergens: parsed.allergens,
        city: parsed.city,
        budget: parsed.budget,
        address: parsed.address,
        name: parsed.name,
      });
      res.status(201).json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  // ===== Remote Streamable HTTP MCP Endpoint =====
  app.all('/mcp', async (req, res) => {
    await handleMcpHttpRequest(req, res);
  });

  // ===== Auth & Profile =====
  app.post('/api/auth/signup', async (req, res, next) => {
    try {
      const parsed = SignupSchema.parse(req.body);
      const { user, token } = await createUser({
        name: parsed.name,
        email: parsed.email,
        password: parsed.password,
        address: parsed.address,
        city: parsed.city,
        diet: parsed.diet,
        allergens: parsed.allergens,
        default_budget: parsed.default_budget ?? parsed.budget ?? 500,
      });
      res.status(201).json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const parsed = LoginSchema.parse(req.body);
      const { user, token } = await loginUser(parsed.email, parsed.password);
      res.json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req, res, next) => {
    try {
      if (req.bearerToken) await revokeSessionToken(req.bearerToken);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  app.put('/api/auth/profile', requireAuth, async (req, res, next) => {
    try {
      const parsed = ProfileUpdateSchema.parse(req.body);
      const updated = await updateUserProfile(req.user!.id, {
        name: parsed.name,
        address: parsed.address,
        city: parsed.city,
        lat: parsed.lat,
        lng: parsed.lng,
        diet: parsed.diet,
        allergens: parsed.allergens,
        default_budget: parsed.default_budget ?? parsed.budget,
      });
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  // ===== Commerce API: Restaurants & Menus =====
  app.get('/api/restaurants', requireAuth, async (req, res, next) => {
    try {
      const q = req.query;
      const restaurants = await searchRestaurants(req.user!, {
        city: typeof q.city === 'string' ? q.city : undefined,
        query: typeof q.query === 'string' ? q.query : typeof q.q === 'string' ? q.q : undefined,
        cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
        veg_only: q.veg_only === 'true' || q.veg === 'true',
        jain_only: q.jain_only === 'true' || q.jain === 'true',
        max_price: q.max_price ? Number(q.max_price) : undefined,
        min_rating: q.min_rating ? Number(q.min_rating) : undefined,
        max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : q.max_eta ? Number(q.max_eta) : undefined,
        min_spice_level: q.min_spice_level ? Number(q.min_spice_level) : undefined,
        max_spice_level: q.max_spice_level ? Number(q.max_spice_level) : undefined,
        open_only: q.open_only === 'true',
        respect_user_profile: q.respect_user_profile !== 'false',
        limit: q.limit ? Number(q.limit) : 40,
      });
      res.json({ count: restaurants.length, restaurants });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/restaurants/:id/menu', requireAuth, async (req, res, next) => {
    try {
      const q = req.query;
      const result = await getRestaurantMenu(req.user!, String(req.params.id), {
        only_safe: q.only_safe === 'true',
        veg_only: q.veg_only === 'true',
        jain_only: q.jain_only === 'true',
        max_price: q.max_price ? Number(q.max_price) : undefined,
        min_spice_level: q.min_spice_level ? Number(q.min_spice_level) : undefined,
        max_spice_level: q.max_spice_level ? Number(q.max_spice_level) : undefined,
        max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
        query: typeof q.query === 'string' ? q.query : undefined,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/dishes/search', requireAuth, async (req, res, next) => {
    try {
      const q = req.query;
      const dishes = await findSafeDishesAcrossCity(req.user!, {
        city: typeof q.city === 'string' ? q.city : undefined,
        query: typeof q.query === 'string' ? q.query : undefined,
        cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
        max_price: q.max_price ? Number(q.max_price) : undefined,
        max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
        min_spice_level: q.min_spice_level ? Number(q.min_spice_level) : undefined,
        max_spice_level: q.max_spice_level ? Number(q.max_spice_level) : undefined,
        veg_only: q.veg_only === 'true',
        jain_only: q.jain_only === 'true',
        limit: q.limit ? Number(q.limit) : 20,
      });
      res.json({ count: dishes.length, dishes });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/compare', requireAuth, async (req, res, next) => {
    try {
      const b = req.body || {};
      const result = await compareFoodOptions(req.user!, {
        query: typeof b.query === 'string' ? b.query : undefined,
        cuisine: typeof b.cuisine === 'string' ? b.cuisine : undefined,
        city: typeof b.city === 'string' ? b.city : undefined,
        address: typeof b.address === 'string' ? b.address : undefined,
        lat: typeof b.lat === 'number' ? b.lat : undefined,
        lng: typeof b.lng === 'number' ? b.lng : undefined,
        max_price: typeof b.max_price === 'number' ? b.max_price : undefined,
        max_eta_minutes: typeof b.max_eta_minutes === 'number' ? b.max_eta_minutes : undefined,
        veg_only: Boolean(b.veg_only),
        jain_only: Boolean(b.jain_only),
        quantity: typeof b.quantity === 'number' ? b.quantity : 1,
        limit: typeof b.limit === 'number' ? b.limit : 5,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // ===== Cart =====
  app.get('/api/cart', requireAuth, async (req, res, next) => {
    try {
      res.json({ cart: await getCart(req.user!) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/cart/items', requireAuth, async (req, res, next) => {
    try {
      const dishId = String(req.body?.dish_id || '');
      const quantity = Number(req.body?.quantity ?? 1);
      const replaceExisting = Boolean(req.body?.replace_existing_cart);
      const cart = await addToCart(req.user!, dishId, quantity, { replace_existing_cart: replaceExisting });
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/cart/items/:dishId', requireAuth, async (req, res, next) => {
    try {
      const quantity = Number(req.body?.quantity);
      const cart = await updateCartItem(req.user!, String(req.params.dishId), quantity);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/cart/items/:dishId', requireAuth, async (req, res, next) => {
    try {
      const cart = await removeFromCart(req.user!, String(req.params.dishId));
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/cart', requireAuth, async (req, res, next) => {
    try {
      res.json({ cart: await clearCart(req.user!) });
    } catch (err) {
      next(err);
    }
  });

  // ===== Orders & Live SSE Tracking (G3) =====
  app.post('/api/orders/preview', requireAuth, async (req, res, next) => {
    try {
      res.json(await previewOrder(req.user!));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders', requireAuth, async (req, res, next) => {
    try {
      const confirmationId = String(req.body?.confirmation_id || '');
      const highValueConfirmed = Boolean(req.body?.high_value_confirmed);
      const order = await placeOrder(req.user!, confirmationId, { high_value_confirmed: highValueConfirmed });
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders', requireAuth, async (req, res, next) => {
    try {
      res.json({ orders: await listOrders(req.user!) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders/stream', async (req, res) => {
    try {
      const token = extractBearerToken(req);
      const user = token ? await getUserByToken(token) : null;
      if (!user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid token' } });
        return;
      }
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const send = (order: OrderView) => {
        res.write(`event: order_update\ndata: ${JSON.stringify(order)}\n\n`);
      };

      const handler = (order: OrderView) => send(order);
      orderSimulator.on(`user:${user.id}`, handler);
      const keepAlive = setInterval(() => {
        res.write(': ping\n\n');
      }, 15000);

      req.on('close', () => {
        clearInterval(keepAlive);
        orderSimulator.off(`user:${user.id}`, handler);
      });
    } catch {
      if (!res.headersSent) {
        res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Stream initialization failed' } });
      }
    }
  });

  app.get('/api/orders/:id', requireAuth, async (req, res, next) => {
    try {
      res.json({ order: await trackOrder(req.user!, String(req.params.id)) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders/:id/cancel', requireAuth, async (req, res, next) => {
    try {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
      res.json({ order: await cancelOrder(req.user!, String(req.params.id), reason) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders/:id/advance', requireAuth, async (req, res, next) => {
    try {
      // Verify ownership first
      await trackOrder(req.user!, String(req.params.id));
      const advanced = await orderSimulator.advance(String(req.params.id));
      res.json({ order: advanced || (await trackOrder(req.user!, String(req.params.id))) });
    } catch (err) {
      next(err);
    }
  });

  // ===== Preferences & Suggestions (G2 + Bonus) =====
  app.get('/api/preferences', requireAuth, async (req, res, next) => {
    try {
      res.json(await getUserPreferencesAndUsuals(req.user!));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/suggestions', requireAuth, async (req, res, next) => {
    try {
      res.json(await getContextualSuggestions(req.user!));
    } catch (err) {
      next(err);
    }
  });

  // ===== Bonus: Group Orders =====
  app.post('/api/groups', requireAuth, async (req, res, next) => {
    try {
      const group = await createGroupOrder(
        req.user!,
        String(req.body?.restaurant_id || ''),
        typeof req.body?.title === 'string' ? req.body.title : undefined
      );
      res.status(201).json({ group });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/groups/:code', async (req, res, next) => {
    try {
      const group = await getGroupOrder(String(req.params.code));
      const dishDocs = await DishModel.find({ restaurantId: group.restaurant_id })
        .sort({ rating: -1 })
        .lean();
      const dishes = dishDocs.map((d) => ({
        id: d.id,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: Boolean(d.jainFriendly),
        spice_level: d.spiceLevel,
        allergens: d.allergens || [],
        price: d.price,
        prep_minutes: d.prepMinutes,
        rating: d.rating,
      }));
      res.json({ group, menu: dishes });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups/:code/items', async (req, res, next) => {
    try {
      const group = await addGroupOrderItem(
        String(req.params.code),
        String(req.body?.participant_name || 'Friend'),
        String(req.body?.dish_id || ''),
        Number(req.body?.quantity ?? 1)
      );
      res.status(201).json({ group });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/groups/:code/merge', requireAuth, async (req, res, next) => {
    try {
      const result = await mergeGroupOrderToCart(req.user!, String(req.params.code));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // ===== Genie Streaming Agent Chat (G1 + M4) =====
  app.get('/api/conversations', requireAuth, async (req, res, next) => {
    try {
      const convDocs = await ConversationModel.find({ userId: req.user!.id })
        .sort({ updatedAt: -1 })
        .limit(20)
        .lean();
      const convs = convDocs.map((c) => ({
        id: c.id,
        title: c.title,
        created_at: c.createdAt instanceof Date ? c.createdAt.toISOString() : String(c.createdAt),
        updated_at: c.updatedAt instanceof Date ? c.updatedAt.toISOString() : String(c.updatedAt),
      }));
      res.json({ conversations: convs });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/conversations/:id/messages', requireAuth, async (req, res, next) => {
    try {
      const conv = await ConversationModel.findOne({
        id: String(req.params.id),
        userId: req.user!.id,
      }).lean();
      if (!conv) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Conversation not found' } });
        return;
      }
      const msgDocs = await MessageModel.find({ conversationId: conv.id })
        .sort({ createdAt: 1 })
        .lean();
      const msgs = msgDocs.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        tool_trace: m.toolTrace || [],
        metadata: m.metadata || {},
        created_at: m.createdAt instanceof Date ? m.createdAt.toISOString() : String(m.createdAt),
      }));
      res.json({ conversation: { id: conv.id, title: conv.title }, messages: msgs });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chat', requireAuth, async (req, res, next) => {
    const message = String(req.body?.message || '').trim();
    const conversationId = typeof req.body?.conversation_id === 'string' ? req.body.conversation_id : undefined;
    const stream = req.body?.stream !== false;

    if (!message) {
      res.status(400).json({ error: { code: 'EMPTY_MESSAGE', message: 'Message cannot be empty.' } });
      return;
    }

    const protocol = req.protocol || 'http';
    const host = req.get('host') || `127.0.0.1:${CONFIG.port}`;
    const mcpUrl = options?.mcpLoopbackUrl || `${protocol}://${host}/mcp`;

    if (!stream) {
      try {
        const result = await runGenieTurn({
          user: req.user!,
          bearerToken: req.bearerToken!,
          mcpUrl,
          conversationId,
          message,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
      return;
    }

    // SSE Streaming response
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      const result = await runGenieTurn({
        user: req.user!,
        bearerToken: req.bearerToken!,
        mcpUrl,
        conversationId,
        message,
        callbacks: {
          onToken: (chunk) => sendEvent('token', { chunk }),
          onToolCall: (evt) => sendEvent('tool_call', evt),
          onToolResult: (evt) => sendEvent('tool_result', evt),
          onCartUpdate: (cart) => sendEvent('cart_update', { cart }),
          onOrderCreated: (order) => sendEvent('order_created', { order }),
        },
      });
      sendEvent('done', {
        conversation_id: result.conversation_id,
        reply: result.reply,
        tool_trace: result.tool_trace,
        cart: result.cart,
        order: result.order,
        comparison: result.comparison,
        order_preview: result.order_preview,
        provider: result.provider,
        model: result.model,
        usage: result.usage,
      });
    } catch (err) {
      sendEvent('error', {
        message: err instanceof Error ? err.message : 'Agent error',
      });
    } finally {
      res.end();
    }
  });

  // ===== Serve Built Web App (Single-Origin Production) =====
  if (fs.existsSync(CONFIG.webDistDir)) {
    app.use(express.static(CONFIG.webDistDir));
    app.get(/^\/(?!api|mcp).*/, (_req, res) => {
      res.sendFile(path.join(CONFIG.webDistDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Twiggy Genie API & MCP Server',
        database: 'mongodb',
        mcp_endpoint: '/mcp',
        eval_token_endpoint: 'POST /api/eval/token',
        health: '/api/health',
      });
    });
  }

  // Error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
      return;
    }
    if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'ZodError') {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request payload',
          details: (err as { issues?: unknown }).issues,
        },
      });
      return;
    }
    console.error('[Twiggy Error]', err);
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected server error',
      },
    });
  });

  return app;
}

export async function startServer(port = CONFIG.port) {
  await connectDb();
  await seedDatabase({ quiet: false });
  const app = createApp();
  const server = http.createServer(app);
  server.listen(port, () => {
    const llm = getActiveLlmProvider();
    console.log(`Twiggy server running at http://localhost:${port}`);
    console.log(`  Database:                     ${redactMongoUri(getActiveMongoUri())}`);
    console.log(`  MCP Streamable HTTP endpoint: http://localhost:${port}/mcp`);
    console.log(`  Eval token endpoint:          POST http://localhost:${port}/api/eval/token`);
    console.log(`  Genie agent engine:           ${llm.provider} (${llm.model})`);
  });
  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).includes('index.');
if (isMain) {
  startServer().catch((err) => {
    console.error('Failed to start Twiggy server:', err);
    process.exit(1);
  });
}
