import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { bearerAuth } from 'hono/bearer-auth';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { HTTPException } from 'hono/http-exception';
import { hotUpdater } from './hotUpdater.ts';

const token = process.env.HOT_UPDATER_ADMIN_TOKEN;
if (!token || token.length < 48) throw new Error('A strong OTA admin token is required');
const app = new Hono();
app.use('*', secureHeaders(), bodyLimit({ maxSize: 1024 * 1024 }));
app.use('/updates/admin', bearerAuth({ token }));
app.use('/updates/admin/*', bearerAuth({ token }));
app.mount('/updates/admin', hotUpdater.handlers.admin);
app.mount('/updates', hotUpdater.handlers.client);
app.onError(error => error instanceof HTTPException ? error.getResponse() : Response.json({ error: 'Update service unavailable' }, { status: 503 }));
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 4200 });
