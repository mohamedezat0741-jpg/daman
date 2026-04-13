import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { AuditService } from './audit.service.js';
import { DocumentService } from './document.service.js';
import {
  getCustomerMessagePayload,
  getCustomerStatementPayload,
  getSaleMessagePayload,
  getSupplierMessagePayload,
  getSupplierStatementPayload
} from './whatsapp/payloads.js';
import {
  cancelQueueRow,
  createOutgoingLog,
  deferQueueRow,
  deleteTemplateRow,
  finalizeOutgoingLog,
  getQueueItem,
  getQueueOverview,
  getQueueRows,
  getRecentSendTimestamp,
  listLogs,
  listTemplates,
  mapSendError,
  markQueueFailed,
  markQueueInvalid,
  markQueueRetry,
  markQueueSent,
  queueMessageRow,
  resolveChatId,
  retryQueueRow,
  saveTemplateRow,
  startQueueProcessing
} from './whatsapp/store.js';
import {
  extractDigits,
  getBrowserProfileDir,
  getSessionDir,
  loadWhatsAppConfig,
  normalizePhone,
  QRCode,
  type SendMessageInput,
  safeJsonParse,
  toChatId,
  type WhatsAppConfig,
  type WhatsAppStatus
} from './whatsapp/shared.js';

const require = createRequire(import.meta.url);

type SendAttachmentInput = SendMessageInput & { attachmentPath: string; attachmentCaption?: string | null };

export class WhatsAppService {
  private client: any | null = null;
  private initializing: Promise<any> | null = null;
  private reconnecting: Promise<WhatsAppStatus> | null = null;
  private state = 'idle';
  private qrCodeDataUrl: string | null = null;
  private lastQrAt: string | null = null;
  private lastError: string | null = null;
  private me: string | null = null;
  private info = 'الخدمة لم تبدأ بعد';
  private reconnectTimer: NodeJS.Timeout | null = null;
  private lidWorkaroundApplied = false;
  private lifecycleToken = 0;
  private browserPid: number | null = null;

  constructor(private readonly auditService = new AuditService(), private readonly documentService = new DocumentService()) {}

  private getConfig(): Required<WhatsAppConfig> {
    return loadWhatsAppConfig();
  }

  private getSessionDir(sessionName: string) {
    return getSessionDir(sessionName);
  }

  private getBrowserProfileDir(sessionName: string) {
    return getBrowserProfileDir(sessionName);
  }

  private loadDependency() {
    try {
      const library = require('whatsapp-web.js');
      return { ok: true as const, library };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تعذر تحميل مكتبة whatsapp-web.js';
      this.lastError = `${message}. ثبت الحزمة whatsapp-web.js أولًا.`;
      this.state = 'dependency_missing';
      this.info = 'مكتبة واتساب غير مثبتة';
      return { ok: false as const, error: this.lastError };
    }
  }

  private scheduleReconnect(reason: string) {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.reconnecting || this.initializing) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.reconnect(reason);
    }, 4000);
  }

  private async buildQrDataUrl(qrText: string) {
    return QRCode.toDataURL(qrText, { errorCorrectionLevel: 'M', margin: 1, width: 260 });
  }

  private isTerminalState(state: string) {
    return ['idle', 'disconnected', 'logged_out', 'init_failed', 'auth_failure', 'dependency_missing', 'disabled'].includes(state);
  }

  private isBrowserAlreadyRunningError(error: unknown) {
    const raw = error instanceof Error ? error.message : String(error ?? '');
    return /browser is already running for .*userDataDir/i.test(raw);
  }

  private formatInitError(error: unknown, sessionName: string) {
    const raw = error instanceof Error ? error.message : 'فشل تشغيل عميل واتساب';
    if (this.isBrowserAlreadyRunningError(error)) {
      return `ملف جلسة المتصفح محجوز الآن للجلسة ${sessionName}. السبب المعتاد: يوجد Chrome أو Chromium قديم ما زال شغال على نفس جلسة واتساب. أغلق العملية القديمة أو استخدم "فصل الجلسة" ثم أعد المحاولة.`;
    }
    return raw;
  }

  private captureBrowserHandle(client: any) {
    try {
      const pid = client?.pupBrowser?.process?.()?.pid;
      this.browserPid = typeof pid === 'number' ? pid : null;
    } catch {
      this.browserPid = null;
    }
  }

  private removeBrowserArtifacts(sessionName: string) {
    const browserDir = this.getBrowserProfileDir(sessionName);
    for (const fileName of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort']) {
      try {
        fs.rmSync(`${browserDir}/${fileName}`, { force: true, recursive: true });
      } catch {
        // ignore stale file cleanup errors
      }
    }
  }

  private killBrowserProcessesForProfile(sessionName: string) {
    const profileDir = this.getBrowserProfileDir(sessionName);
    const quotedProfileDir = profileDir.replace(/\\/g, '\\\\').replace(/'/g, "''");

    if (typeof this.browserPid === 'number') {
      try {
        process.kill(this.browserPid, 'SIGKILL');
      } catch {
        // ignore if already dead
      }
      this.browserPid = null;
    }

    if (process.platform === 'win32') {
      const script = [
        `$target = '${quotedProfileDir}'`,
        `Get-CimInstance Win32_Process |`,
        `Where-Object { $_.CommandLine -and $_.CommandLine -like "*$target*" -and $_.Name -match 'chrome|chromium|msedge' } |`,
        `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`
      ].join(' ');
      try {
        spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
      } catch {
        // ignore best-effort cleanup failure
      }
      return;
    }

    try {
      const result = spawnSync('ps', ['-ax', '-o', 'pid=,command='], { encoding: 'utf8' });
      const output = String(result.stdout ?? '');
      for (const line of output.split('\n')) {
        if (!line.includes(profileDir) || !/(chrome|chromium|msedge)/i.test(line)) continue;
        const pid = Number.parseInt(line.trim().split(/\s+/, 1)[0] ?? '', 10);
        if (!Number.isFinite(pid)) continue;
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // ignore per-process failures
        }
      }
    } catch {
      // ignore best-effort cleanup failure
    }
  }

  private async cleanupOrphanBrowser(sessionName: string) {
    this.killBrowserProcessesForProfile(sessionName);
    this.removeBrowserArtifacts(sessionName);
  }

  private async teardownClientInstance(client: any, sessionName: string, removeSession: boolean) {
    try {
      if (removeSession && typeof client?.logout === 'function') await client.logout();
    } catch {
      // ignore logout errors
    }

    try {
      if (typeof client?.destroy === 'function') await client.destroy();
    } catch {
      // ignore destroy errors
    }

    try {
      if (typeof client?.pupBrowser?.close === 'function') await client.pupBrowser.close();
    } catch {
      // ignore browser close errors
    }

    try {
      const pid = client?.pupBrowser?.process?.()?.pid;
      if (typeof pid === 'number') {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // ignore kill failure
        }
      }
    } catch {
      // ignore pid extraction failure
    }

    await this.cleanupOrphanBrowser(sessionName);
  }

  async ensureClient(forceRecreate = false) {
    const config = this.getConfig();
    if (!config.enabled) {
      this.state = 'disabled';
      this.info = 'خدمة واتساب معطلة من الإعدادات';
      return null;
    }

    if (forceRecreate) await this.destroyClient(false);
    if (this.client && !this.isTerminalState(this.state)) return this.client;
    if (this.initializing) return this.initializing;

    const loaded = this.loadDependency();
    if (!loaded.ok) return null;

    const { Client, LocalAuth } = loaded.library;
    const sessionDir = this.getSessionDir(config.sessionName);
    fs.mkdirSync(sessionDir, { recursive: true });
    fs.mkdirSync(this.getBrowserProfileDir(config.sessionName), { recursive: true });
    await this.cleanupOrphanBrowser(config.sessionName);

    const runToken = ++this.lifecycleToken;
    const isCurrentRun = () => runToken === this.lifecycleToken;

    this.initializing = (async () => {
      this.state = 'initializing';
      this.info = 'جاري تهيئة جلسة واتساب';
      this.lastError = null;
      this.lidWorkaroundApplied = false;
      this.qrCodeDataUrl = null;

      const client = new Client({
        authStrategy: new LocalAuth({ clientId: config.sessionName, dataPath: sessionDir }),
        puppeteer: {
          headless: config.headless,
          executablePath: config.browserExecutablePath || undefined,
          args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
        }
      });

      client.on('qr', async (qr: string) => {
        if (!isCurrentRun()) return;
        this.state = 'qr_ready';
        this.info = 'امسح QR من واتساب على الهاتف';
        this.lastQrAt = new Date().toISOString();
        this.qrCodeDataUrl = await this.buildQrDataUrl(qr);
      });

      client.on('authenticated', () => {
        if (!isCurrentRun()) return;
        this.state = 'authenticated';
        this.info = 'تمت المصادقة بنجاح';
        this.lastError = null;
      });

      client.on('ready', () => {
        if (!isCurrentRun()) return;
        this.state = 'ready';
        this.info = 'واتساب متصل وجاهز للإرسال';
        this.qrCodeDataUrl = null;
        this.me = client.info?.wid?.user ?? null;
        this.captureBrowserHandle(client);
        void this.applyLidRuntimeWorkaround(client);
      });

      client.on('auth_failure', (message: string) => {
        if (!isCurrentRun()) return;
        this.state = 'auth_failure';
        this.lastError = message || 'فشل تسجيل الدخول في واتساب';
        this.info = 'فشل المصادقة. ستحتاج مسح QR جديد.';
      });

      client.on('disconnected', (reason: string) => {
        if (!isCurrentRun()) return;
        this.state = 'disconnected';
        this.info = `تم فصل جلسة واتساب: ${reason}`;
        this.client = null;
        this.browserPid = null;
        if (this.getConfig().enabled) this.scheduleReconnect(reason || 'disconnected');
      });

      try {
        await client.initialize();
        if (!isCurrentRun()) {
          await this.teardownClientInstance(client, config.sessionName, false);
          return null;
        }
        this.client = client;
        this.captureBrowserHandle(client);
        return client;
      } catch (error) {
        await this.teardownClientInstance(client, config.sessionName, false);
        if (!isCurrentRun()) return null;
        this.state = 'init_failed';
        this.lastError = this.formatInitError(error, config.sessionName);
        this.info = 'تعذر تشغيل عميل واتساب';
        this.client = null;
        throw new Error(this.lastError);
      } finally {
        if (this.initializing) this.initializing = null;
      }
    })();

    return this.initializing;
  }

  async getStatus(): Promise<WhatsAppStatus> {
    const config = this.getConfig();
    if (config.autoStart && !this.client && !this.initializing && !this.reconnecting && config.enabled) {
      void this.ensureClient(false).catch(() => undefined);
    }

    return {
      state: this.state,
      connected: this.state === 'ready',
      qrCodeDataUrl: this.qrCodeDataUrl,
      lastQrAt: this.lastQrAt,
      lastError: this.lastError,
      sessionName: config.sessionName,
      autoStart: config.autoStart,
      enabled: config.enabled,
      headless: config.headless,
      me: this.me,
      info: this.info,
      dependencyReady: this.loadDependency().ok
    };
  }

  private async applyLidRuntimeWorkaround(client: any, force = false) {
    if (!client?.pupPage || (this.lidWorkaroundApplied && !force)) return;
    try {
      const applied = await client.pupPage.evaluate((forcePatch: boolean) => {
        const anyWindow = window as typeof window & { __DAMAN_LID_FIX__?: boolean; injectToFunction?: any };
        if (anyWindow.__DAMAN_LID_FIX__ && !forcePatch) return true;
        if (typeof anyWindow.injectToFunction !== 'function') return false;

        anyWindow.injectToFunction(
          { module: 'WAWebLid1X1MigrationGating', function: 'Lid1X1MigrationUtils.isLidMigrated' },
          (func: (...args: any[]) => unknown, ...args: any[]) => {
            try {
              return typeof func === 'function' ? func(...args) : false;
            } catch {
              return false;
            }
          }
        );

        anyWindow.__DAMAN_LID_FIX__ = true;
        return true;
      }, force);

      if (applied) this.lidWorkaroundApplied = true;
    } catch {
      // ignore runtime patch failure and continue with normal flow
    }
  }

  private async warmupChat(client: any, chatId: string) {
    try {
      if (typeof client.getChatById === 'function') await client.getChatById(chatId);
    } catch {
      // ignore warmup failure and continue send attempt
    }
  }

  private async sendTextWithRetry(client: any, chatId: string, message: string) {
    try {
      return await client.sendMessage(chatId, message);
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error ?? '');
      if (!/No LID for user/i.test(raw)) throw error;
      await this.applyLidRuntimeWorkaround(client, true);
      await this.warmupChat(client, chatId);
      return client.sendMessage(chatId, message);
    }
  }

  private async sendMediaWithRetry(client: any, chatId: string, media: any, options?: any) {
    try {
      return await client.sendMessage(chatId, media, options);
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error ?? '');
      if (!/No LID for user/i.test(raw)) throw error;
      await this.applyLidRuntimeWorkaround(client, true);
      await this.warmupChat(client, chatId);
      return client.sendMessage(chatId, media, options);
    }
  }

  listLogs(input: number | { limit?: number; search?: string; status?: string } = 100) {
    return listLogs(input);
  }

  listTemplates() {
    return listTemplates();
  }

  saveTemplate(input: { id?: string; code: string; name: string; bodyText: string; isActive?: boolean; actorUserId: string }) {
    const result = saveTemplateRow(input);
    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: result.updated ? 'whatsapp.template_updated' : 'whatsapp.template_created',
      moduleKey: 'Settings',
      entityType: 'whatsapp_template',
      entityId: result.templateId,
      metadata: { code: input.code, name: input.name },
      createdAt: result.createdAt
    });
    return { templateId: result.templateId };
  }

  deleteTemplate(input: { templateId: string; actorUserId: string }) {
    const result = deleteTemplateRow(input.templateId);
    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'whatsapp.template_deleted',
      moduleKey: 'Settings',
      entityType: 'whatsapp_template',
      entityId: input.templateId,
      metadata: {},
      createdAt: new Date().toISOString()
    });
    return result;
  }

  queueMessage(input: SendMessageInput) {
    const result = queueMessageRow(input);
    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'whatsapp.message_queued',
      moduleKey: 'Settings',
      entityType: input.entityType,
      entityId: input.entityId ?? result.queueId,
      metadata: { queueId: result.queueId, phone: result.phone, messageType: input.messageType },
      createdAt: result.queuedAt
    });
    return { queueId: result.queueId, queuedAt: result.queuedAt };
  }

  async processQueue(limit = 20) {
    const rows = getQueueRows(limit);
    const results: Array<{ queueId: string; ok: boolean; error?: string; status?: string }> = [];
    const touchedPhones = new Set<string>();

    for (const row of rows) {
      const normalizedPhone = normalizePhone(row.recipient_phone);
      if (!normalizedPhone) {
        markQueueInvalid(row.id, 'رقم واتساب غير صالح');
        results.push({ queueId: row.id, ok: false, error: 'رقم واتساب غير صالح', status: 'failed' });
        continue;
      }

      if (touchedPhones.has(normalizedPhone) || this.isRateLimited(normalizedPhone)) {
        deferQueueRow(row.id, 'تم تأجيل الرسالة مؤقتًا لتفادي الإرسال السريع المتكرر لنفس الرقم');
        results.push({ queueId: row.id, ok: false, error: 'مؤجل بسبب Rate Limit', status: 'deferred' });
        continue;
      }

      try {
        startQueueProcessing(row.id);
        await this.sendMessage({
          phone: normalizedPhone,
          message: row.message_body,
          entityType: row.entity_type,
          entityId: row.entity_id ?? undefined,
          recipientName: row.recipient_name ?? null,
          actorUserId: row.actor_user_id,
          messageType: row.message_type
        });
        markQueueSent(row.id);
        touchedPhones.add(normalizedPhone);
        results.push({ queueId: row.id, ok: true, status: 'sent' });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'فشل معالجة الطابور';
        const attempts = Number(row.attempts_count ?? 0) + 1;
        if (attempts >= 3) {
          markQueueFailed(row.id, message);
          results.push({ queueId: row.id, ok: false, error: message, status: 'failed' });
        } else {
          markQueueRetry(row.id, message, attempts);
          results.push({ queueId: row.id, ok: false, error: message, status: 'retrying' });
        }
      }
    }
    return { processed: results.length, results };
  }

  cancelQueueItem(input: { queueId: string; actorUserId: string }) {
    const row = getQueueItem(input.queueId);
    if (!row) throw new Error('عنصر الطابور غير موجود');
    if (!['pending', 'processing'].includes(String(row.status))) throw new Error('لا يمكن إلغاء هذا العنصر بعد الآن');
    cancelQueueRow(input.queueId);
    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'whatsapp.queue_cancelled',
      moduleKey: 'Settings',
      entityType: 'whatsapp_queue',
      entityId: input.queueId,
      metadata: { recipientPhone: row.recipientPhone, messageType: row.messageType },
      createdAt: new Date().toISOString()
    });
    return { queueId: input.queueId, status: 'cancelled' };
  }

  retryQueueItem(input: { queueId: string; actorUserId: string }) {
    const row = getQueueItem(input.queueId);
    if (!row) throw new Error('عنصر الطابور غير موجود');
    if (!['failed', 'cancelled'].includes(String(row.status))) throw new Error('إعادة المحاولة متاحة فقط للعناصر الفاشلة أو الملغاة');
    retryQueueRow(input.queueId);
    this.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'whatsapp.queue_retried',
      moduleKey: 'Settings',
      entityType: 'whatsapp_queue',
      entityId: input.queueId,
      metadata: { recipientPhone: row.recipientPhone, messageType: row.messageType },
      createdAt: new Date().toISOString()
    });
    return { queueId: input.queueId, status: 'pending' };
  }

  getQueueOverview() {
    return getQueueOverview();
  }

  private isRateLimited(phone: string, windowMs = 15000) {
    const now = Date.now();
    const latest = getRecentSendTimestamp(phone);
    return latest > 0 && now - latest < windowMs;
  }

  private async sendPreparedText(input: SendMessageInput) {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new Error('رقم واتساب غير صالح');
    if (!input.message.trim()) throw new Error('نص الرسالة فارغ');

    const logId = createOutgoingLog({
      direction: 'outgoing',
      entityType: input.entityType,
      entityId: input.entityId,
      recipientName: input.recipientName,
      recipientPhone: phone,
      messageType: input.messageType,
      messageBody: input.message.trim(),
      actorUserId: input.actorUserId
    });

    try {
      const client = await this.ensureClient(false);
      if (!client || this.state !== 'ready') throw new Error('واتساب غير متصل بعد. امسح QR أو أعد الاتصال.');
      await this.applyLidRuntimeWorkaround(client);
      const chatId = await resolveChatId(client, phone);
      await this.warmupChat(client, chatId);
      const result = await this.sendTextWithRetry(client, chatId, input.message.trim());
      const messageId = result?.id?._serialized ?? result?.id?.id ?? null;
      finalizeOutgoingLog(logId, { status: 'sent', whatsappMessageId: messageId });
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'whatsapp.message_sent',
        moduleKey: 'Settings',
        entityType: input.entityType,
        entityId: input.entityId ?? logId,
        metadata: { rawPhone: input.phone, phone, digits: extractDigits(phone), chatId, messageType: input.messageType, logId, messageId },
        createdAt: new Date().toISOString()
      });
      return { logId, messageId, phone, chatId };
    } catch (error) {
      const message = mapSendError(error, phone);
      finalizeOutgoingLog(logId, { status: 'failed', errorMessage: message });
      throw new Error(message);
    }
  }

  private async sendMessageWithAttachment(input: SendAttachmentInput) {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new Error('رقم الهاتف غير صالح');
    if (!fs.existsSync(input.attachmentPath)) throw new Error('ملف المرفق غير موجود');

    const logId = createOutgoingLog({
      direction: 'outgoing',
      entityType: input.entityType,
      entityId: input.entityId,
      recipientName: input.recipientName,
      recipientPhone: phone,
      messageType: input.messageType,
      messageBody: input.message.trim(),
      actorUserId: input.actorUserId
    });

    try {
      const client = await this.ensureClient(false);
      if (!client || this.state !== 'ready') throw new Error('واتساب غير متصل بعد. امسح QR أو أعد الاتصال.');
      await this.applyLidRuntimeWorkaround(client);
      const chatId = await resolveChatId(client, phone);
      await this.warmupChat(client, chatId);
      const dependency = this.loadDependency();
      if (!dependency.ok) throw new Error(dependency.error);
      const media = dependency.library.MessageMedia.fromFilePath(input.attachmentPath);
      const result = await this.sendMediaWithRetry(client, chatId, media, { caption: input.attachmentCaption || input.message.trim(), sendMediaAsDocument: true });
      const messageId = result?.id?._serialized ?? result?.id?.id ?? null;
      finalizeOutgoingLog(logId, { status: 'sent', whatsappMessageId: messageId });
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'whatsapp.message_sent',
        moduleKey: 'Settings',
        entityType: input.entityType,
        entityId: input.entityId ?? logId,
        metadata: { rawPhone: input.phone, phone, digits: extractDigits(phone), chatId, messageType: input.messageType, logId, messageId, attachmentPath: input.attachmentPath },
        createdAt: new Date().toISOString()
      });
      return { logId, messageId, phone, chatId, attachmentPath: input.attachmentPath };
    } catch (error) {
      const message = mapSendError(error, phone);
      finalizeOutgoingLog(logId, { status: 'failed', errorMessage: message });
      throw new Error(message);
    }
  }

  async sendMessage(input: SendMessageInput) {
    return this.sendPreparedText(input);
  }

  async sendInvoice(saleId: string, actorUserId: string) {
    const payload = getSaleMessagePayload(saleId);
    const document = await this.documentService.exportArchiveDocumentPdf('sale', saleId);
    return this.sendMessageWithAttachment({
      phone: payload.phone,
      message: payload.message,
      entityType: 'sale',
      entityId: payload.entityId,
      recipientName: payload.recipientName,
      actorUserId,
      messageType: 'invoice',
      attachmentPath: document.filePath,
      attachmentCaption: `فاتورتك جاهزة: ${payload.recipientName}`
    });
  }

  async sendCustomerStatement(customerId: string, actorUserId: string) {
    const payload = getCustomerStatementPayload(customerId);
    const document = await this.documentService.exportCustomerStatementPdf(customerId);
    return this.sendMessageWithAttachment({
      phone: payload.phone,
      message: payload.message,
      entityType: 'customer',
      entityId: payload.entityId,
      recipientName: payload.recipientName,
      actorUserId,
      messageType: 'account_statement',
      attachmentPath: document.filePath,
      attachmentCaption: `كشف حساب العميل ${payload.recipientName} مع التذكير بالمديونية`
    });
  }

  async sendCustomerMessage(customerId: string, message: string, actorUserId: string) {
    const payload = getCustomerMessagePayload(customerId, message);
    return this.sendPreparedText({
      phone: payload.phone,
      message: payload.message,
      entityType: 'customer',
      entityId: payload.entityId,
      recipientName: payload.recipientName,
      actorUserId,
      messageType: 'free_text'
    });
  }

  async sendSupplierStatement(supplierId: string, actorUserId: string) {
    const payload = getSupplierStatementPayload(supplierId);
    const document = await this.documentService.exportSupplierStatementPdf(supplierId);
    return this.sendMessageWithAttachment({
      phone: payload.phone,
      message: payload.message,
      entityType: 'supplier',
      entityId: payload.entityId,
      recipientName: payload.recipientName,
      actorUserId,
      messageType: 'account_statement',
      attachmentPath: document.filePath,
      attachmentCaption: `كشف حساب العميل ${payload.recipientName} مع التذكير بالمديونية`
    });
  }

  async sendSupplierMessage(supplierId: string, message: string, actorUserId: string) {
    const payload = getSupplierMessagePayload(supplierId, message);
    return this.sendPreparedText({
      phone: payload.phone,
      message: payload.message,
      entityType: 'supplier',
      entityId: payload.entityId,
      recipientName: payload.recipientName,
      actorUserId,
      messageType: 'free_text'
    });
  }

  async sendTestMessage(actorUserId: string) {
    const config = this.getConfig();
    if (!config.testPhone) throw new Error('احفظ رقم الاختبار أولًا من إعدادات واتساب');
    return this.sendPreparedText({
      phone: config.testPhone,
      message: config.testMessage,
      entityType: 'system',
      actorUserId,
      messageType: 'test',
      recipientName: 'اختبار داخلي'
    });
  }

  async reconnect(reason = 'manual') {
    if (this.reconnecting) return this.reconnecting;

    this.reconnecting = (async () => {
      this.state = 'reconnecting';
      this.info = `جاري إعادة الاتصال (${reason})`;
      await this.destroyClient(false);
      await this.ensureClient(true);
      return this.getStatus();
    })();

    try {
      return await this.reconnecting;
    } finally {
      this.reconnecting = null;
    }
  }

  async disconnectSession(actorUserId = 'user-admin') {
    this.state = 'disconnecting';
    this.info = 'جاري فصل جلسة واتساب';
    await this.destroyClient(true);
    this.auditService.record({
      actorUserId,
      actionType: 'whatsapp.session_disconnected',
      moduleKey: 'Settings',
      entityType: 'whatsapp_session',
      entityId: this.getConfig().sessionName,
      metadata: { sessionName: this.getConfig().sessionName },
      createdAt: new Date().toISOString()
    });
    return this.getStatus();
  }

  async shutdown() {
    await this.destroyClient(false);
  }

  private async destroyClient(removeSession: boolean) {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.lifecycleToken += 1;
    const sessionName = this.getConfig().sessionName;
    const current = this.client;
    this.client = null;
    this.initializing = null;

    if (current) await this.teardownClientInstance(current, sessionName, removeSession);
    else await this.cleanupOrphanBrowser(sessionName);

    this.browserPid = null;

    if (removeSession) {
      fs.rmSync(this.getSessionDir(sessionName), { recursive: true, force: true });
      this.qrCodeDataUrl = null;
      this.lastQrAt = null;
      this.me = null;
      this.state = 'logged_out';
      this.info = 'تم فصل الجلسة وحذف بياناتها المحلية';
      return;
    }

    this.qrCodeDataUrl = null;
    this.me = null;
    this.state = 'idle';
    this.info = 'تم إيقاف عميل واتساب بأمان';
  }
}
