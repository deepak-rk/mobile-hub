import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  computeDailyAggregates,
  computeDeviceUtilisation,
  computeFailureReasons,
  computeFlakinessByConfigTuple,
  computeTestCaseFlakiness,
  computeWeeklyAggregates,
  queryAggregates,
} from './analytics.service';
import { ValidationError } from '../../common/errors/app-error';
import { analyticsToCsv, EXPORT_COLUMNS, ExportReport } from './analytics-export';

const listQuery = z.object({
  project: z.string().optional(),
  platform: z.enum(['android', 'ios', 'all']).optional(),
  window: z.enum(['daily', 'weekly']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

const failureReasonsQuery = z.object({
  project: z.string().optional(),
  platform: z.enum(['android', 'ios', 'all']).optional(),
  suite: z.string().optional(),
  days: z.coerce.number().int().positive().max(365).optional(),
});

/** Shared by the three new endpoints below — same trailing-window shape `failureReasonsQuery` already established. */
const windowQuery = z.object({
  project: z.string().optional(),
  platform: z.enum(['android', 'ios', 'all']).optional(),
  days: z.coerce.number().int().positive().max(365).optional(),
});

const recomputeBody = z.object({
  date: z.coerce.date().optional(),
  // Defaults to 'daily' — unchanged behavior for existing callers that don't
  // pass this.
  window: z.enum(['daily', 'weekly']).optional(),
});

export const analyticsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (req) => {
    const query = listQuery.safeParse(req.query);
    if (!query.success) {
      throw new ValidationError(query.error.message);
    }
    return queryAggregates(query.data);
  });

  /**
   * Recurring failure reasons across many runs — answers "what fails
   * repeatedly", not "what failed on this one run" (the per-run grouping
   * already on RunDetailPage). Registered as its own route rather than
   * folded into `GET /` because it doesn't share that endpoint's window/date
   * shape — this is always a trailing N-day scan, not a bucketed aggregate.
   */
  app.get('/failures', async (req) => {
    const query = failureReasonsQuery.safeParse(req.query);
    if (!query.success) {
      throw new ValidationError(query.error.message);
    }
    return computeFailureReasons(query.data);
  });

  /** What fraction of the window each device spent busy vs idle — capacity planning, not pass-rate. */
  app.get('/device-utilisation', async (req) => {
    const query = windowQuery.safeParse(req.query);
    if (!query.success) {
      throw new ValidationError(query.error.message);
    }
    return computeDeviceUtilisation(query.data);
  });

  /** Flakiness grouped by the full run configuration (suite+platform+branch), not just suite — see analytics.service.ts's doc comment. */
  app.get('/flakiness/config', async (req) => {
    const query = windowQuery.safeParse(req.query);
    if (!query.success) {
      throw new ValidationError(query.error.message);
    }
    return computeFlakinessByConfigTuple(query.data);
  });

  /** Flakiness at the individual test-case level — which named test, not which bucket. */
  app.get('/flakiness/tests', async (req) => {
    const query = windowQuery.safeParse(req.query);
    if (!query.success) {
      throw new ValidationError(query.error.message);
    }
    return computeTestCaseFlakiness(query.data);
  });

  /**
   * Any analytics table as CSV: `report` picks it (trends, failures, devices,
   * config, tests), the rest of the query is that table's own filters.
   */
  app.get('/export.csv', async (req, reply) => {
    const report = z.enum(Object.keys(EXPORT_COLUMNS) as [ExportReport, ...ExportReport[]]).safeParse((req.query as { report?: unknown }).report);
    if (!report.success) throw new ValidationError(`report must be one of: ${Object.keys(EXPORT_COLUMNS).join(', ')}`);
    const parse = <T>(schema: z.ZodType<T>): T => {
      const q = schema.safeParse(req.query);
      if (!q.success) throw new ValidationError(q.error.message);
      return q.data;
    };
    const rows: readonly object[] =
      report.data === 'trends'
        ? await queryAggregates(parse(listQuery))
        : report.data === 'failures'
          ? (await computeFailureReasons(parse(failureReasonsQuery))).reasons
          : report.data === 'devices'
            ? await computeDeviceUtilisation(parse(windowQuery))
            : report.data === 'config'
              ? await computeFlakinessByConfigTuple(parse(windowQuery))
              : await computeTestCaseFlakiness(parse(windowQuery));
    const day = new Date().toISOString().slice(0, 10);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="analytics-${report.data}-${day}.csv"`)
      .send(analyticsToCsv(report.data, rows));
  });

  app.post('/recompute', { preHandler: app.requireRole('operator', 'admin') }, async (req) => {
    const body = recomputeBody.safeParse(req.body ?? {});
    if (!body.success) {
      throw new ValidationError(body.error.message);
    }
    const aggregates =
      body.data.window === 'weekly'
        ? await computeWeeklyAggregates(body.data.date)
        : await computeDailyAggregates(body.data.date);
    return { computed: aggregates.length, aggregates };
  });
};
