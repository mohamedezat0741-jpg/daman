import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import extractZip from 'extract-zip';
import JSZip from 'jszip';
import { db, closeDb, getDataDir, getDatabasePath, reopenDb } from '../db/database.js';
import { runMigrations } from '../db/migrate.js';
import { runSeed } from '../db/seed.js';
import { ProductMediaService } from './product-media.service.js';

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

type BackupBundleManifest = {
  version: 1;
  format: 'daman-backup-bundle';
  exportedAt: string;
  backup: {
    id: string;
    fileName: string;
    checksum: string;
    fileSize: number;
    sourceType: string | null;
    createdAt: string;
  };
  database: {
    entry: 'database.db';
    checksum: string;
    size: number;
  };
  media: {
    entry: 'media';
    included: boolean;
    filesCount: number;
  };
};

const REQUIRED_BACKUP_TABLES = [
  'app_settings',
  'products',
  'customers',
  'sales',
  'backups'
] as const;

function sha256File(filePath: string) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function countDirectoryFiles(targetDir: string) {
  if (!fs.existsSync(targetDir)) return 0;
  let count = 0;
  for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
    const fullPath = path.join(targetDir, entry.name);
    if (entry.isDirectory()) count += countDirectoryFiles(fullPath);
    else if (entry.isFile()) count += 1;
  }
  return count;
}

function addDirectoryToZip(zip: JSZip, sourceDir: string, zipDir: string) {
  if (!fs.existsSync(sourceDir)) return;
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const fullPath = path.join(sourceDir, entry.name);
    const zipPath = `${zipDir}/${entry.name}`;
    if (entry.isDirectory()) addDirectoryToZip(zip, fullPath, zipPath);
    else if (entry.isFile()) zip.file(zipPath, fs.readFileSync(fullPath));
  }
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

function validateDatabaseFile(databasePath: string) {
  if (!fs.existsSync(databasePath)) throw new Error('ملف قاعدة البيانات غير موجود');
  const probe = new DatabaseSync(databasePath, { readOnly: true, open: true });
  try {
    const integrity = String((probe.prepare(`PRAGMA integrity_check`).get() as { integrity_check?: string } | undefined)?.integrity_check ?? '').toLowerCase();
    if (integrity !== 'ok') throw new Error('فحص سلامة قاعدة البيانات فشل');

    const fkViolations = probe.prepare(`PRAGMA foreign_key_check`).all() as Array<Record<string, unknown>>;
    if (fkViolations.length > 0) throw new Error('قاعدة البيانات تحتوي على علاقات مكسورة');

    const tableRows = probe.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{ name: string }>;
    const tables = new Set(tableRows.map((row) => row.name));
    const missing = REQUIRED_BACKUP_TABLES.filter((table) => !tables.has(table));
    if (missing.length > 0) throw new Error(`قاعدة البيانات لا تخص DAMAN أو ناقصة جداول أساسية: ${missing.join(', ')}`);

    return {
      checksum: sha256File(databasePath),
      fileSize: fs.statSync(databasePath).size,
      requiredTables: [...REQUIRED_BACKUP_TABLES]
    };
  } finally {
    probe.close();
  }
}

export class SystemService {
  private initialized = false;
  private readonly productMediaService = new ProductMediaService();

  private getProductMediaDir() {
    return path.join(getDataDir(), 'product-media');
  }

  private getBackupsDir() {
    return path.join(getDataDir(), 'backups');
  }

  private getBackupMediaDir(fileName: string) {
    return path.join(this.getBackupsDir(), `${fileName.replace(/\.db$/i, '')}-media`);
  }

  private resolveBackupRow(backupId: string) {
    const row = db.prepare(`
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
      WHERE id = ?
    `).get(backupId) as BackupRow | undefined;
    if (!row) throw new Error('النسخة الاحتياطية غير موجودة');
    if (!fs.existsSync(row.filePath)) throw new Error('ملف النسخة الاحتياطية غير موجود على القرص');
    return row;
  }

  ensureInitialized() {
    if (this.initialized) return this.getHealthSummary();
    fs.mkdirSync(getDataDir(), { recursive: true });
    const migrations = runMigrations();
    const seed = runSeed();
    const mediaMigration = this.productMediaService.migrateLegacyMediaToManagedStorage('system-init');
    this.initialized = true;
    return {
      ...this.getHealthSummary(),
      migrations,
      seed,
      mediaMigration
    };
  }

  repairDatabase() {
    fs.mkdirSync(getDataDir(), { recursive: true });
    const migrations = runMigrations();
    const seed = runSeed();
    const mediaMigration = this.productMediaService.migrateLegacyMediaToManagedStorage('system-repair');
    this.initialized = true;
    return {
      repairedAt: new Date().toISOString(),
      migrations,
      seed,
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
    const staff = count('sales_staff');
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
      backupsDir: this.getBackupsDir(),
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
    const source = getDatabasePath();
    if (!fs.existsSync(source)) throw new Error('ملف قاعدة البيانات غير موجود');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    const backupsDir = this.getBackupsDir();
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
    const row = this.resolveBackupRow(backupId);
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

  getBackupFile(backupId: string) {
    const row = this.resolveBackupRow(backupId);
    return {
      id: row.id,
      filePath: row.filePath,
      fileName: row.fileName ?? path.basename(row.filePath)
    };
  }

  async buildBackupExportBundle(backupId: string) {
    const row = this.resolveBackupRow(backupId);
    const fileName = row.fileName ?? path.basename(row.filePath);
    const actualChecksum = sha256File(row.filePath);
    if (actualChecksum !== row.checksum) throw new Error('لا يمكن تصدير نسخة فاشلة التحقق');

    const mediaDir = this.getBackupMediaDir(fileName);
    const mediaIncluded = fs.existsSync(mediaDir);
    const manifest: BackupBundleManifest = {
      version: 1,
      format: 'daman-backup-bundle',
      exportedAt: new Date().toISOString(),
      backup: {
        id: row.id,
        fileName,
        checksum: row.checksum,
        fileSize: fs.statSync(row.filePath).size,
        sourceType: row.sourceType,
        createdAt: row.createdAt
      },
      database: {
        entry: 'database.db',
        checksum: row.checksum,
        size: fs.statSync(row.filePath).size
      },
      media: {
        entry: 'media',
        included: mediaIncluded,
        filesCount: mediaIncluded ? countDirectoryFiles(mediaDir) : 0
      }
    };

    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(manifest, null, 2));
    zip.file('database.db', fs.readFileSync(row.filePath));
    if (mediaIncluded) addDirectoryToZip(zip, mediaDir, 'media');

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-backup-bundle-'));
    const bundleFileName = `${fileName.replace(/\.db$/i, '')}.daman-backup`;
    const bundlePath = path.join(tempDir, bundleFileName);
    const content = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
    fs.writeFileSync(bundlePath, content);

    return {
      fileName: bundleFileName,
      filePath: bundlePath,
      cleanup: () => fs.rmSync(tempDir, { recursive: true, force: true })
    };
  }

  async importBackupFile(importFilePath: string, actorUserId = 'user-admin') {
    if (!fs.existsSync(importFilePath)) throw new Error('ملف النسخة المحدد غير موجود');
    const ext = path.extname(importFilePath).toLowerCase();
    const now = new Date().toISOString();
    const backupsDir = this.getBackupsDir();
    fs.mkdirSync(backupsDir, { recursive: true });

    let validatedDbPath = importFilePath;
    let mediaSourceDir: string | null = null;
    let sourceKind: 'database_file' | 'bundle' = 'database_file';
    let manifest: BackupBundleManifest | null = null;
    let cleanupTemp: (() => void) | null = null;

    try {
      if (ext === '.zip' || ext === '.daman-backup') {
        sourceKind = 'bundle';
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-import-bundle-'));
        cleanupTemp = () => fs.rmSync(tempDir, { recursive: true, force: true });
        await extractZip(importFilePath, { dir: tempDir });
        const manifestPath = path.join(tempDir, 'manifest.json');
        const databasePath = path.join(tempDir, 'database.db');
        if (!fs.existsSync(manifestPath)) throw new Error('الحزمة لا تحتوي على manifest.json');
        if (!fs.existsSync(databasePath)) throw new Error('الحزمة لا تحتوي على database.db');
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupBundleManifest;
        if (manifest.format !== 'daman-backup-bundle' || manifest.version !== 1) throw new Error('صيغة الحزمة غير مدعومة');
        const bundleChecksum = sha256File(databasePath);
        if (bundleChecksum !== manifest.database.checksum) throw new Error('الحزمة تالفة: checksum قاعدة البيانات لا يطابق manifest');
        validatedDbPath = databasePath;
        const candidateMediaDir = path.join(tempDir, 'media');
        mediaSourceDir = fs.existsSync(candidateMediaDir) ? candidateMediaDir : null;
      }

      const validation = validateDatabaseFile(validatedDbPath);
      const importedFileName = `imported-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
      const targetDbPath = path.join(backupsDir, importedFileName);
      fs.copyFileSync(validatedDbPath, targetDbPath);
      const mediaIncluded = Boolean(mediaSourceDir && fs.existsSync(mediaSourceDir));
      if (mediaIncluded && mediaSourceDir) copyDirectory(mediaSourceDir, this.getBackupMediaDir(importedFileName));
      else removeDirectory(this.getBackupMediaDir(importedFileName));

      const checksum = sha256File(targetDbPath);
      if (manifest && checksum !== manifest.database.checksum) throw new Error('فشل تثبيت النسخة المستوردة: checksum بعد النسخ لا يطابق الحزمة');

      const backupId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO backups (id, file_path, file_name, file_size, source_type, checksum, verified_at, created_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        backupId,
        targetDbPath,
        importedFileName,
        validation.fileSize,
        sourceKind === 'bundle' ? 'imported_bundle' : 'imported_file',
        checksum,
        now,
        now,
        actorUserId
      );

      return {
        backupId,
        fileName: importedFileName,
        originalFileName: path.basename(importFilePath),
        mediaIncluded,
        sourceKind,
        checksum
      };
    } finally {
      cleanupTemp?.();
    }
  }

  restoreBackup(backupId: string, actorUserId = 'user-admin') {
    const selected = this.resolveBackupRow(backupId);
    const actualChecksum = sha256File(selected.filePath);
    if (actualChecksum !== selected.checksum) {
      throw new Error('النسخة الاحتياطية فشلت في التحقق ولا يمكن الاستعادة منها');
    }

    const sourceDb = getDatabasePath();
    const backupsDir = this.getBackupsDir();
    fs.mkdirSync(backupsDir, { recursive: true });
    const guardFileName = `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
    const guardPath = path.join(backupsDir, guardFileName);
    fs.copyFileSync(sourceDb, guardPath);
    copyDirectory(this.getProductMediaDir(), this.getBackupMediaDir(guardFileName));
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
    if (fs.existsSync(selectedMediaDir)) copyDirectory(selectedMediaDir, liveMediaDir);
    else removeDirectory(liveMediaDir);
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
        fileSize: guardSize
      },
      mediaRestored: fs.existsSync(selectedMediaDir),
      migrations,
      seed,
      mediaMigration,
      health: this.getHealthSummary()
    };
  }
}
