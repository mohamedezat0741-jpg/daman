import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, getDatabasePath, getDataDir, closeDb, reopenDb } from '../../db/database.js';
import { AuditService } from '../audit.service.js';
import { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { RuntimeHealthService } from '../runtime/runtime-health.service.js';

export interface BackupOptions {
  reason?: string;
  actorUserId: string;
}

export interface RestoreOptions {
  mode?: 'full';
  skipMigrationCheck?: boolean;
  actorUserId?: string;
}

export interface BackupPolicy {
  keepLatestCount?: number;
  keepDailyDays?: number;
  deleteFailedManualOnly?: boolean;
}

const DEFAULT_POLICY: BackupPolicy = {
  keepLatestCount: 10,
  keepDailyDays: 7,
  deleteFailedManualOnly: true,
};

export class BackupService {
  private backupsDir: string;

  constructor(
    private readonly runtimeHealthService: RuntimeHealthService,
    private readonly runtimeEventService: RuntimeEventService,
    private readonly auditService: AuditService
  ) {
    this.backupsDir = path.join(getDataDir(), 'backups');
    fs.mkdirSync(this.backupsDir, { recursive: true });
  }

  async createBackup(opts: BackupOptions): Promise<string> {
    const timestamp = new Date().toISOString().split('T')[0];
    const dbPath = getDatabasePath();

    // 1. Get current health before backup
    const healthBefore = this.runtimeHealthService.getRuntimeHealthSummary();

    if (!fs.existsSync(dbPath)) throw new Error('Database file is missing');
    try {
      db.exec('PRAGMA wal_checkpoint(RESTART);');
    } catch (e) {
      console.warn('WAL checkpoint warning (non-fatal):', String(e));
    }

    let backupId_uuid: string = '';
    let backupPath: string = '';
    let checksum: string = '';
    let stats: fs.Stats = { dev: 0, ino: 0, mode: 0, nlink: 0, uid: 0, gid: 0, rdev: 0, size: 0, blksize: 0, blocks: 0, atimeMs: 0, mtimeMs: 0, ctimeMs: 0, birthtimeMs: 0, atime: new Date(0), mtime: new Date(0), ctime: new Date(0), birthtime: new Date(0) } as fs.Stats;
    let migrationCount: number = 0;
    let attempts = 0;
    let now: string = '';

    try {
      while (true) {
        attempts += 1;
        if (attempts > 10) {
          throw new Error('Unable to generate a unique backup path after multiple attempts');
        }

        const backupFileName = `daman-${timestamp}-${crypto.randomUUID().slice(0, 8)}.db`;
        backupPath = path.join(this.backupsDir, backupFileName);
        if (fs.existsSync(backupPath) || db.prepare(`SELECT 1 FROM backup_records WHERE backup_path = ?`).get(backupPath)) {
          continue;
        }

        checksum = await this.copyWithChecksum(dbPath, backupPath);
        await this.copySupplementalWalShm(dbPath, backupPath);
        stats = fs.statSync(backupPath);
        migrationCount = this.getMigrationCount();
        backupId_uuid = crypto.randomUUID();
        now = new Date().toISOString();

        try {
          db.prepare(`
            INSERT INTO backup_records (
              id, backup_path, backup_type, reason, db_size_bytes, checksum,
              migration_count, runtime_health_status, created_by, created_at, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            backupId_uuid,
            backupPath,
            'full',
            opts.reason || 'manual',
            stats.size,
            checksum,
            migrationCount,
            JSON.stringify(healthBefore),
            opts.actorUserId,
            now,
            'created'
          );
          break;
        } catch (error) {
          const message = String(error);
          if (/backup_records\.backup_path|UNIQUE constraint failed: backup_records\.backup_path/i.test(message)) {
            if (fs.existsSync(backupPath)) {
              try { fs.unlinkSync(backupPath); } catch {};
            }
            continue;
          }
          throw error;
        }
      }
    } catch (error) {
      const now = new Date().toISOString();
      const backupId_uuid = crypto.randomUUID();
      db.prepare(`
        INSERT INTO backup_records (
          id, backup_path, backup_type, reason, db_size_bytes, checksum,
          migration_count, created_by, created_at, status, error_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        backupId_uuid,
        backupPath,
        'full',
        opts.reason || 'manual',
        0,
        '',
        0,
        opts.actorUserId,
        now,
        'failed',
        String(error)
      );

      this.runtimeEventService.emitEvent({
        type: 'backup.failed',
        payload: {
          backupId: backupId_uuid,
          path: backupPath,
          error: String(error),
          reason: opts.reason || 'manual'
        },
        actorUserId: opts.actorUserId,
        sourceModule: 'backup',
        severity: 'warning'
      });

      this.auditService.record({
        actorUserId: opts.actorUserId,
        actionType: 'backup.failed',
        moduleKey: 'backup',
        entityType: 'backup_record',
        entityId: backupId_uuid,
        metadata: { backupPath, error: String(error), reason: opts.reason || 'manual' },
        createdAt: now
      });

      throw error;
    }

    return backupId_uuid;
  }

  async verifyBackup(backupId: string): Promise<boolean> {
    const backup = db.prepare(`SELECT * FROM backup_records WHERE id = ?`).get(backupId) as any;
    if (!backup) throw new Error(`Backup not found: ${backupId}`);

    try {
      console.log('[backup.verify] Checking backup file exists:', backup.backup_path);
      if (!fs.existsSync(backup.backup_path)) {
        throw new Error('Backup file missing');
      }

      console.log('[backup.verify] Opening backup DB read-only');
      const { DatabaseSync } = await import('node:sqlite');
      const backupDb = new DatabaseSync(backup.backup_path, { readOnly: true });
      const tables = backupDb.prepare(`SELECT COUNT(*) as c FROM sqlite_master WHERE type='table'`).get() as any;
      backupDb.close();
      console.log('[backup.verify] Backup DB table count:', tables?.c);

      if (!tables || tables.c < 5) {
        throw new Error('Backup DB has too few tables');
      }

      const data = fs.readFileSync(backup.backup_path);
      const checksum = crypto.createHash('sha256').update(data).digest('hex');
      console.log('[backup.verify] Calculated checksum:', checksum);
      if (checksum !== backup.checksum) {
        throw new Error('Checksum mismatch');
      }

      // Mark verified
      const now = new Date().toISOString();
      console.log('[backup.verify] Updating backup_records status to verified for', backupId);
      db.prepare(`UPDATE backup_records SET status = ?, verified_at = ? WHERE id = ?`)
        .run('verified', now, backupId);
      console.log('[backup.verify] Updated status, emitting verified event');

      this.runtimeEventService.emitEvent({
        type: 'backup.verified',
        payload: { backupId, checksum },
        actorUserId: backup.created_by,
        sourceModule: 'backup',
        severity: 'info'
      });

      this.auditService.record({
        actorUserId: backup.created_by || 'system',
        actionType: 'backup.verified',
        moduleKey: 'backup',
        entityType: 'backup_record',
        entityId: backupId,
        metadata: { checksum },
        createdAt: now
      });

      return true;
    } catch (error) {
      const now = new Date().toISOString();
      db.prepare(`UPDATE backup_records SET status = ?, error_message = ? WHERE id = ?`)
        .run('failed', String(error), backupId);

      this.runtimeEventService.emitEvent({
        type: 'backup.failed',
        payload: { backupId, error: String(error), stage: 'verification' },
        actorUserId: backup.created_by || 'system',
        sourceModule: 'backup',
        severity: 'warning'
      });

      this.auditService.record({
        actorUserId: backup.created_by || 'system',
        actionType: 'backup.failed',
        moduleKey: 'backup',
        entityType: 'backup_record',
        entityId: backupId,
        metadata: { error: String(error), stage: 'verification' },
        createdAt: now
      });

      throw error;
    }
  }

  async listBackups(limit = 20): Promise<any[]> {
    return db.prepare(`
      SELECT id, backup_path, backup_type, reason, db_size_bytes, checksum,
             migration_count, runtime_health_status as runtimeHealthStatus, created_by, created_at, verified_at, status, error_message
      FROM backup_records
      WHERE status != 'deleted'
      ORDER BY created_at DESC
      LIMIT ?
    `).all(limit) as any[];
  }

  async restoreBackup(backupId: string, opts: RestoreOptions = {}): Promise<{ success: boolean; message: string }> {
    const backup = db.prepare(`SELECT * FROM backup_records WHERE id = ?`).get(backupId) as any;
    if (!backup) throw new Error(`Backup not found: ${backupId}`);
    if (!fs.existsSync(backup.backup_path)) throw new Error('Backup file not found');

    const restoreId = crypto.randomUUID();
    const startTime = new Date().toISOString();
    const dbPath = getDatabasePath();
    const actorUserId = opts.actorUserId || 'system';

    let preRestoreId: string | null = null;
    let preRestoreBackupPath: string | null = null;
    let maintenanceDisabled = false;
    console.log('[backup.restore] start restoreBackup', backupId, opts.mode, actorUserId);
    try {
      db.prepare(`
        INSERT INTO restore_records (id, backup_id, restore_mode, status, started_at, actor_user_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(restoreId, backupId, opts.mode || 'full', 'started', startTime, actorUserId);

      this.runtimeEventService.emitEvent({
        type: 'restore.started',
        payload: { backupId, restoreId },
        actorUserId,
        sourceModule: 'backup',
        severity: 'warning'
      });

      preRestoreId = await this.createBackup({
        reason: `pre-restore-backup for restore ${restoreId}`,
        actorUserId,
      });
      const preRestoreRow = db.prepare(`SELECT backup_path FROM backup_records WHERE id = ?`).get(preRestoreId) as any;
      preRestoreBackupPath = preRestoreRow?.backup_path || null;
      console.log('[backup.restore] created pre-restore backup', preRestoreId, 'path', preRestoreBackupPath);

      this.setMaintenanceMode(true, actorUserId);

      closeDb();
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      this.restoreDatabaseFromBackup(backup.backup_path, dbPath);
      reopenDb();

      if (!opts.skipMigrationCheck) {
        const migrationCount = this.getMigrationCount();
        if (migrationCount <= 0) {
          throw new Error('Restored DB has no migrations');
        }
      }

      const now = new Date().toISOString();
      db.prepare(`
        UPDATE restore_records
        SET status = ?, completed_at = ?
        WHERE id = ?
      `).run('completed', now, restoreId);

      db.prepare(`UPDATE backup_records SET status = ? WHERE id = ?`).run('restored', backupId);

      this.runtimeEventService.emitEvent({
        type: 'restore.completed',
        payload: { backupId, restoreId, preRestoreBackupId: preRestoreId },
        actorUserId,
        sourceModule: 'backup',
        severity: 'info'
      });

      this.auditService.record({
        actorUserId,
        actionType: 'backup.restore.completed',
        moduleKey: 'backup',
        entityType: 'restore_record',
        entityId: restoreId,
        metadata: { backupId, preRestoreId },
        createdAt: new Date().toISOString()
      });

      try {
        this.setMaintenanceMode(false, actorUserId);
        maintenanceDisabled = true;
      } catch (finalError) {
        maintenanceDisabled = false;
        console.warn('Failed to disable maintenance mode after successful restore:', String(finalError));
      }

      return { success: true, message: 'Restore completed successfully' };
    } catch (error) {
      const now = new Date().toISOString();
      const errorMessage = String(error);
      console.log('[backup.restore] restore failed, attempting rollback, preRestoreId=', preRestoreId, errorMessage);

      let restoreStatus = 'failed';
      try {
        if (preRestoreBackupPath) {
          console.log('[backup.restore] restoring original DB from', preRestoreBackupPath, 'to', dbPath);
          closeDb();
          this.restoreDatabaseFromBackup(preRestoreBackupPath, dbPath);
          reopenDb();
          restoreStatus = 'rolled_back';
          console.log('[backup.restore] rollback completed');
        } else if (preRestoreId) {
          console.warn('[backup.restore] preRestore backup path unavailable; rollback skipped');
        }
      } catch (rollbackError) {
        console.warn('Restore rollback failed:', String(rollbackError));
      }

      if (!maintenanceDisabled) {
        try {
          this.setMaintenanceMode(false, actorUserId);
          maintenanceDisabled = true;
        } catch (finalError) {
          console.warn('Failed to disable maintenance mode after rollback:', String(finalError));
        }
      }

      try {
        db.prepare(`
          UPDATE restore_records
          SET status = ?, completed_at = ?, error_message = ?
          WHERE id = ?
        `).run(restoreStatus, now, errorMessage, restoreId);
      } catch (updateError) {
        console.warn('Failed to update restore_records after restore failure:', String(updateError));
      }

      this.runtimeEventService.emitEvent({
        type: 'restore.failed',
        payload: { backupId, restoreId, error: errorMessage },
        actorUserId,
        sourceModule: 'backup',
        severity: 'warning'
      });

      this.auditService.record({
        actorUserId,
        actionType: 'backup.restore.failed',
        moduleKey: 'backup',
        entityType: 'restore_record',
        entityId: restoreId,
        metadata: { backupId, error: String(error) },
        createdAt: now
      });

      throw error;
    }
  }

  async deleteOldBackups(policy: BackupPolicy = DEFAULT_POLICY): Promise<{ deleted: number; message: string }> {
    const keepLatest = policy.keepLatestCount || DEFAULT_POLICY.keepLatestCount!;
    const keepDays = policy.keepDailyDays || DEFAULT_POLICY.keepDailyDays!;

    // Get all backups
    const allBackups = db.prepare(`
      SELECT id, backup_path, created_at, status
      FROM backup_records
      ORDER BY created_at DESC
    `).all() as any[];

    const toDelete: string[] = [];
    const now = Date.now();
    const sevenDaysAgo = now - (keepDays * 24 * 60 * 60 * 1000);

    // Keep latest N backups
    const kept = new Set(allBackups.slice(0, keepLatest).map((b: any) => b.id));

    for (const backup of allBackups.slice(keepLatest)) {
      const backupTime = new Date(backup.created_at).getTime();

      // If older than retention period and not recent daily, mark for deletion
      if (backupTime < sevenDaysAgo) {
        // Only delete if allowed by policy
        if (policy.deleteFailedManualOnly && backup.status === 'failed') {
          toDelete.push(backup.id);
        } else if (!policy.deleteFailedManualOnly) {
          toDelete.push(backup.id);
        }
      }
    }

    let deleted = 0;
    for (const backupId of toDelete) {
      try {
        const backup = db.prepare(`SELECT backup_path, created_by FROM backup_records WHERE id = ?`).get(backupId) as any;
        if (backup?.backup_path && fs.existsSync(backup.backup_path)) {
          fs.unlinkSync(backup.backup_path);
          const now = new Date().toISOString();
          db.prepare(`UPDATE backup_records SET status = ? WHERE id = ?`).run('deleted', backupId);
          this.auditService.record({
            actorUserId: backup.created_by || 'system',
            actionType: 'backup.deleted',
            moduleKey: 'backup',
            entityType: 'backup_record',
            entityId: backupId,
            metadata: { backupPath: backup.backup_path },
            createdAt: now
          });
          this.runtimeEventService.emitEvent({
            type: 'backup.deleted',
            payload: { backupId, backupPath: backup.backup_path },
            actorUserId: backup.created_by || 'system',
            sourceModule: 'backup',
            severity: 'info'
          });
          deleted++;
        }
      } catch (e) {
        console.warn(`Failed to delete backup ${backupId}:`, String(e));
      }
    }

    return { deleted, message: `Deleted ${deleted} old backups` };
  }

  // Maintenance mode
  setMaintenanceMode(enabled: boolean, actorUserId = 'system'): void {
    const key = 'runtime.maintenance_mode';
    const v = JSON.stringify({ enabled, enabledAt: new Date().toISOString() });
    const row = db.prepare(`SELECT 1 FROM app_settings WHERE key = ?`).get(key) as any;
    if (row) {
      db.prepare(`UPDATE app_settings SET value_json = ?, updated_at = datetime('now') WHERE key = ?`).run(v, key);
    } else {
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, datetime('now'))`).run(key, v);
    }

    const mode = enabled ? 'enabled' : 'disabled';
    this.runtimeEventService.emitEvent({
      type: `maintenance.${mode}`,
      payload: { mode },
      actorUserId,
      sourceModule: 'backup',
      severity: 'warning'
    });

    const now = new Date().toISOString();
    this.auditService.record({
      actorUserId,
      actionType: `maintenance.${mode}`,
      moduleKey: 'backup',
      entityType: 'runtime_setting',
      entityId: key,
      metadata: { enabled },
      createdAt: now
    });
  }

  getMaintenanceMode(): boolean {
    try {
      const row = db.prepare(`SELECT value_json FROM app_settings WHERE key = ?`).get('runtime.maintenance_mode') as any;
      if (row) {
        const val = JSON.parse(row.value_json);
        return val.enabled === true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  // Private helpers
  private async copyWithChecksum(src: string, dst: string): Promise<string> {
    const data = fs.readFileSync(src);
    fs.writeFileSync(dst, data);
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  private async copySupplementalWalShm(src: string, dst: string): Promise<void> {
    const suffixes = ['-wal', '-shm'];
    for (const suffix of suffixes) {
      const srcFile = `${src}${suffix}`;
      const dstFile = `${dst}${suffix}`;
      if (fs.existsSync(srcFile)) {
        fs.copyFileSync(srcFile, dstFile);
      }
    }
  }

  private restoreDatabaseFromBackup(src: string, dst: string): void {
    fs.copyFileSync(src, dst);
    for (const suffix of ['-wal', '-shm']) {
      const srcFile = `${src}${suffix}`;
      const dstFile = `${dst}${suffix}`;
      if (fs.existsSync(srcFile)) {
        fs.copyFileSync(srcFile, dstFile);
      } else if (fs.existsSync(dstFile)) {
        try {
          fs.unlinkSync(dstFile);
        } catch {
          // ignore cleanup failures
        }
      }
    }
  }

  private getMigrationCount(): number {
    try {
      const row = db.prepare(`SELECT COUNT(*) as c FROM _migrations`).get() as any;
      return row?.c || 0;
    } catch {
      return 0;
    }
  }

  private getHealthSnapshot(): Record<string, unknown> {
    try {
      const status = db.prepare(`SELECT COUNT(*) as c FROM sqlite_master WHERE type='table'`).get() as any;
      return { tables: status?.c || 0, timestamp: new Date().toISOString() };
    } catch {
      return { error: 'could not snapshot', timestamp: new Date().toISOString() };
    }
  }
}
