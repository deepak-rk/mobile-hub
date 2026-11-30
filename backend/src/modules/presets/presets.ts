import { FastifyPluginAsync } from 'fastify';
import { Schema, model, Document, Types } from 'mongoose';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../../common/errors/app-error';
import { branchRefSchema } from '../execution/suites/suites.service';

/**
 * Named snapshots of the run form, shared by everyone on the hub (they used
 * to live in one browser's localStorage). Saving under an existing name
 * replaces it. Commands are stored as typed; the trigger route parses them.
 */
export interface IRunPreset extends Document {
  _id: Types.ObjectId;
  name: string;
  project: string;
  branch: string;
  variant: string | null;
  suite: string;
  machineId: string | null;
  deviceUdid: string;
  setupCmd: string;
  runCmd: string;
  savedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const presetSchema = new Schema<IRunPreset>(
  {
    name: { type: String, required: true, unique: true },
    project: { type: String, required: true },
    branch: { type: String, required: true },
    variant: { type: String, default: null },
    suite: { type: String, required: true },
    machineId: { type: String, default: null },
    deviceUdid: { type: String, default: '' },
    setupCmd: { type: String, default: '' },
    runCmd: { type: String, default: '' },
    savedBy: { type: String, required: true },
  },
  { timestamps: true },
);

export const RunPreset = model<IRunPreset>('RunPreset', presetSchema);

const presetBody = z
  .object({
    project: z.string().min(1).max(200),
    branch: branchRefSchema,
    variant: z.string().min(1).max(64).nullable().default(null),
    suite: z.string().min(1).max(500),
    machineId: z.string().min(1).max(200).nullable().default(null),
    deviceUdid: z.string().max(200).default(''),
    setupCmd: z.string().max(1000).default(''),
    runCmd: z.string().max(1000).default(''),
  })
  .strict();

const nameParam = z.object({ name: z.string().trim().min(1).max(120) });

export async function listPresets(): Promise<IRunPreset[]> {
  return RunPreset.find().sort({ name: 1 });
}

export async function savePreset(name: string, input: z.infer<typeof presetBody>, userId: string): Promise<IRunPreset> {
  return RunPreset.findOneAndUpdate(
    { name },
    { $set: { ...input, savedBy: userId }, $setOnInsert: { name } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
}

export async function deletePreset(name: string): Promise<void> {
  const res = await RunPreset.deleteOne({ name });
  if (res.deletedCount === 0) throw new NotFoundError('Preset not found');
}

export const presetsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async () => listPresets());

  // PUT by name: saving under an existing name replaces it.
  app.put('/:name', { preHandler: app.requireRole('operator', 'admin') }, async (req) => {
    const params = nameParam.safeParse(req.params);
    if (!params.success) throw new ValidationError(params.error.message);
    const body = presetBody.safeParse(req.body);
    if (!body.success) throw new ValidationError(body.error.message);
    return savePreset(params.data.name, body.data, req.user.sub);
  });

  app.delete('/:name', { preHandler: app.requireRole('operator', 'admin') }, async (req, reply) => {
    const params = nameParam.safeParse(req.params);
    if (!params.success) throw new ValidationError(params.error.message);
    await deletePreset(params.data.name);
    return reply.code(204).send();
  });
};
