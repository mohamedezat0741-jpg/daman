import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import JSZip from 'jszip';
import { DatabaseSync } from 'node:sqlite';
import { db, closeDb, getDataDir, getDatabasePath, reopenDb } from '../db/database.js';
import { runMigrations } from '../db/migrate.js';
import { runSeed } from '../db/seed.js';
import { ProductMediaService } from './product-media.service.js';
import { PermissionService } from './permission.service.js';

const REQUIRED_BACKUP_TABLES = [
  'app_settings',
  'users',
  'roles',
  'products',
  'customers',
  'sales',
  'purchases',
  'backups',
  'audit_logs'
] as const;

function count(tableName: string) {
  const row = db.prepare(`SELECT COUNT(*) as count FROM ${tableName}`).get() as { count: number };
  return row.count;
}

type BackupRow = {
  id: string;
  filePath: string;
  fileName: string | null;
  checksum: string;
  verifiedAt: string | null;
  createdAt: string;
  createdBy: string;
  sourceType: string | null;
  fileSize: number | null;
  restoreCount: number | null;
  lastRestoredAt: string | null;
};

type ExternalBackupValidation = {
  filePath: string;
  fileName: string;
  fileSize: number;
  checksum: string;
  mediaDirPath: string | null;
  mediaIncluded: boolean;
  sourceKind: 'database_file' | 'bundle';
  bundleManifest?: BackupBundleManifest;
};


type BackupBundleManifest = {
  format: 'daman-backup-bundle';
  version: 1;
  exportedAt: string;
  sourceBackupId: string;
  sourceFileName: string;
  database: {
    fileName: string;
    checksum: string;
    size: number;
  };
  media: {
    included: boolean;
    root: string;
    fileCount: number;
  };
};

function sha256File(filePath: string) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function copyDirectory(source: string, target: string) {
  fs.rmSync(target, { recursive: true, force: true });
  if (!fs.existsSync(source)) return false;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
  return true;
}

function removeDirectory(target: string) {
  fs.rmSync(target, { recursive: true, force: true });
}

function listRelativeFiles(rootDir: string) {
  if (!fs.existsSync(rootDir)) return [] as string[];
  const collected: string[] = [];
  const walk = (currentDir: string, relativeBase = '') => {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const absolutePath = path.join(currentDir, entry.name);
      const relativePath = relativeBase ? path.join(relativeBase, entry.name) : entry.name;
      if (entry.isDirectory()) walk(absolutePath, relativePath);
      else if (entry.isFile()) collected.push(relativePath);
    }
  };
  walk(rootDir);
  return collected.sort((a, b) => a.localeCompare(b));
}

function removeFile(target: string) {
  fs.rmSync(target, { force: true });
}

function sanitizeFileStem(input: string) {
  return input.replace(/\.[^.]+$/u, '').replace(/[^a-zA-Z0-9-_]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'backup';
}

function resolveBackupMediaDir(filePath: string) {
  const parsed = path.parse(filePath);
  return path.join(parsed.dir, `${parsed.name}-media`);
}

function readPragmaValues(rows: Array<Record<string, unknown>>) {
  return rows.map((row) => String(Object.values(row)[0] ?? '').trim()).filter(Boolean);
}

export class SystemService {
  private initialized = false;
  private readonly productMediaService = new ProductMediaService();
  private readonly permissionService = new PermissionService();

  private getProductMediaDir() {
    return path.join(getDataDir(), 'product-media');
  }

  private getBackupMediaDir(fileName: string) {
    return path.join(getDataDir(), 'backups', `${fileName.replace(/\.[^.]+$/i, '')}-media`);
  }


  private async createBackupBundlePayload(backupId: string) {
    const backup = this.getBackupFile(backupId);
    const backupStats = fs.statSync(backup.filePath);
    const backupMediaDir = this.getBackupMediaDir(backup.fileName);
    const mediaFiles = listRelativeFiles(backupMediaDir);
    const bundleFileName = `${path.parse(backup.fileName).name}.daman-backup.zip`;
    const tempBundlePath = path.join(os.tmpdir(), `${crypto.randomUUID()}-${bundleFileName}`);
    const zip = new JSZip();
    zip.file('database.db', fs.readFileSync(backup.filePath));
    for (const relativeFile of mediaFiles) {
      zip.file(`media/${relativeFile.split(path.sep).join('/')}`, fs.readFileSync(path.join(backupMediaDir, relativeFile)));
    }
    const manifest: BackupBundleManifest = {
      format: 'daman-backup-bundle',
      version: 1,
      exportedAt: new Date().toISOString(),
      sourceBackupId: backup.id,
      sourceFileName: backup.fileName,
      database: {
        fileName: 'database.db',
        checksum: sha256File(backup.filePath),
        size: backupStats.size
      },
      media: {
        included: mediaFiles.length > 0,
        root: 'media',
        fileCount: mediaFiles.length
      }
    };
    zip.file('manifest.json', JSON.stringify(manifest, null, 2));
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    fs.writeFileSync(tempBundlePath, buffer);
    return {
      filePath: tempBundlePath,
      fileName: bundleFileName,
      cleanup: () => removeFile(tempBundlePath)
    };
  }

  private async resolveImportPayload(filePath: string): Promise<ExternalBackupValidation> {
    const resolved = path.resolve(filePath);
    const lowerName = path.basename(resolved).toLowerCase();
    const isBundle = lowerName.endsWith('.zip') || lowerName.endsWith('.daman-backup');
    if (!isBundle) {
      const validation = this.validateExternalBackupFile(resolved);
      return { ...validation, sourceKind: 'database_file' };
    }

    if (!fs.existsSync(resolved)) throw new Error('ملف الحزمة المحدد غير موجود');
    const zip = await JSZip.loadAsync(fs.readFileSync(resolved));
    const manifestEntry = zip.file('manifest.json');
    const databaseEntry = zip.file('database.db');
    if (!manifestEntry || !databaseEntry) {
      throw new Error('الحزمة لا تحتوي على manifest.json و database.db بشكل صحيح');
    }

    let manifest: BackupBundleManifest;
    try {
      manifest = JSON.parse(await manifestEntry.async('text')) as BackupBundleManifest;
    } catch {
      throw new Error('manifest.json داخل الحزمة غير صالح');
    }
    if (manifest.format !== 'daman-backup-bundle' || manifest.version !== 1) {
      throw new Error('تنسيق الحزمة غير مدعوم');
    }

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-import-'));
    const tempDbPath = path.join(tempRoot, 'database.db');
    fs.writeFileSync(tempDbPath, await databaseEntry.async('nodebuffer'));
    const validation = this.validateExternalBackupFile(tempDbPath);
    if (validation.checksum !== manifest.database.checksum) {
      removeDirectory(tempRoot);
      throw new Error('الحزمة فشلت في التحقق: checksum قاعدة البيانات لا يطابق manifest');
    }

    let mediaDirPath: string | null = null;
    let mediaIncluded = false;
    const mediaEntries = Object.values(zip.files).filter((entry) => !entry.dir && entry.name.startsWith('media/'));
    if (mediaEntries.length) {
      mediaDirPath = path.join(tempRoot, 'media');
      fs.mkdirSync(mediaDirPath, { recursive: true });
      for (const entry of mediaEntries) {
        const relativePath = entry.name.replace(/^media\//, '');
        const targetPath = path.join(mediaDirPath, relativePath);
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, await entry.async('nodebuffer'));
      }
      mediaIncluded = true;
    }

    return {
      ...validation,
      fileName: path.basename(resolved),
      mediaDirPath,
      mediaIncluded,
      sourceKind: 'bundle',
      bundleManifest: manifest
    };
  }

  private validateExternalBackupFile(filePath: string): ExternalBackupValidation {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) throw new Error('ملف النسخة المحدد غير موجود');

    const stats = fs.statSync(resolved);
    if (!stats.isFile()) throw new Error('المسار المحدد ليس ملف نسخة صالحًا');
    if (stats.size <= 0) throw new Error('ملف النسخة فارغ أو تالف');

    let tempDb: DatabaseSync | null = null;
    try {
      tempDb = new DatabaseSync(resolved, { readOnly: true });
      const integrityRows = tempDb.prepare('PRAGMA integrity_check;').all() as Array<Record<string, unknown>>;
      const integrityValues = readPragmaValues(integrityRows);
      if (!integrityValues.length || integrityValues.some((value) => value.toLowerCase() !== 'ok')) {
        throw new Error(`فحص سلامة SQLite فشل: ${integrityValues.join(' | ') || 'unknown'}`);
      }

      const tableNames = new Set((tempDb.prepare(`
        SELECT name
        FROM sqlite_master
        WHERE type = 'table'
      `).all() as Array<{ name: string }>).map((row) => row.name));

      const missingTables = REQUIRED_BACKUP_TABLES.filter((tableName) => !tableNames.has(tableName));
      if (missingTables.length) {
        throw new Error(`الملف ليس نسخة DAMAN POS صالحة. الجداول الناقصة: ${missingTables.join(', ')}`);
      }

      const foreignKeyIssues = tempDb.prepare('PRAGMA foreign_key_check;').all() as Array<Record<string, unknown>>;
      if (foreignKeyIssues.length) {
        throw new Error(`النسخة تحتوي على ${foreignKeyIssues.length} مشكلة علاقات داخلية ولا تصلح للاستيراد`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`فشل التحقق من ملف النسخة الخارجية: ${message}`);
    } finally {
      try {
        tempDb?.close();
      } catch {
        // ignore close failures on invalid databases
      }
    }

    const mediaDirPath = resolveBackupMediaDir(resolved);
    const mediaIncluded = fs.existsSync(mediaDirPath) && fs.statSync(mediaDirPath).isDirectory();

    return {
      filePath: resolved,
      fileName: path.basename(resolved),
      fileSize: stats.size,
      checksum: sha256File(resolved),
      mediaDirPath: mediaIncluded ? mediaDirPath : null,
      mediaIncluded,
      sourceKind: 'database_file'
    };
  }

  ensureCoreInitialized() {
    if (this.initialized) return this.getHealthSummary();
    fs.mkdirSync(getDataDir(), { recursive: true });
    const migrations = runMigrations();
    const seed = runSeed();
    this.initialized = true;
    return {
      ...this.getHealthSummary(),
      migrations,
      seed
    };
  }

  runStartupMaintenance(actorUserId = 'system-init') {
    return this.productMediaService.migrateLegacyMediaToManagedStorage(actorUserId);
  }

  ensureInitialized() {
    const core = this.ensureCoreInitialized();
    const mediaMigration = this.runStartupMaintenance('system-init');
    return {
      ...core,
      mediaMigration
    };
  }

  repairDatabase() {
    const core = this.ensureCoreInitialized() as Record<string, unknown>;
    const mediaMigration = this.productMediaService.migrateLegacyMediaToManagedStorage('system-repair');
    return {
      repairedAt: new Date().toISOString(),
      migrations: core.migrations,
      seed: core.seed,
      mediaMigration,
      health: this.getHealthSummary()
    };
  }

  getHealthSummary() {
    const tables = db.prepare(`
      SELECT name FROM sqlite_master
      WHERE type = 'table'
      ORDER BY name ASC
    `).all() as Array<{ name: string }>;

    const products = count('products');
    const customers = count('customers');
    const sales = count('sales');
    const settings = count('app_settings');
    const expenses = count('expenses');
    const staff = count('staff');
    const categories = count('categories');
    const wallets = count('wallets');
    const terminals = count('terminals');
    const repairs = count('repairs');
    const campaigns = count('marketing_campaigns');
    const backups = count('backups');
    const databasePath = getDatabasePath();
    const databaseSize = fs.existsSync(databasePath) ? fs.statSync(databasePath).size : 0;
    const latestBackup = db.prepare(`
      SELECT created_at as createdAt, file_name as fileName, verified_at as verifiedAt
      FROM backups
      ORDER BY created_at DESC
      LIMIT 1
    `).get() as { createdAt: string; fileName: string | null; verifiedAt: string | null } | undefined;

    return {
      dataDir: getDataDir(),
      databasePath,
      backupsDir: path.join(getDataDir(), 'backups'),
      databaseSize,
      latestBackupAt: latestBackup?.createdAt ?? null,
      latestBackupName: latestBackup?.fileName ?? null,
      latestBackupVerifiedAt: latestBackup?.verifiedAt ?? null,
      products,
      customers,
      sales,
      settings,
      expenses,
      salesStaff: staff,
      categories,
      wallets,
      terminals,
      repairs,
      campaigns,
      backups,
      initialized: products > 0 && customers > 0 && categories > 0,
      coreSeedReady: products > 0 && customers > 0 && wallets > 0 && terminals > 0,
      tables: tables.map((item) => item.name)
    };
  }

  createBackup(actorUserId = 'user-admin', sourceType = 'manual') {
    this.permissionService.ensure(actorUserId, 'Settings', 'manage', 'ليس لديك صلاحية إنشاء نسخة احتياطية');
    const source = getDatabasePath();
    if (!fs.existsSync(source)) throw new Error('ملف قاعدة البيانات غير موجود');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    const backupsDir = path.join(getDataDir(), 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const fileName = `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
    const target = path.join(backupsDir, fileName);
    fs.copyFileSync(source, target);
    copyDirectory(this.getProductMediaDir(), this.getBackupMediaDir(fileName));
    const checksum = sha256File(target);
    const fileSize = fs.statSync(target).size;
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO backups (id, file_path, file_name, file_size, source_type, checksum, verified_at, created_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), target, fileName, fileSize, sourceType, checksum, createdAt, createdAt, actorUserId);
    return { path: target, fileName, checksum, fileSize, createdAt, sourceType };
  }

  async importBackupFile(filePath: string, actorUserId = 'user-admin') {
    this.permissionService.ensure(actorUserId, 'Settings', 'manage', 'ليس لديك صلاحية استيراد نسخة احتياطية');
    const validation = await this.resolveImportPayload(filePath);
    const backupsDir = path.join(getDataDir(), 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });

    const importedFileName = `imported-${new Date().toISOString().replace(/[:.]/g, '-')}-${sanitizeFileStem(validation.fileName)}.db`;
    const targetPath = path.join(backupsDir, importedFileName);
    fs.copyFileSync(validation.filePath, targetPath);
    if (!fs.existsSync(targetPath)) throw new Error('فشل نسخ ملف النسخة إلى مخزن النظام');

    const targetMediaDir = this.getBackupMediaDir(importedFileName);
    if (validation.mediaIncluded && validation.mediaDirPath) {
      copyDirectory(validation.mediaDirPath, targetMediaDir);
    } else {
      removeDirectory(targetMediaDir);
    }

    if (validation.sourceKind === 'bundle') {
      removeDirectory(path.dirname(validation.filePath));
    }

    const createdAt = new Date().toISOString();
    const importedBackupId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO backups (id, file_path, file_name, file_size, source_type, checksum, verified_at, created_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(importedBackupId, targetPath, importedFileName, validation.fileSize, 'imported_file', validation.checksum, createdAt, createdAt, actorUserId);

    return {
      canceled: false,
      importedBackupId,
      fileName: importedFileName,
      originalFileName: validation.fileName,
      checksum: validation.checksum,
      fileSize: validation.fileSize,
      mediaIncluded: validation.mediaIncluded,
      importedAt: createdAt,
      sourceKind: validation.sourceKind
    };
  }

  listBackups() {
    const rows = db.prepare(`
      SELECT
        id,
        file_path as filePath,
        file_name as fileName,
        checksum,
        verified_at as verifiedAt,
        created_at as createdAt,
        created_by as createdBy,
        source_type as sourceType,
        file_size as fileSize,
        restore_count as restoreCount,
        last_restored_at as lastRestoredAt
      FROM backups
      ORDER BY created_at DESC
    `).all() as BackupRow[];

    return rows.map((row) => {
      const exists = fs.existsSync(row.filePath);
      const stats = exists ? fs.statSync(row.filePath) : null;
      const actualSize = stats?.size ?? null;
      const sizeMatches = actualSize == null ? false : Number(row.fileSize ?? 0) === actualSize;
      const status = !exists ? 'missing' : row.verifiedAt ? (sizeMatches ? 'verified' : 'stale') : 'unverified';
      return {
        ...row,
        fileName: row.fileName ?? path.basename(row.filePath),
        exists,
        actualSize,
        sizeMatches,
        status,
        canRestore: exists
      };
    });
  }

  verifyBackup(backupId: string) {
    const row = db.prepare(`
      SELECT id, file_path as filePath, checksum, file_name as fileName
      FROM backups
      WHERE id = ?
    `).get(backupId) as { id: string; filePath: string; checksum: string; fileName: string | null } | undefined;
    if (!row) throw new Error('النسخة الاحتياطية غير موجودة');
    if (!fs.existsSync(row.filePath)) throw new Error('ملف النسخة الاحتياطية غير موجود على القرص');
    const actualChecksum = sha256File(row.filePath);
    const isValid = actualChecksum === row.checksum;
    const verifiedAt = new Date().toISOString();
    if (isValid) {
      db.prepare(`UPDATE backups SET verified_at = ?, file_size = ? WHERE id = ?`).run(verifiedAt, fs.statSync(row.filePath).size, row.id);
    }
    return {
      backupId: row.id,
      fileName: row.fileName ?? path.basename(row.filePath),
      isValid,
      expectedChecksum: row.checksum,
      actualChecksum,
      verifiedAt: isValid ? verifiedAt : null
    };
  }

  async buildBackupExportBundle(backupId: string) {
    return this.createBackupBundlePayload(backupId);
  }

  getBackupFile(backupId: string) {
    const row = db.prepare(`
      SELECT id, file_path as filePath, file_name as fileName
      FROM backups
      WHERE id = ?
    `).get(backupId) as { id: string; filePath: string; fileName: string | null } | undefined;
    if (!row) throw new Error('النسخة الاحتياطية غير موجودة');
    if (!fs.existsSync(row.filePath)) throw new Error('ملف النسخة الاحتياطية غير موجود على القرص');
    return {
      id: row.id,
      filePath: row.filePath,
      fileName: row.fileName ?? path.basename(row.filePath)
    };
  }

  restoreBackup(backupId: string, actorUserId = 'user-admin') {
    this.permissionService.ensure(actorUserId, 'Settings', 'manage', 'ليس لديك صلاحية استعادة نسخة احتياطية');
    const selected = db.prepare(`
      SELECT id, file_path as filePath, file_name as fileName, checksum
      FROM backups
      WHERE id = ?
    `).get(backupId) as { id: string; filePath: string; fileName: string | null; checksum: string } | undefined;
    if (!selected) throw new Error('النسخة الاحتياطية غير موجودة');
    if (!fs.existsSync(selected.filePath)) throw new Error('ملف النسخة الاحتياطية غير موجود على القرص');

    const actualChecksum = sha256File(selected.filePath);
    if (actualChecksum !== selected.checksum) {
      throw new Error('النسخة الاحتياطية فشلت في التحقق ولا يمكن الاستعادة منها');
    }

    const sourceDb = getDatabasePath();
    const backupsDir = path.join(getDataDir(), 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const guardFileName = `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
    const guardPath = path.join(backupsDir, guardFileName);
    fs.copyFileSync(sourceDb, guardPath);
    const guardMediaCaptured = copyDirectory(this.getProductMediaDir(), this.getBackupMediaDir(guardFileName));
    const guardChecksum = sha256File(guardPath);
    const guardSize = fs.statSync(guardPath).size;

    closeDb();
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = `${sourceDb}${suffix}`;
      if (fs.existsSync(sidecar)) fs.rmSync(sidecar, { force: true });
    }
    fs.copyFileSync(selected.filePath, sourceDb);
    const selectedMediaDir = this.getBackupMediaDir(selected.fileName ?? path.basename(selected.filePath));
    const liveMediaDir = this.getProductMediaDir();
    if (fs.existsSync(selectedMediaDir)) {
      copyDirectory(selectedMediaDir, liveMediaDir);
    } else {
      removeDirectory(liveMediaDir);
    }
    reopenDb();
    const migrations = runMigrations();
    const seed = runSeed();
    const mediaMigration = this.productMediaService.migrateLegacyMediaToManagedStorage('system-restore');
    const now = new Date().toISOString();

    db.prepare(`
      INSERT OR IGNORE INTO backups (id, file_path, file_name, file_size, source_type, checksum, verified_at, created_at, created_by, restore_count, last_restored_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)
    `).run(crypto.randomUUID(), guardPath, guardFileName, guardSize, 'pre_restore_guard', guardChecksum, now, now, actorUserId);

    db.prepare(`
      UPDATE backups
      SET restore_count = COALESCE(restore_count, 0) + 1,
          last_restored_at = ?,
          verified_at = ?
      WHERE id = ?
    `).run(now, now, backupId);

    return {
      restoredAt: now,
      restoredBackupId: backupId,
      restoredFileName: selected.fileName ?? path.basename(selected.filePath),
      guardBackup: {
        fileName: guardFileName,
        checksum: guardChecksum,
        fileSize: guardSize,
        mediaCaptured: guardMediaCaptured
      },
      migrations,
      seed,
      health: this.getHealthSummary()
    };
  }
}
