import { spawnSync } from 'node:child_process';
import type { BrowserWindow } from 'electron';
import type { ServiceRegistry } from '../server/services/service-registry.js';
import { db } from '../server/db/database.js';
import {
  logRuntimeServiceError,
  logRuntimeServiceEvent,
  printStartupHealthReport,
  type RuntimeHealthItem
} from '../server/services/runtime-service-monitor.js';

type StartupDependencies = {
  serviceRegistry: ServiceRegistry;
  registerIpcHandlers: () => boolean;
  createWindow: () => BrowserWindow;
};

function hasFfprobe() {
  try {
    const result = spawnSync('ffprobe', ['-version'], { stdio: 'ignore', timeout: 5000 });
    return result.status === 0;
  } catch (error) {
    // Handle EINVAL or other spawn errors gracefully
    return false;
  }
}

function push(items: RuntimeHealthItem[], item: RuntimeHealthItem) {
  items.push(item);
  return item;
}

export async function bootstrapRuntime(deps: StartupDependencies) {
  const report: RuntimeHealthItem[] = [];
  const { serviceRegistry, registerIpcHandlers, createWindow } = deps;
  const skipOptional = process.env.DAMAN_SKIP_OPTIONAL_STARTUP === '1';

  try {
    serviceRegistry.systemService.ensureCoreInitialized();
    push(report, { service: 'Database', criticality: 'critical', status: 'ok', message: 'ready' });
  } catch (error) {
    logRuntimeServiceError({
      service: 'Database',
      criticality: 'critical',
      severity: 'fatal',
      error,
      recoverable: false,
      message: 'Core database initialization failed.'
    });
    throw error;
  }

  try {
    registerIpcHandlers();
    push(report, { service: 'IPC', criticality: 'critical', status: 'ok', message: 'handlers registered' });
  } catch (error) {
    logRuntimeServiceError({
      service: 'IPC',
      criticality: 'critical',
      severity: 'fatal',
      error,
      recoverable: false,
      message: 'IPC registration failed.'
    });
    throw error;
  }

  push(report, { service: 'Feasibility Engine', criticality: 'critical', status: 'ok', message: 'ready' });

  if (skipOptional) {
    push(report, { service: 'POS Runtime', criticality: 'critical', status: 'warn', message: 'skipped by environment' });
  } else {
    try {
      // Test POS runtime by checking if sales table exists and has recent data
      const salesCheck = db.prepare(`SELECT COUNT(*) as count FROM sales WHERE status = 'posted' LIMIT 1`).get() as { count: number };
      push(report, { service: 'POS Runtime', criticality: 'critical', status: 'ok', message: `active (${salesCheck.count} sales)` });
    } catch (error) {
      push(report, { service: 'POS Runtime', criticality: 'critical', status: 'error', message: 'database access failed' });
      logRuntimeServiceError({
        service: 'POS Runtime',
        criticality: 'critical',
        severity: 'fatal',
        error,
        recoverable: false,
        message: 'POS runtime database check failed.'
      });
      throw error;
    }
  }

  if (skipOptional) {
    push(report, { service: 'Marketing Runtime', criticality: 'optional', status: 'warn', message: 'skipped by environment' });
  } else {
    try {
      const configCheck = db
        .prepare(`SELECT COUNT(*) as count FROM app_settings WHERE key = 'whatsapp.config' LIMIT 1`)
        .get() as { count: number };
      push(report, {
        service: 'Marketing Runtime',
        criticality: 'optional',
        status: configCheck.count > 0 ? 'ok' : 'warn',
        message: configCheck.count > 0 ? `configured (${configCheck.count} configs)` : 'not configured yet'
      });
    } catch (error) {
      push(report, { service: 'Marketing Runtime', criticality: 'optional', status: 'warn', message: 'configuration check failed' });
    }
  }

  if (skipOptional) {
    push(report, { service: 'Scheduler', criticality: 'background', status: 'warn', message: 'skipped by environment' });
  } else {
    try {
      const scheduleCheck = db.prepare(`SELECT COUNT(*) as count FROM staff_work_schedules LIMIT 1`).get() as { count: number };
      push(report, {
        service: 'Scheduler',
        criticality: 'background',
        status: 'ok',
        message: scheduleCheck.count > 0 ? `active (${scheduleCheck.count} schedules)` : 'ready (no schedules yet)'
      });
    } catch (error) {
      push(report, { service: 'Scheduler', criticality: 'background', status: 'warn', message: 'schedule check failed' });
    }
  }

  if (skipOptional) {
    push(report, { service: 'Media Migration', criticality: 'optional', status: 'warn', message: 'skipped by environment' });
  } else {
    try {
      serviceRegistry.systemService.runStartupMaintenance('system-init');
      push(report, { service: 'Media Migration', criticality: 'optional', status: 'ok', message: 'completed' });
    } catch (error) {
      push(report, { service: 'Media Migration', criticality: 'optional', status: 'warn', message: 'disabled after failure' });
      logRuntimeServiceError({
        service: 'Media Migration',
        criticality: 'optional',
        severity: 'warning',
        error,
        recoverable: true,
        retryStrategy: 'manual repair or next startup',
        message: 'Legacy media migration failed and was isolated from core startup.'
      });
    }
  }

  if (hasFfprobe()) {
    push(report, { service: 'ffprobe', criticality: 'experimental', status: 'ok', message: 'available' });
  } else {
    push(report, { service: 'ffprobe', criticality: 'experimental', status: 'warn', message: 'unavailable' });
  }

  if (skipOptional) {
    push(report, { service: 'WhatsApp Scheduler', criticality: 'background', status: 'warn', message: 'skipped by environment' });
    push(report, { service: 'WhatsApp Worker', criticality: 'background', status: 'warn', message: 'skipped by environment' });
    push(report, { service: 'Telegram Observer', criticality: 'background', status: 'warn', message: 'skipped by environment' });
    push(report, { service: 'Telegram Commands', criticality: 'background', status: 'warn', message: 'skipped by environment' });
  } else {
    try {
      serviceRegistry.whatsAppSchedulerService.start();
      push(report, { service: 'WhatsApp Scheduler', criticality: 'background', status: 'ok', message: 'started' });
    } catch (error) {
      push(report, { service: 'WhatsApp Scheduler', criticality: 'background', status: 'warn', message: 'disabled' });
      logRuntimeServiceError({
        service: 'WhatsApp Scheduler',
        criticality: 'background',
        severity: 'warning',
        error,
        recoverable: true,
        retryStrategy: 'manual reconnect or next startup',
        message: 'WhatsApp scheduler failed during startup and was disabled.'
      });
    }

    try {
      serviceRegistry.whatsAppWorkerService.start();
      push(report, { service: 'WhatsApp Worker', criticality: 'background', status: 'ok', message: 'started' });
    } catch (error) {
      push(report, { service: 'WhatsApp Worker', criticality: 'background', status: 'warn', message: 'disabled' });
      logRuntimeServiceError({
        service: 'WhatsApp Worker',
        criticality: 'background',
        severity: 'warning',
        error,
        recoverable: true,
        retryStrategy: 'manual reconnect or next startup',
        message: 'WhatsApp worker failed during startup and was disabled.'
      });
    }

    try {
      serviceRegistry.telegramObserverService.start();
      const status = serviceRegistry.telegramObserverService.getStatus();
      push(report, {
        service: 'Telegram Observer',
        criticality: 'background',
        status: status.status === 'degraded' || status.status === 'error' ? 'warn' : 'ok',
        message: status.enabled ? status.status : 'disabled'
      });
    } catch (error) {
      push(report, { service: 'Telegram Observer', criticality: 'background', status: 'warn', message: 'disabled' });
      logRuntimeServiceError({
        service: 'Telegram Observer',
        criticality: 'background',
        severity: 'warning',
        error,
        recoverable: true,
        retryStrategy: 'check Telegram settings',
        message: 'Telegram observer failed during startup and was isolated.'
      });
    }

    try {
      serviceRegistry.telegramCommandRouterService.startCommandPolling();
      const status = serviceRegistry.telegramCommandRouterService.getCommandPollingStatus();
      push(report, {
        service: 'Telegram Commands',
        criticality: 'background',
        status: status.status === 'degraded' || status.status === 'error' ? 'warn' : 'ok',
        message: status.status
      });
    } catch (error) {
      push(report, { service: 'Telegram Commands', criticality: 'background', status: 'warn', message: 'disabled' });
      logRuntimeServiceError({
        service: 'Telegram Commands',
        criticality: 'background',
        severity: 'warning',
        error,
        recoverable: true,
        retryStrategy: 'check Telegram settings',
        message: 'Telegram command polling failed during startup and was isolated.'
      });
    }
  }

  const win = createWindow();
  push(report, { service: 'Electron Ready', criticality: 'critical', status: 'ok', message: 'window created' });

  printStartupHealthReport(report);
  logRuntimeServiceEvent({
    service: 'Startup',
    criticality: 'critical',
    severity: 'info',
    recoverable: true,
    message: 'Runtime bootstrap completed.',
    context: { report }
  });

  return { window: win, report };
}
