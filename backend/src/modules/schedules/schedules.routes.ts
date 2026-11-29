import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { cadenceSchema } from './cadence';
import { createSchedule, deleteSchedule, listSchedules, updateSchedule } from './schedules.service';
import { branchRefSchema } from '../execution/suites/suites.service';
import { ValidationError } from '../../common/errors/app-error';

const targetSchema = z
  .object({
    machineId: z.string().min(1),
    deviceUdid: z.string().min(1),
    project: z.string().min(1),
    branch: branchRefSchema,
    variant: z.string().min(1).max(64).nullable().default(null),
    suite: z.string().min(1),
    buildId: z.string().min(1).nullable().default(null),
  })
  .strict();

const createBody = z
  .object({
    name: z.string().trim().min(1).max(120),
    enabled: z.boolean().optional(),
    target: targetSchema,
    cadence: cadenceSchema,
  })
  .strict();

// The allow-list for edits: anything else in the body is refused, never stored.
const patchBody = createBody.partial().strict();

const idParams = z.object({ id: z.string().regex(/^[0-9a-f]{24}$/, 'Not a schedule id') });

export const schedulesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async () => listSchedules());

  app.post('/', { preHandler: app.requireRole('operator', 'admin') }, async (req, reply) => {
    const body = createBody.safeParse(req.body);
    if (!body.success) throw new ValidationError(body.error.message);
    const schedule = await createSchedule(app.config, body.data, req.user.sub);
    return reply.status(201).send(schedule);
  });

  app.patch('/:id', { preHandler: app.requireRole('operator', 'admin') }, async (req) => {
    const params = idParams.safeParse(req.params);
    if (!params.success) throw new ValidationError(params.error.message);
    const body = patchBody.safeParse(req.body);
    if (!body.success) throw new ValidationError(body.error.message);
    return updateSchedule(app.config, params.data.id, body.data);
  });

  app.delete('/:id', { preHandler: app.requireRole('operator', 'admin') }, async (req, reply) => {
    const params = idParams.safeParse(req.params);
    if (!params.success) throw new ValidationError(params.error.message);
    await deleteSchedule(params.data.id);
    return reply.status(204).send();
  });
};
