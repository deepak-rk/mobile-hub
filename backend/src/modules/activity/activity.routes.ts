import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { listActivity, markSeen, unreadFor } from './activity.service';
import { ValidationError } from '../../common/errors/app-error';

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  before: z.coerce.date().optional(),
  notifyOnly: z.enum(['true', 'false']).optional(),
  machineId: z.string().min(1).optional(),
  deviceUdid: z.string().min(1).optional(),
});

const seenBody = z.object({ at: z.coerce.date() }).strict();

export const activityRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', { preHandler: app.authenticate }, async (req) => {
    const q = listQuery.safeParse(req.query);
    if (!q.success) throw new ValidationError(q.error.message);
    return listActivity({ ...q.data, notifyOnly: q.data.notifyOnly === 'true' });
  });

  app.get('/unread', { preHandler: app.authenticate }, async (req) => unreadFor(req.user.sub));

  app.post('/seen', { preHandler: app.authenticate }, async (req) => {
    const body = seenBody.safeParse(req.body);
    if (!body.success) throw new ValidationError(body.error.message);
    // Never ahead of the server's clock: a client with a fast clock would otherwise hide events not yet written.
    const at = new Date(Math.min(body.data.at.getTime(), Date.now()));
    return { seenAt: await markSeen(req.user.sub, at) };
  });
};
