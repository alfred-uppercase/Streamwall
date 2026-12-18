import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { readModuleSnapshot, writeModuleSnapshot } from './persistentDb.ts';
import type {
  AdminSmtpSettings,
  AdminSmtpStatus,
  BrevoSenderInfo,
  BrevoVerificationResult,
  BrokenReportStatus,
  ContentRequestStatus,
  EmailProvider,
  EmailTemplateConfig,
  EmailTemplateKey,
  MailLogEntry,
  StatusEmailNotificationsConfig,
} from '../shared/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '..', '.data');
const MAIL_FILE = path.join(DATA_DIR, 'tapenaka-mail.json');
const TEMPLATES_FILE = path.join(DATA_DIR, 'tapenaka-mail-templates.json');
const LOGS_FILE = path.join(DATA_DIR, 'tapenaka-mail-logs.json');

const VALID_REQUEST_STATUSES: ContentRequestStatus[] = [
  'pending',
  'in_progress',
  'added',
  'rejected',
];

const VALID_REPORT_STATUSES: BrokenReportStatus[] = ['pending', 'resolved', 'rejected'];

export const DEFAULT_STATUS_EMAIL_NOTIFICATIONS: StatusEmailNotificationsConfig = {
  requestsEnabled: true,
  requestStatuses: ['in_progress', 'added', 'rejected'],
  reportsEnabled: true,
  reportStatuses: ['resolved', 'rejected'],
};

interface StoredMailConfig {
  provider: EmailProvider;
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  resendApiKey: string;
  brevoApiKey: string;
  fromName: string;
  fromEmail: string;
  requireSignupConfirmation: boolean;
  statusNotifications: StatusEmailNotificationsConfig;
}

let resolveSiteNameFn: () => Promise<string> = async () => 'StreamWall';

export function setMailSiteNameResolver(fn: () => Promise<string>): void {
  resolveSiteNameFn = fn;
}

async function getActiveSiteName(): Promise<string> {
  try {
    const name = (await resolveSiteNameFn()).trim();
    return name || 'StreamWall';
  } catch {
    return 'StreamWall';
  }
}

function cloneDefaultStatusNotifications(): StatusEmailNotificationsConfig {
  return {
    requestsEnabled: DEFAULT_STATUS_EMAIL_NOTIFICATIONS.requestsEnabled,
    requestStatuses: [...DEFAULT_STATUS_EMAIL_NOTIFICATIONS.requestStatuses],
    reportsEnabled: DEFAULT_STATUS_EMAIL_NOTIFICATIONS.reportsEnabled,
    reportStatuses: [...DEFAULT_STATUS_EMAIL_NOTIFICATIONS.reportStatuses],
  };
}

function normalizeStatusNotifications(
  raw: unknown,
  fallback: StatusEmailNotificationsConfig
): StatusEmailNotificationsConfig {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<StatusEmailNotificationsConfig>;
  const reqStatuses = Array.isArray(obj.requestStatuses)
    ? [...new Set(obj.requestStatuses)].filter((s): s is ContentRequestStatus =>
        VALID_REQUEST_STATUSES.includes(s as ContentRequestStatus)
      )
    : [...fallback.requestStatuses];
  const repStatuses = Array.isArray(obj.reportStatuses)
    ? [...new Set(obj.reportStatuses)].filter((s): s is BrokenReportStatus =>
        VALID_REPORT_STATUSES.includes(s as BrokenReportStatus)
      )
    : [...fallback.reportStatuses];
  return {
    requestsEnabled:
      typeof obj.requestsEnabled === 'boolean' ? obj.requestsEnabled : fallback.requestsEnabled,
    requestStatuses: reqStatuses,
    reportsEnabled:
      typeof obj.reportsEnabled === 'boolean' ? obj.reportsEnabled : fallback.reportsEnabled,
    reportStatuses: repStatuses,
  };
}

function defaultMailConfig(): StoredMailConfig {
  const envResend = (process.env.RESEND_API_KEY || '').trim();
  const envBrevo = (process.env.BREVO_API_KEY || '').trim();
  const envSmtp = (process.env.SMTP_HOST || '').trim();
  const provider: EmailProvider = envResend ? 'resend' : envBrevo ? 'brevo' : 'smtp';
  return {
    provider,
    enabled: Boolean(envSmtp || envResend || envBrevo),
    host: envSmtp,
    port: Math.max(1, Math.min(65535, Number(process.env.SMTP_PORT) || 587)),
    secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
    user: (process.env.SMTP_USER || '').trim(),
    pass: (process.env.SMTP_PASS || '').trim(),
    resendApiKey: envResend,
    brevoApiKey: envBrevo,
    fromName: (process.env.SMTP_FROM_NAME || 'StreamWall').trim(),
    fromEmail: (process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || '').trim(),
    requireSignupConfirmation: true,
    statusNotifications: cloneDefaultStatusNotifications(),
  };
}

function normalizeProvider(val: unknown, fallback: EmailProvider): EmailProvider {
  if (val === 'smtp' || val === 'resend' || val === 'brevo') return val;
  return fallback;
}

function loadMailConfig(): StoredMailConfig {
  const parsed = readModuleSnapshot<Partial<StoredMailConfig>>('mail_config', MAIL_FILE);
  if (parsed) {
    const base = defaultMailConfig();
    return {
      provider: normalizeProvider(parsed.provider, base.provider),
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : base.enabled,
      host: typeof parsed.host === 'string' ? parsed.host : base.host,
      port:
        typeof parsed.port === 'number' && parsed.port > 0 && parsed.port <= 65535
          ? parsed.port
          : base.port,
      secure: typeof parsed.secure === 'boolean' ? parsed.secure : base.secure,
      user: typeof parsed.user === 'string' ? parsed.user : base.user,
      pass: typeof parsed.pass === 'string' ? parsed.pass : base.pass,
      resendApiKey: typeof parsed.resendApiKey === 'string' ? parsed.resendApiKey : base.resendApiKey,
      brevoApiKey: typeof parsed.brevoApiKey === 'string' ? parsed.brevoApiKey : base.brevoApiKey,
      fromName: typeof parsed.fromName === 'string' && parsed.fromName ? parsed.fromName : base.fromName,
      fromEmail: typeof parsed.fromEmail === 'string' ? parsed.fromEmail : base.fromEmail,
      requireSignupConfirmation: Boolean(parsed.requireSignupConfirmation),
      statusNotifications: normalizeStatusNotifications(
        parsed.statusNotifications,
        base.statusNotifications
      ),
    };
  }
  return defaultMailConfig();
}

function saveMailConfig(cfg: StoredMailConfig): void {
  writeModuleSnapshot('mail_config', cfg);
}

let mailConfig: StoredMailConfig = loadMailConfig();

// ───────────────────────────────────────────────────────────────────────────
// EDITABLE EMAIL TEMPLATES
// ───────────────────────────────────────────────────────────────────────────
export const EMAIL_TEMPLATE_KEYS: EmailTemplateKey[] = [
  'signup_welcome',
  'signup_verify',
  'email_change',
  'password_change',
  'subscription_activated',
  'subscription_expired',
  'password_reset',
  'request_status',
  'report_status',
];

const DEFAULT_EMAIL_COLORS = {
  bgColor: '#0f121a',
  cardBgColor: '#171c28',
  textColor: '#d1d5db',
  accentColor: '#e6a82e',
};

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

export function sanitizeEmailHtml(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let out = raw.slice(0, 16_000);
  // Strip active/dangerous tags completely including their body
  const blockTags = [
    'script',
    'iframe',
    'object',
    'embed',
    'applet',
    'form',
    'input',
    'textarea',
    'select',
    'button',
    'svg',
    'math',
    'style',
    'link',
    'meta',
    'base',
    'noscript',
    'template',
  ];
  for (const tag of blockTags) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), '');
    out = out.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), '');
    out = out.replace(new RegExp(`<\\/${tag}>`, 'gi'), '');
  }
  // Strip inline event handlers (onclick=, onload=, onerror=, etc.) and srcdoc / formaction
  out = out.replace(/\s+(on[a-z0-9_-]+|srcdoc|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Strip javascript:, vbscript:, data: URIs inside attributes or css values
  out = out.replace(/(javascript|vbscript)\s*:/gi, 'blocked:');
  out = out.replace(/data\s*:\s*(?:text\/html|image\/svg\+xml)/gi, 'blocked:');
  out = out.replace(/expression\s*\(/gi, 'blocked(');
  return out.trim();
}

function buildDefaultTemplates(): Record<EmailTemplateKey, EmailTemplateConfig> {
  const now = new Date().toISOString();
  return {
    signup_welcome: {
      key: 'signup_welcome',
      label: 'Mail d’inscription (Bienvenue)',
      description: 'Envoyé automatiquement après l’inscription (ou après confirmation du compte).',
      subject: 'Bienvenue sur {{site_name}}, {{username}} !',
      heading: 'Bienvenue sur {{site_name}} !',
      body: `Bonjour {{username}},

Votre compte membre ({{email}}) est maintenant actif sur {{site_name}}.
Vous pouvez dès maintenant enregistrer vos favoris, reprendre vos lectures et participer aux commentaires.`,
      ctaLabel: 'Accéder à {{site_name}}',
      ...DEFAULT_EMAIL_COLORS,
      useCustomHtml: false,
      customHtml: '',
      enabled: true,
      variables: ['username', 'email', 'site_name', 'app_url'],
      updatedAt: now,
    },
    signup_verify: {
      key: 'signup_verify',
      label: 'Mail d’inscription (Code à 6 chiffres)',
      description: 'Envoyé avec le code à 6 chiffres pour confirmer l’inscription.',
      subject: 'Votre code de confirmation {{site_name}} : {{code}}',
      heading: 'Confirmez votre adresse email',
      body: `Bonjour {{username}},

Merci pour votre inscription sur {{site_name}} avec l’adresse {{email}}.
Saisissez ce code de vérification à 6 chiffres (valable 15 minutes) pour activer votre compte :`,
      ctaLabel: '',
      ...DEFAULT_EMAIL_COLORS,
      useCustomHtml: false,
      customHtml: '',
      enabled: true,
      variables: ['code', 'username', 'email', 'site_name'],
      updatedAt: now,
    },
    email_change: {
      key: 'email_change',
      label: 'Changement d’adresse email (Code à 6 chiffres)',
      description: 'Envoyé vers la nouvelle adresse email avec un code à 6 chiffres pour valider le changement.',
      subject: 'Code changement d’email {{site_name}} : {{code}}',
      heading: 'Confirmez votre nouvelle adresse email',
      body: `Bonjour {{username}},

Vous avez demandé à remplacer votre adresse email ({{old_email}}) par {{email}} sur {{site_name}}.
Saisissez ce code de vérification à 6 chiffres (valable 15 minutes) pour confirmer la modification :`,
      ctaLabel: '',
      ...DEFAULT_EMAIL_COLORS,
      useCustomHtml: false,
      customHtml: '',
      enabled: true,
      variables: ['code', 'username', 'email', 'old_email', 'site_name'],
      updatedAt: now,
    },
    password_change: {
      key: 'password_change',
      label: 'Changement de mot de passe (Code à 6 chiffres)',
      description: 'Envoyé avec un code à 6 chiffres lorsqu’un membre modifie son mot de passe depuis son tableau de bord.',
      subject: 'Code changement de mot de passe {{site_name}} : {{code}}',
      heading: 'Confirmez votre changement de mot de passe',
      body: `Bonjour {{username}},

Vous avez demandé à modifier le mot de passe de votre compte {{site_name}} ({{email}}).
Saisissez ce code de vérification à 6 chiffres (valable 15 minutes) pour valider votre nouveau mot de passe :`,
      ctaLabel: '',
      ...DEFAULT_EMAIL_COLORS,
      useCustomHtml: false,
      customHtml: '',
      enabled: true,
      variables: ['code', 'username', 'email', 'site_name'],
      updatedAt: now,
    },
    subscription_activated: {
      key: 'subscription_activated',
      label: 'Souscription à une offre',
      description: 'Envoyé lorsqu’une offre Pro est activée (paiement auto, manuel ou attribution admin).',
      subject: 'Votre offre {{plan_name}} est activée — {{site_name}}',
      heading: 'Offre {{plan_name}} activée !',
      body: `Bonjour {{username}},

Félicitations ! Votre abonnement {{plan_name}} est maintenant actif sur {{site_name}}.
Validité : {{expires_at}}.

Profitez dès maintenant du lecteur Pro, de votre couronne dorée et de tous les avantages de votre offre.`,
      ctaLabel: 'Profiter de mon accès Pro',
      ...DEFAULT_EMAIL_COLORS,
      useCustomHtml: false,
      customHtml: '',
      enabled: true,
      variables: ['username', 'email', 'plan_name', 'expires_at', 'site_name', 'app_url'],
      updatedAt: now,
    },
    subscription_expired: {
      key: 'subscription_expired',
      label: 'Offre expirée',
      description: 'Envoyé automatiquement lorsque la durée de l’offre Pro arrive à expiration.',
      subject: 'Votre offre {{plan_name}} a expiré — {{site_name}}',
      heading: 'Votre offre {{plan_name}} est arrivée à expiration',
      body: `Bonjour {{username}},

Votre abonnement {{plan_name}} a expiré le {{expired_at}}. Votre compte est repassé automatiquement sur l’offre Basic (Gratuit).
Vous pouvez renouveler votre accès Pro à tout moment en un clic.`,
      ctaLabel: 'Renouveler mon offre Pro',
      ...DEFAULT_EMAIL_COLORS,
      useCustomHtml: false,
      customHtml: '',
      enabled: true,
      variables: ['username', 'email', 'plan_name', 'expired_at', 'renew_url', 'site_name'],
      updatedAt: now,
    },
    password_reset: {
      key: 'password_reset',
      label: 'Mot de passe oublié (Code à 6 chiffres)',
      description: 'Envoyé avec un code à 6 chiffres lors d’une demande de réinitialisation de mot de passe.',
      subject: 'Code de réinitialisation {{site_name}} : {{code}}',
      heading: 'Réinitialisation du mot de passe',
      body: `Bonjour {{username}},

Vous avez demandé à réinitialiser le mot de passe de votre compte {{site_name}} ({{email}}).
Saisissez ce code de vérification à 6 chiffres (valable 15 minutes) pour choisir un nouveau mot de passe :`,
      ctaLabel: '',
      ...DEFAULT_EMAIL_COLORS,
      useCustomHtml: false,
      customHtml: '',
      enabled: true,
      variables: ['code', 'username', 'email', 'site_name'],
      updatedAt: now,
    },
    request_status: {
      key: 'request_status',
      label: 'Statut demande de titre',
      description: 'Envoyé au demandeur lors de la création ou du changement de statut d’une demande de film/série (configurable dans Demandes).',
      subject: 'Votre demande « {{request_title}} » : {{status_label}} — {{site_name}}',
      heading: 'Mise à jour de votre demande',
      body: `Bonjour {{username}},

Le statut de votre demande d’ajout ({{media_type}}) pour « {{request_title}} » sur {{site_name}} est désormais : {{status_label}}.

{{admin_note}}`,
      ctaLabel: 'Voir sur {{site_name}}',
      ...DEFAULT_EMAIL_COLORS,
      useCustomHtml: false,
      customHtml: '',
      enabled: true,
      variables: [
        'username',
        'email',
        'request_title',
        'media_type',
        'status_label',
        'admin_note',
        'action_url',
        'site_name',
      ],
      updatedAt: now,
    },
    report_status: {
      key: 'report_status',
      label: 'Statut signalement lecteur',
      description: 'Envoyé au membre lors du suivi ou de la résolution d’un signalement de lien/lecteur cassé.',
      subject: 'Signalement « {{item_title}} » : {{status_label}} — {{site_name}}',
      heading: 'Suivi de votre signalement',
      body: `Bonjour {{username}},

Votre signalement concernant « {{item_title}} » (Motif : {{reason}}) sur {{site_name}} a maintenant le statut : {{status_label}}.

{{admin_note}}`,
      ctaLabel: 'Accéder à la fiche',
      ...DEFAULT_EMAIL_COLORS,
      useCustomHtml: false,
      customHtml: '',
      enabled: true,
      variables: [
        'username',
        'email',
        'item_title',
        'reason',
        'status_label',
        'admin_note',
        'action_url',
        'site_name',
      ],
      updatedAt: now,
    },
  };
}

function loadTemplates(): Record<EmailTemplateKey, EmailTemplateConfig> {
  const defaults = buildDefaultTemplates();
  let migrated = false;
  const parsed = readModuleSnapshot<
    Partial<Record<EmailTemplateKey, Partial<EmailTemplateConfig>>>
  >('mail_templates', TEMPLATES_FILE);
  if (parsed) {
    for (const key of EMAIL_TEMPLATE_KEYS) {
      const custom = parsed?.[key];
      if (!custom) continue;

      if (key === 'password_reset' && typeof custom.body === 'string' && !custom.body.includes('{{code}}') && (custom.ctaLabel === 'Choisir un nouveau mot de passe' || custom.body.includes('Cliquez sur le bouton'))) {
        migrated = true;
        continue;
      }
      if (key === 'email_change' && typeof custom.body === 'string' && !custom.body.includes('{{code}}') && custom.ctaLabel === 'Ouvrir mon profil') {
        migrated = true;
        continue;
      }

      defaults[key] = {
        ...defaults[key],
        subject: typeof custom.subject === 'string' && custom.subject.trim() ? custom.subject : defaults[key].subject,
        heading: typeof custom.heading === 'string' && custom.heading.trim() ? custom.heading : defaults[key].heading,
        body: typeof custom.body === 'string' && custom.body.trim() ? custom.body : defaults[key].body,
        ctaLabel: typeof custom.ctaLabel === 'string' ? custom.ctaLabel : defaults[key].ctaLabel,
        bgColor: sanitizeHexColor(custom.bgColor, defaults[key].bgColor),
        cardBgColor: sanitizeHexColor(custom.cardBgColor, defaults[key].cardBgColor),
        textColor: sanitizeHexColor(custom.textColor, defaults[key].textColor),
        accentColor: sanitizeHexColor(custom.accentColor, defaults[key].accentColor),
        useCustomHtml: typeof custom.useCustomHtml === 'boolean' ? custom.useCustomHtml : false,
        customHtml: typeof custom.customHtml === 'string' ? sanitizeEmailHtml(custom.customHtml) : '',
        enabled: typeof custom.enabled === 'boolean' ? custom.enabled : defaults[key].enabled,
        updatedAt: typeof custom.updatedAt === 'string' ? custom.updatedAt : defaults[key].updatedAt,
      };
    }
    if (migrated) saveTemplates(defaults);
  }
  return defaults;
}

function saveTemplates(map: Record<EmailTemplateKey, EmailTemplateConfig>): void {
  writeModuleSnapshot('mail_templates', map);
}

let emailTemplates: Record<EmailTemplateKey, EmailTemplateConfig> = loadTemplates();

export function listEmailTemplates(): EmailTemplateConfig[] {
  return EMAIL_TEMPLATE_KEYS.map((k) => emailTemplates[k]);
}

export function getEmailTemplate(key: EmailTemplateKey): EmailTemplateConfig {
  return emailTemplates[key];
}

export function updateEmailTemplate(
  key: EmailTemplateKey,
  patch: Partial<
    Pick<
      EmailTemplateConfig,
      | 'subject'
      | 'heading'
      | 'body'
      | 'ctaLabel'
      | 'bgColor'
      | 'cardBgColor'
      | 'textColor'
      | 'accentColor'
      | 'useCustomHtml'
      | 'customHtml'
      | 'enabled'
    >
  >
): EmailTemplateConfig | null {
  const current = emailTemplates[key];
  if (!current) return null;
  const updated: EmailTemplateConfig = {
    ...current,
    subject:
      typeof patch.subject === 'string' && patch.subject.trim()
        ? patch.subject.trim().slice(0, 180)
        : current.subject,
    heading:
      typeof patch.heading === 'string' && patch.heading.trim()
        ? patch.heading.trim().slice(0, 180)
        : current.heading,
    body:
      typeof patch.body === 'string' && patch.body.trim()
        ? patch.body.trim().slice(0, 4000)
        : current.body,
    ctaLabel:
      typeof patch.ctaLabel === 'string'
        ? patch.ctaLabel.trim().slice(0, 80)
        : current.ctaLabel,
    bgColor: patch.bgColor !== undefined ? sanitizeHexColor(patch.bgColor, current.bgColor) : current.bgColor,
    cardBgColor:
      patch.cardBgColor !== undefined ? sanitizeHexColor(patch.cardBgColor, current.cardBgColor) : current.cardBgColor,
    textColor:
      patch.textColor !== undefined ? sanitizeHexColor(patch.textColor, current.textColor) : current.textColor,
    accentColor:
      patch.accentColor !== undefined ? sanitizeHexColor(patch.accentColor, current.accentColor) : current.accentColor,
    useCustomHtml:
      typeof patch.useCustomHtml === 'boolean' ? patch.useCustomHtml : current.useCustomHtml,
    customHtml:
      typeof patch.customHtml === 'string' ? sanitizeEmailHtml(patch.customHtml) : current.customHtml,
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    updatedAt: new Date().toISOString(),
  };
  emailTemplates[key] = updated;
  saveTemplates(emailTemplates);
  return updated;
}

export function resetEmailTemplate(key: EmailTemplateKey): EmailTemplateConfig | null {
  const defaults = buildDefaultTemplates();
  if (!defaults[key]) return null;
  emailTemplates[key] = defaults[key];
  saveTemplates(emailTemplates);
  return emailTemplates[key];
}

// ───────────────────────────────────────────────────────────────────────────
// MAIL SEND LOGS
// ───────────────────────────────────────────────────────────────────────────
function loadMailLogs(): MailLogEntry[] {
  const parsed = readModuleSnapshot<MailLogEntry[]>('mail_logs', LOGS_FILE);
  return Array.isArray(parsed) ? parsed : [];
}

function saveMailLogs(logs: MailLogEntry[]): void {
  writeModuleSnapshot('mail_logs', logs);
}

let mailLogs: MailLogEntry[] = loadMailLogs();

function recordMailLog(entry: Omit<MailLogEntry, 'id' | 'createdAt'>): MailLogEntry {
  const record: MailLogEntry = {
    id: `mlog_${crypto.randomBytes(6).toString('hex')}`,
    createdAt: new Date().toISOString(),
    ...entry,
  };
  mailLogs.unshift(record);
  if (mailLogs.length > 500) {
    mailLogs = mailLogs.slice(0, 500);
  }
  saveMailLogs(mailLogs);
  return record;
}

export function listMailLogs(filters?: { status?: string; q?: string }): MailLogEntry[] {
  const q = (filters?.q || '').trim().toLowerCase();
  const st = filters?.status || 'all';
  return mailLogs.filter((log) => {
    if (st === 'sent' && log.status !== 'sent') return false;
    if (st === 'failed' && log.status !== 'failed') return false;
    if (q) {
      const hay = `${log.to} ${log.subject} ${log.provider} ${log.templateKey} ${log.error || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function clearMailLogs(): void {
  mailLogs = [];
  saveMailLogs(mailLogs);
}

// ───────────────────────────────────────────────────────────────────────────
// SMTP / RESEND / BREVO CONFIG & SENDING
// ───────────────────────────────────────────────────────────────────────────
function maskSecret(val: string): string {
  const s = val.trim();
  if (!s) return '';
  if (s.length <= 6) return '••••••';
  return `${s.slice(0, 3)}••••••${s.slice(-3)}`;
}

function extractBareEmail(raw: string): string {
  const s = String(raw ?? '').replace(/[\r\n\0]/g, '').trim();
  const angleMatch = s.match(/<([^<>\s]+@[^<>\s]+)>/);
  return (angleMatch ? angleMatch[1] : s).trim();
}

function resolveSenderEmail(): string {
  const explicit = extractBareEmail(mailConfig.fromEmail);
  if (explicit) return explicit;
  if (mailConfig.provider === 'smtp' && mailConfig.user.includes('@')) {
    return extractBareEmail(mailConfig.user);
  }
  return '';
}

const BREVO_CHECK_TTL_MS = 60_000;
const brevoValidationCache = new Map<
  string,
  { checkedAt: number; result: BrevoVerificationResult & { sendersChecked: boolean } }
>();

export function clearBrevoValidationCacheForTest(): void {
  brevoValidationCache.clear();
}

function isBrevoSenderAuthorized(
  fromEmail: string,
  activeSenders: BrevoSenderInfo[],
  authenticatedDomains: string[]
): boolean {
  const lower = extractBareEmail(fromEmail).toLowerCase();
  if (!lower || !lower.includes('@')) return false;
  if (activeSenders.some((s) => s.active && s.email.toLowerCase() === lower)) {
    return true;
  }
  const domain = lower.split('@')[1] || '';
  if (!domain) return false;
  return authenticatedDomains.some((d) => domain === d || domain.endsWith(`.${d}`));
}

async function inspectBrevoAccountAndSenders(params: {
  apiKey: string;
  fromEmail: string;
  bypassCache?: boolean;
}): Promise<BrevoVerificationResult & { sendersChecked: boolean }> {
  const apiKey = params.apiKey.trim();
  const fromEmail = extractBareEmail(params.fromEmail);
  if (!apiKey) {
    return {
      ok: false,
      keyValid: false,
      senderValid: false,
      fromEmail,
      accountEmail: null,
      activeSenders: [],
      authenticatedDomains: [],
      sendersChecked: false,
      message: 'Clé API Brevo manquante.',
      error: 'Clé API Brevo manquante.',
    };
  }
  if (apiKey.startsWith('xsmtpsib-')) {
    const msg =
      'Vous avez saisi une clé SMTP Brevo (xsmtpsib-…). Pour Brevo API v3, utilisez une clé API v3 (xkeysib-…), ou utilisez cette clé dans « SMTP classique » avec smtp-relay.brevo.com (port 587).';
    return {
      ok: false,
      keyValid: false,
      senderValid: false,
      fromEmail,
      accountEmail: null,
      activeSenders: [],
      authenticatedDomains: [],
      sendersChecked: false,
      message: msg,
      error: msg,
    };
  }

  const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
  const cacheKey = `${keyHash}:${fromEmail.toLowerCase()}`;
  const now = Date.now();
  if (!params.bypassCache) {
    const cached = brevoValidationCache.get(cacheKey);
    if (cached && now - cached.checkedAt < BREVO_CHECK_TTL_MS && cached.result.senderValid) {
      return cached.result;
    }
  }

  const headers = {
    'api-key': apiKey,
    Accept: 'application/json',
  };

  let sendersRes: Response;
  let domainsRes: Response | null = null;
  let accountRes: Response | null = null;

  try {
    [sendersRes, domainsRes, accountRes] = await Promise.all([
      fetch('https://api.brevo.com/v3/senders', { headers, signal: AbortSignal.timeout(8_000) }),
      fetch('https://api.brevo.com/v3/senders/domains', { headers, signal: AbortSignal.timeout(8_000) }).catch(() => null),
      fetch('https://api.brevo.com/v3/account', { headers, signal: AbortSignal.timeout(8_000) }).catch(() => null),
    ]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erreur réseau vers Brevo';
    return {
      ok: false,
      keyValid: false,
      senderValid: false,
      fromEmail,
      accountEmail: null,
      activeSenders: [],
      authenticatedDomains: [],
      sendersChecked: false,
      message: `Impossible de contacter api.brevo.com : ${msg}`,
      error: `Impossible de contacter api.brevo.com : ${msg}`,
    };
  }

  if (sendersRes.status === 401 || sendersRes.status === 403) {
    const errText = await sendersRes.text().catch(() => '');
    const hint =
      sendersRes.status === 403
        ? 'Clé API Brevo refusée (HTTP 403). Vérifiez la clé et « Sécurité → IP autorisées » dans votre compte Brevo.'
        : 'Clé API Brevo invalide ou révoquée (HTTP 401).';
    return {
      ok: false,
      keyValid: false,
      senderValid: false,
      fromEmail,
      accountEmail: null,
      activeSenders: [],
      authenticatedDomains: [],
      sendersChecked: true,
      message: hint,
      error: errText ? `${hint} (${errText.slice(0, 120)})` : hint,
    };
  }

  let accountEmail: string | null = null;
  if (accountRes?.ok) {
    try {
      const accJson = (await accountRes.json()) as { email?: string };
      if (typeof accJson.email === 'string' && accJson.email.includes('@')) {
        accountEmail = accJson.email.trim();
      }
    } catch {
      // Ignore optional account parse error
    }
  }

  type BrevoSendersPayload = { senders?: Array<{ email?: string; name?: string; active?: boolean }> };
  type BrevoDomainsPayload = {
    domains?: Array<{ domain_name?: string; domain?: string; authenticated?: boolean; verified?: boolean }>;
  };

  let sendersJson: BrevoSendersPayload | null = null;
  if (sendersRes.ok) {
    try {
      sendersJson = (await sendersRes.json()) as BrevoSendersPayload;
    } catch {
      sendersJson = null;
    }
  }

  let domainsJson: BrevoDomainsPayload | null = null;
  if (domainsRes?.ok) {
    try {
      domainsJson = (await domainsRes.json()) as BrevoDomainsPayload;
    } catch {
      domainsJson = null;
    }
  }

  const hasSendersArray = Array.isArray(sendersJson?.senders);
  if (!hasSendersArray) {
    return {
      ok: sendersRes.ok,
      keyValid: sendersRes.ok,
      senderValid: true,
      fromEmail,
      accountEmail,
      activeSenders: [],
      authenticatedDomains: [],
      sendersChecked: false,
      message: sendersRes.ok
        ? 'Clé Brevo accessible.'
        : `Vérification Brevo indisponible (HTTP ${sendersRes.status}).`,
      ...(sendersRes.ok ? {} : { error: `Vérification Brevo indisponible (HTTP ${sendersRes.status}).` }),
    };
  }

  const activeSenders: BrevoSenderInfo[] = (sendersJson?.senders ?? [])
    .filter((s) => typeof s.email === 'string' && s.email.includes('@'))
    .map((s) => ({
      email: String(s.email).trim(),
      name: String(s.name || '').trim(),
      active: s.active !== false,
    }));

  const authenticatedDomains: string[] = (domainsJson?.domains ?? [])
    .filter((d) => d.authenticated === true || d.verified === true)
    .map((d) => String(d.domain_name || d.domain || '').trim().toLowerCase())
    .filter(Boolean);

  const onlyActiveEmails = activeSenders.filter((s) => s.active).map((s) => s.email);

  if (!fromEmail || !fromEmail.includes('@')) {
    const msg =
      onlyActiveEmails.length > 0
        ? `Renseignez un email d’expéditeur. Expéditeur(s) déjà validé(s) sur Brevo : ${onlyActiveEmails.join(', ')}.`
        : 'Renseignez un email d’expéditeur validé dans Brevo.';
    return {
      ok: false,
      keyValid: true,
      senderValid: false,
      fromEmail,
      accountEmail,
      activeSenders,
      authenticatedDomains,
      sendersChecked: true,
      message: msg,
      error: msg,
    };
  }

  const senderValid = isBrevoSenderAuthorized(fromEmail, activeSenders, authenticatedDomains);
  if (!senderValid) {
    const domainPart = fromEmail.split('@')[1] || '';
    const activeHint =
      onlyActiveEmails.length > 0
        ? ` Expéditeur(s) déjà validé(s) dans votre compte Brevo : ${onlyActiveEmails.join(', ')}.`
        : ' Aucun expéditeur individuel n’est encore validé dans votre compte Brevo.';
    const msg = `L’expéditeur « ${fromEmail} » n’est pas validé dans Brevo (Brevo accepte la requête en HTTP 201 puis rejette l’email en arrière-plan). Validez « ${fromEmail} » dans Brevo → Expéditeurs, domaines et IP (ou authentifiez le domaine « ${domainPart} »).${activeHint}`;
    return {
      ok: false,
      keyValid: true,
      senderValid: false,
      fromEmail,
      accountEmail,
      activeSenders,
      authenticatedDomains,
      sendersChecked: true,
      message: msg,
      error: msg,
    };
  }

  const okResult: BrevoVerificationResult & { sendersChecked: boolean } = {
    ok: true,
    keyValid: true,
    senderValid: true,
    fromEmail,
    accountEmail,
    activeSenders,
    authenticatedDomains,
    sendersChecked: true,
    message: `Clé Brevo valide et expéditeur « ${fromEmail} » autorisé.`,
  };
  brevoValidationCache.set(cacheKey, { checkedAt: now, result: okResult });
  return okResult;
}

export async function verifyBrevoConfiguration(override?: {
  apiKey?: string;
  fromEmail?: string;
}): Promise<BrevoVerificationResult> {
  const apiKey = (override?.apiKey ?? mailConfig.brevoApiKey).trim();
  const fromEmail = extractBareEmail(override?.fromEmail ?? resolveSenderEmail());
  const full = await inspectBrevoAccountAndSenders({ apiKey, fromEmail, bypassCache: true });
  const { sendersChecked: _ignored, ...publicResult } = full;
  return publicResult;
}

export function isSmtpReady(): boolean {
  if (!mailConfig.enabled) return false;
  const sender = resolveSenderEmail();
  if (!sender || !sender.includes('@')) return false;
  if (mailConfig.provider === 'resend') {
    return Boolean(mailConfig.resendApiKey.trim());
  }
  if (mailConfig.provider === 'brevo') {
    return Boolean(mailConfig.brevoApiKey.trim());
  }
  return Boolean(mailConfig.host.trim());
}

export function shouldRequireSignupConfirmation(): boolean {
  return isSmtpReady() && Boolean(mailConfig.requireSignupConfirmation);
}

export function getStatusEmailNotificationsConfig(): StatusEmailNotificationsConfig {
  return normalizeStatusNotifications(
    mailConfig.statusNotifications,
    cloneDefaultStatusNotifications()
  );
}

export function getAdminSmtpStatus(): AdminSmtpStatus {
  return {
    provider: mailConfig.provider,
    enabled: mailConfig.enabled,
    host: mailConfig.host,
    port: mailConfig.port,
    secure: mailConfig.secure,
    user: mailConfig.user,
    passConfigured: Boolean(mailConfig.pass),
    passMask: maskSecret(mailConfig.pass),
    resendApiKeyConfigured: Boolean(mailConfig.resendApiKey),
    resendApiKeyMask: maskSecret(mailConfig.resendApiKey),
    brevoApiKeyConfigured: Boolean(mailConfig.brevoApiKey),
    brevoApiKeyMask: maskSecret(mailConfig.brevoApiKey),
    fromName: mailConfig.fromName || 'StreamWall',
    fromEmail: mailConfig.fromEmail,
    requireSignupConfirmation: mailConfig.requireSignupConfirmation,
    statusNotifications: getStatusEmailNotificationsConfig(),
  };
}

export function updateAdminSmtpConfig(patch: Partial<AdminSmtpSettings>): AdminSmtpStatus {
  if (patch.provider !== undefined) {
    mailConfig.provider = normalizeProvider(patch.provider, mailConfig.provider);
  }
  if (typeof patch.enabled === 'boolean') {
    mailConfig.enabled = patch.enabled;
  }
  if (typeof patch.host === 'string') {
    mailConfig.host = patch.host.trim().slice(0, 200);
  }
  if (patch.port !== undefined) {
    const p = Number(patch.port);
    if (Number.isFinite(p) && p >= 1 && p <= 65535) {
      mailConfig.port = Math.round(p);
      if (mailConfig.port === 465) mailConfig.secure = true;
      else if (mailConfig.port === 587 || mailConfig.port === 25 || mailConfig.port === 2525) {
        mailConfig.secure = false;
      }
    }
  }
  if (typeof patch.secure === 'boolean') {
    if (mailConfig.port === 465) mailConfig.secure = true;
    else if (mailConfig.port === 587) mailConfig.secure = false;
    else mailConfig.secure = patch.secure;
  }
  if (typeof patch.user === 'string') {
    mailConfig.user = patch.user.trim().slice(0, 200);
  }
  if (patch.clearPass) {
    mailConfig.pass = '';
  } else if (typeof patch.pass === 'string' && patch.pass.trim()) {
    mailConfig.pass = patch.pass.trim().slice(0, 256);
  }
  if (patch.clearResendApiKey) {
    mailConfig.resendApiKey = '';
  } else if (typeof patch.resendApiKey === 'string' && patch.resendApiKey.trim()) {
    mailConfig.resendApiKey = patch.resendApiKey.trim().slice(0, 256);
  }
  if (patch.clearBrevoApiKey) {
    mailConfig.brevoApiKey = '';
  } else if (typeof patch.brevoApiKey === 'string' && patch.brevoApiKey.trim()) {
    mailConfig.brevoApiKey = patch.brevoApiKey.trim().slice(0, 256);
  }
  if (typeof patch.fromName === 'string') {
    mailConfig.fromName = patch.fromName.trim().slice(0, 80) || 'StreamWall';
  }
  if (typeof patch.fromEmail === 'string') {
    mailConfig.fromEmail = patch.fromEmail.trim().slice(0, 200);
  }
  if (typeof patch.requireSignupConfirmation === 'boolean') {
    mailConfig.requireSignupConfirmation = patch.requireSignupConfirmation;
  }
  if (patch.statusNotifications !== undefined) {
    mailConfig.statusNotifications = normalizeStatusNotifications(
      patch.statusNotifications,
      mailConfig.statusNotifications
    );
  }

  saveMailConfig(mailConfig);
  brevoValidationCache.clear();
  return getAdminSmtpStatus();
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromAddr: string;
  senderName: string;
}): Promise<{ ok: boolean; error?: string; messageId?: string | null }> {
  const apiKey = mailConfig.resendApiKey.trim();
  if (!apiKey || !params.fromAddr) {
    return { ok: false, error: 'Clé API Resend ou email d’expéditeur manquant.' };
  }
  const cleanName = params.senderName.replace(/[<>"]/g, '');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `${cleanName} <${params.fromAddr}>`,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text || params.subject,
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const rawText = await res.text().catch(() => '');
  let json: { id?: string; message?: string; error?: string } = {};
  try {
    json = JSON.parse(rawText) as typeof json;
  } catch {
    // Non-JSON response
  }
  if (!res.ok) {
    return {
      ok: false,
      error: json.message || json.error || rawText.slice(0, 240) || `Resend HTTP ${res.status}`,
    };
  }
  return { ok: true, messageId: json.id ?? null };
}

async function sendViaBrevo(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromAddr: string;
  senderName: string;
  isTest?: boolean;
}): Promise<{ ok: boolean; error?: string; messageId?: string | null }> {
  const apiKey = mailConfig.brevoApiKey.trim();
  const fromEmail = extractBareEmail(params.fromAddr);
  if (!apiKey || !fromEmail) {
    return { ok: false, error: 'Clé API Brevo ou email d’expéditeur manquant.' };
  }
  if (apiKey.startsWith('xsmtpsib-')) {
    return {
      ok: false,
      error:
        'Vous avez saisi une clé SMTP Brevo (xsmtpsib-…). Pour Brevo API v3, utilisez une clé API v3 (xkeysib-…), ou utilisez cette clé dans « SMTP classique » avec smtp-relay.brevo.com (port 587).',
    };
  }

  const preflight = await inspectBrevoAccountAndSenders({
    apiKey,
    fromEmail,
    bypassCache: Boolean(params.isTest),
  });
  if (preflight.sendersChecked && (!preflight.keyValid || !preflight.senderValid)) {
    return {
      ok: false,
      error: preflight.error || preflight.message,
    };
  }

  const cleanSenderName =
    (params.senderName || 'StreamWall').replace(/[\r\n<>"]/g, '').trim() || 'StreamWall';

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { name: cleanSenderName, email: fromEmail },
      to: [{ email: extractBareEmail(params.to) || params.to.trim() }],
      subject: params.subject,
      htmlContent: params.html,
      textContent: params.text || params.subject,
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const rawText = await res.text().catch(() => '');
  let json: { messageId?: string; message?: string; code?: string } = {};
  try {
    json = JSON.parse(rawText) as typeof json;
  } catch {
    // Non-JSON response
  }
  if (!res.ok) {
    const msg = [json.code, json.message].filter(Boolean).join(' : ') || rawText.slice(0, 240);
    return {
      ok: false,
      error: msg || `Brevo HTTP ${res.status}`,
    };
  }

  const messageId = json.messageId ?? null;
  if (params.isTest && messageId) {
    try {
      const delayMs = process.env.NODE_ENV === 'test' || process.env.TAPENAKA_SILENT_LOGS === '1' ? 10 : 1_200;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      const evRes = await fetch(
        `https://api.brevo.com/v3/smtp/statistics/events?messageId=${encodeURIComponent(messageId)}&limit=5`,
        {
          headers: { 'api-key': apiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(4_000),
        }
      );
      if (evRes.ok) {
        const evJson = (await evRes.json()) as {
          events?: Array<{ event?: string; reason?: string }>;
        };
        const rejected = (evJson.events ?? []).find((ev) =>
          ['error', 'blocked', 'hard_bounce', 'invalid'].includes(String(ev.event || '').toLowerCase())
        );
        if (rejected) {
          return {
            ok: false,
            messageId,
            error: rejected.reason
              ? `Rejeté par Brevo : ${rejected.reason}`
              : `Rejeté par Brevo (${rejected.event})`,
          };
        }
      }
    } catch {
      // Best-effort event verification only
    }
  }

  return { ok: true, messageId };
}

async function sendViaSmtp(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromAddr: string;
  senderName: string;
}): Promise<{ ok: boolean; error?: string; messageId?: string | null }> {
  if (!mailConfig.host.trim()) {
    return { ok: false, error: 'Serveur SMTP (host) manquant.' };
  }
  if (!params.fromAddr || !params.fromAddr.includes('@')) {
    return { ok: false, error: 'Adresse email d’expéditeur invalide ou manquante.' };
  }

  const port = mailConfig.port || 587;
  const useSecure = port === 465 ? true : port === 587 || port === 25 || port === 2525 ? false : mailConfig.secure;

  const transporter = nodemailer.createTransport({
    host: mailConfig.host.trim(),
    port,
    secure: useSecure,
    requireTLS: !useSecure && port === 587,
    ...(mailConfig.user
      ? {
          auth: {
            user: mailConfig.user.trim(),
            pass: mailConfig.pass,
          },
        }
      : {}),
    tls: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: false,
    },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 15_000,
  });

  const cleanName = params.senderName.replace(/"/g, '');
  const info = await transporter.sendMail({
    from: `"${cleanName}" <${params.fromAddr}>`,
    to: params.to,
    subject: params.subject,
    text: params.text || params.subject,
    html: params.html,
  });

  return { ok: true, messageId: info.messageId ?? null };
}

export async function sendMail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  templateKey?: EmailTemplateKey | 'test' | 'custom';
}): Promise<{ ok: boolean; error?: string }> {
  const started = Date.now();
  const templateKey = params.templateKey ?? 'custom';
  const fromAddr = resolveSenderEmail();
  const senderName = mailConfig.fromName || (await getActiveSiteName());

  if (!isSmtpReady()) {
    const errMsg = !mailConfig.enabled
      ? 'L’envoi d’emails est désactivé dans la configuration.'
      : !fromAddr || !fromAddr.includes('@')
        ? 'Adresse email d’expéditeur manquante ou invalide.'
        : 'Service email (SMTP / Resend / Brevo) incomplet dans l’administration.';

    if (mailConfig.enabled || templateKey === 'test') {
      recordMailLog({
        to: params.to,
        from: fromAddr || 'non configuré',
        provider: mailConfig.provider,
        templateKey,
        subject: params.subject,
        status: 'failed',
        error: errMsg,
        providerMessageId: null,
        latencyMs: Date.now() - started,
      });
    }
    return { ok: false, error: errMsg };
  }

  let outcome: { ok: boolean; error?: string; messageId?: string | null };
  try {
    if (mailConfig.provider === 'resend') {
      outcome = await sendViaResend({ ...params, fromAddr, senderName });
    } else if (mailConfig.provider === 'brevo') {
      outcome = await sendViaBrevo({
        ...params,
        fromAddr,
        senderName,
        isTest: templateKey === 'test',
      });
    } else {
      outcome = await sendViaSmtp({ ...params, fromAddr, senderName });
    }
  } catch (err) {
    const e = err as Error & { code?: string; responseCode?: number; response?: string };
    const extra = [e.code, e.responseCode ? `SMTP ${e.responseCode}` : '', e.response]
      .filter(Boolean)
      .join(' · ');
    outcome = {
      ok: false,
      error: extra ? `${e.message} (${extra})` : e.message || 'Erreur lors de l’envoi de l’email.',
    };
  }

  recordMailLog({
    to: params.to,
    from: fromAddr,
    provider: mailConfig.provider,
    templateKey,
    subject: params.subject,
    status: outcome.ok ? 'sent' : 'failed',
    error: outcome.ok ? null : outcome.error || 'Erreur inconnue',
    providerMessageId: outcome.messageId ?? null,
    latencyMs: Date.now() - started,
  });

  return { ok: outcome.ok, error: outcome.error };
}

// ───────────────────────────────────────────────────────────────────────────
// TEMPLATE RENDERING & TRANSACTIONAL HELPERS
// ───────────────────────────────────────────────────────────────────────────
function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function interpolateTemplate(
  raw: string,
  vars: Record<string, string>,
  options?: { htmlEscapeValues?: boolean }
): string {
  return raw.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    const val = vars[key] ?? '';
    return options?.htmlEscapeValues ? escapeHtml(val) : val;
  });
}

function formatBodyParagraphs(interpolatedText: string, textColor = DEFAULT_EMAIL_COLORS.textColor): string {
  const safeTextColor = sanitizeHexColor(textColor, DEFAULT_EMAIL_COLORS.textColor);
  const blocks = interpolatedText
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  return blocks
    .map(
      (b) =>
        `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:${safeTextColor};">${escapeHtml(b).replace(/\n/g, '<br/>')}</p>`
    )
    .join('');
}

interface EmailThemeColors {
  bgColor?: string;
  cardBgColor?: string;
  textColor?: string;
  accentColor?: string;
}

function wrapEmailHtml(
  siteName: string,
  title: string,
  bodyHtml: string,
  colors?: EmailThemeColors
): string {
  const safeSite = escapeHtml(siteName || 'StreamWall');
  const bgColor = sanitizeHexColor(colors?.bgColor, DEFAULT_EMAIL_COLORS.bgColor);
  const cardBgColor = sanitizeHexColor(colors?.cardBgColor, DEFAULT_EMAIL_COLORS.cardBgColor);
  const textColor = sanitizeHexColor(colors?.textColor, DEFAULT_EMAIL_COLORS.textColor);
  return `<!doctype html>
<html lang="fr">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px;background:${bgColor};color:${textColor};font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;">
  <div style="max-width:540px;margin:0 auto;background:${cardBgColor};border:1px solid #283044;border-radius:12px;padding:28px;color:${textColor};">
    <p style="margin:0 0 18px;font-size:20px;font-weight:700;color:${textColor};">${safeSite}</p>
    <h1 style="margin:0 0 14px;font-size:18px;color:${textColor};">${escapeHtml(title)}</h1>
    ${bodyHtml}
    <hr style="border:none;border-top:1px solid #283044;margin:24px 0 16px;" />
    <p style="margin:0;font-size:12px;opacity:0.75;color:${textColor};">Cet email a été envoyé automatiquement par ${safeSite}.</p>
  </div>
</body>
</html>`;
}

async function renderTemplateContent(
  key: EmailTemplateKey,
  vars: Record<string, string>,
  ctaUrl?: string,
  extraFooterHtml?: string
): Promise<{ enabled: boolean; subject: string; html: string; text: string }> {
  const tpl = getEmailTemplate(key);
  const siteName = vars.site_name || (await getActiveSiteName());
  const allVars: Record<string, string> = {
    ...vars,
    site_name: siteName,
  };

  const subject = interpolateTemplate(tpl.subject, allVars);
  const heading = interpolateTemplate(tpl.heading, allVars);
  const bodyPlain = interpolateTemplate(tpl.body, allVars);
  const ctaLabel = interpolateTemplate(tpl.ctaLabel, allVars);

  const bgColor = sanitizeHexColor(tpl.bgColor, DEFAULT_EMAIL_COLORS.bgColor);
  const cardBgColor = sanitizeHexColor(tpl.cardBgColor, DEFAULT_EMAIL_COLORS.cardBgColor);
  const textColor = sanitizeHexColor(tpl.textColor, DEFAULT_EMAIL_COLORS.textColor);
  const accentColor = sanitizeHexColor(tpl.accentColor, DEFAULT_EMAIL_COLORS.accentColor);

  let text = `${heading}\n\n${bodyPlain}`;
  if (ctaUrl && ctaLabel) {
    text += `\n\n${ctaLabel} : ${ctaUrl}`;
  }

  if (tpl.useCustomHtml && tpl.customHtml.trim()) {
    const customVars: Record<string, string> = {
      ...allVars,
      heading,
      cta_label: ctaLabel,
      cta_url: ctaUrl || allVars.app_url || allVars.renew_url || '',
    };
    const cleanedSource = sanitizeEmailHtml(tpl.customHtml);
    let customRendered = sanitizeEmailHtml(
      interpolateTemplate(cleanedSource, customVars, { htmlEscapeValues: true })
    );
    if (extraFooterHtml && !tpl.customHtml.includes('{{code}}')) {
      customRendered += extraFooterHtml;
    }
    const html = /<html[\s>]/i.test(customRendered)
      ? customRendered
      : `<!doctype html><html lang="fr"><head><meta charset="utf-8" /></head><body style="margin:0;padding:24px;background:${bgColor};color:${textColor};font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;"><div style="max-width:560px;margin:0 auto;background:${cardBgColor};border:1px solid #283044;border-radius:12px;padding:28px;color:${textColor};">${customRendered}</div></body></html>`;
    return {
      enabled: tpl.enabled,
      subject,
      html,
      text,
    };
  }

  let bodyHtml = formatBodyParagraphs(bodyPlain, textColor);

  if (ctaUrl && ctaLabel) {
    const safeUrl = escapeHtml(ctaUrl);
    bodyHtml += `<p style="margin:22px 0;">
      <a href="${safeUrl}" style="display:inline-block;background:${accentColor};color:#0f172a;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:8px;">${escapeHtml(ctaLabel)}</a>
    </p>`;
  }

  if (extraFooterHtml) {
    bodyHtml += extraFooterHtml;
  }

  return {
    enabled: tpl.enabled,
    subject,
    html: wrapEmailHtml(siteName, heading, bodyHtml, {
      bgColor,
      cardBgColor,
      textColor,
      accentColor,
    }),
    text,
  };
}

function buildCodeBoxHtml(code: string, accentColor = DEFAULT_EMAIL_COLORS.accentColor): string {
  const safeAccent = sanitizeHexColor(accentColor, DEFAULT_EMAIL_COLORS.accentColor);
  return `<div style="margin:20px 0;padding:18px;border-radius:10px;background:#090b10;border:1px solid #374151;text-align:center;">
        <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#9ca3af;margin-bottom:8px;">Code de vérification</div>
        <div style="font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:10px;color:${safeAccent};">${escapeHtml(code)}</div>
        <div style="font-size:11px;color:#9ca3af;margin-top:8px;">Valable pendant 15 minutes</div>
      </div>`;
}

async function sendCodeVerificationEmail(params: {
  templateKey: EmailTemplateKey;
  to: string;
  code: string;
  vars: Record<string, string>;
}): Promise<{ ok: boolean; error?: string }> {
  const code = String(params.code).trim();
  const tpl = getEmailTemplate(params.templateKey);
  const extraHtml =
    !tpl.body.includes('{{code}}') && !(tpl.useCustomHtml && tpl.customHtml.includes('{{code}}'))
      ? buildCodeBoxHtml(code, tpl.accentColor)
      : undefined;
  const rendered = await renderTemplateContent(
    params.templateKey,
    {
      ...params.vars,
      code,
      email: params.to,
    },
    undefined,
    extraHtml
  );
  if (!rendered.enabled) return { ok: true };
  const textWithCode = rendered.text.includes(code)
    ? rendered.text
    : `${rendered.text}\n\nCode de vérification : ${code} (valable 15 minutes)`;
  return sendMail({
    to: params.to,
    subject: rendered.subject,
    text: textWithCode,
    html: rendered.html,
    templateKey: params.templateKey,
  });
}

export async function sendSignupVerificationEmail(params: {
  to: string;
  username: string;
  code?: string;
  verifyUrl?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const code = params.code ? String(params.code).trim() : '';
  return sendCodeVerificationEmail({
    templateKey: 'signup_verify',
    to: params.to,
    code,
    vars: {
      username: params.username,
      verify_url: params.verifyUrl || '',
    },
  });
}

export async function sendWelcomeEmail(params: {
  to: string;
  username: string;
  appUrl: string;
}): Promise<{ ok: boolean; error?: string }> {
  const rendered = await renderTemplateContent(
    'signup_welcome',
    {
      username: params.username,
      email: params.to,
      app_url: params.appUrl,
    },
    params.appUrl || undefined
  );
  if (!rendered.enabled) return { ok: true };
  return sendMail({
    to: params.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    templateKey: 'signup_welcome',
  });
}

export async function sendEmailChangeVerificationEmail(params: {
  to: string;
  username: string;
  oldEmail?: string;
  code: string;
}): Promise<{ ok: boolean; error?: string }> {
  return sendCodeVerificationEmail({
    templateKey: 'email_change',
    to: params.to,
    code: params.code,
    vars: {
      username: params.username,
      old_email: params.oldEmail || '',
    },
  });
}

export async function sendPasswordChangeVerificationEmail(params: {
  to: string;
  username: string;
  code: string;
}): Promise<{ ok: boolean; error?: string }> {
  return sendCodeVerificationEmail({
    templateKey: 'password_change',
    to: params.to,
    code: params.code,
    vars: {
      username: params.username,
    },
  });
}

export async function sendSubscriptionActivatedEmail(params: {
  to: string;
  username: string;
  planName: string;
  expiresAt: string | null;
  appUrl?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const expiresLabel = params.expiresAt
    ? `jusqu’au ${new Date(params.expiresAt).toLocaleDateString('fr-FR')}`
    : 'Durée illimitée';
  const rendered = await renderTemplateContent(
    'subscription_activated',
    {
      username: params.username,
      email: params.to,
      plan_name: params.planName,
      expires_at: expiresLabel,
      app_url: params.appUrl || '',
    },
    params.appUrl || undefined
  );
  if (!rendered.enabled) return { ok: true };
  return sendMail({
    to: params.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    templateKey: 'subscription_activated',
  });
}

export async function sendSubscriptionExpiredEmail(params: {
  to: string;
  username: string;
  planName: string;
  expiredAt: string;
  renewUrl?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const expiredLabel = new Date(params.expiredAt).toLocaleDateString('fr-FR');
  const rendered = await renderTemplateContent(
    'subscription_expired',
    {
      username: params.username,
      email: params.to,
      plan_name: params.planName,
      expired_at: expiredLabel,
      renew_url: params.renewUrl || '',
    },
    params.renewUrl || undefined
  );
  if (!rendered.enabled) return { ok: true };
  return sendMail({
    to: params.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    templateKey: 'subscription_expired',
  });
}

const REQUEST_STATUS_LABELS: Record<ContentRequestStatus, string> = {
  pending: 'En attente',
  in_progress: 'En cours d’ajout',
  added: 'Ajouté au catalogue',
  rejected: 'Non disponible',
};

const REPORT_STATUS_LABELS: Record<BrokenReportStatus, string> = {
  pending: 'En attente',
  resolved: 'Corrigé / Résolu',
  rejected: 'Rejeté / Fermé',
};

export async function sendContentRequestStatusEmail(params: {
  to: string;
  username: string;
  title: string;
  mediaTypeLabel: string;
  status: ContentRequestStatus;
  adminNote?: string;
  actionUrl?: string;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const cfg = getStatusEmailNotificationsConfig();
  if (!cfg.requestsEnabled || !cfg.requestStatuses.includes(params.status)) {
    return { ok: true, skipped: true };
  }
  if (!isSmtpReady()) {
    return { ok: false, skipped: true };
  }
  const to = extractBareEmail(params.to);
  if (!to || !to.includes('@')) {
    return { ok: false, skipped: true };
  }

  const cleanNote = String(params.adminNote ?? '').trim();
  const formattedNote = cleanNote ? `Message de l’équipe : ${cleanNote}` : '';
  const ctaUrl = params.actionUrl?.trim() || undefined;
  const rendered = await renderTemplateContent(
    'request_status',
    {
      username: params.username || 'Membre',
      email: to,
      request_title: params.title,
      media_type: params.mediaTypeLabel || 'Titre',
      status_label: REQUEST_STATUS_LABELS[params.status] || params.status,
      admin_note: formattedNote,
      action_url: ctaUrl || '',
      app_url: ctaUrl || '',
    },
    ctaUrl
  );
  if (!rendered.enabled) return { ok: true, skipped: true };
  return sendMail({
    to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    templateKey: 'request_status',
  });
}

export async function sendBrokenReportStatusEmail(params: {
  to: string;
  username: string;
  itemTitle: string;
  reason: string;
  status: BrokenReportStatus;
  adminNote?: string;
  actionUrl?: string;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const cfg = getStatusEmailNotificationsConfig();
  if (!cfg.reportsEnabled || !cfg.reportStatuses.includes(params.status)) {
    return { ok: true, skipped: true };
  }
  if (!isSmtpReady()) {
    return { ok: false, skipped: true };
  }
  const to = extractBareEmail(params.to);
  if (!to || !to.includes('@')) {
    return { ok: false, skipped: true };
  }

  const cleanNote = String(params.adminNote ?? '').trim();
  const formattedNote = cleanNote ? `Note de résolution : ${cleanNote}` : '';
  const ctaUrl = params.actionUrl?.trim() || undefined;
  const rendered = await renderTemplateContent(
    'report_status',
    {
      username: params.username || 'Membre',
      email: to,
      item_title: params.itemTitle,
      reason: params.reason || 'Lecteur défaillant',
      status_label: REPORT_STATUS_LABELS[params.status] || params.status,
      admin_note: formattedNote,
      action_url: ctaUrl || '',
      app_url: ctaUrl || '',
    },
    ctaUrl
  );
  if (!rendered.enabled) return { ok: true, skipped: true };
  return sendMail({
    to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    templateKey: 'report_status',
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  username?: string;
  code: string;
}): Promise<{ ok: boolean; error?: string }> {
  return sendCodeVerificationEmail({
    templateKey: 'password_reset',
    to: params.to,
    code: params.code,
    vars: {
      username: params.username || params.to.split('@')[0] || 'Membre',
    },
  });
}

export async function sendTemplateTestEmail(params: {
  to: string;
  templateKey: EmailTemplateKey;
  appUrl?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const baseUrl = (params.appUrl || 'https://exemple.com').replace(/\/+$/, '');
  const codeTemplates: EmailTemplateKey[] = [
    'signup_verify',
    'email_change',
    'password_change',
    'password_reset',
  ];
  const sampleCode = '482915';
  const sampleVars: Record<string, string> = {
    code: sampleCode,
    username: 'TestMembre',
    email: params.to,
    old_email: 'ancien@exemple.com',
    app_url: baseUrl,
    plan_name: 'Pro Mensuel',
    expires_at: `jusqu’au ${new Date(Date.now() + 30 * 86_400_000).toLocaleDateString('fr-FR')}`,
    expired_at: new Date().toLocaleDateString('fr-FR'),
    renew_url: `${baseUrl}/abonnement`,
    request_title: 'Dune : Deuxième Partie',
    media_type: 'Film',
    status_label: params.templateKey === 'report_status' ? 'Corrigé / Résolu' : 'Ajouté au catalogue',
    admin_note:
      params.templateKey === 'report_status'
        ? 'Note de résolution : Nouveau lecteur HD mis en ligne.'
        : 'Message de l’équipe : Disponible dès maintenant en VF et VOSTFR.',
    item_title: 'The Last of Us (S1·É3)',
    reason: 'Lien mort / Lecture impossible',
    action_url: `${baseUrl}/demandes`,
  };
  const isCodeTpl = codeTemplates.includes(params.templateKey);
  const tpl = getEmailTemplate(params.templateKey);
  const extraHtml =
    isCodeTpl && !tpl.body.includes('{{code}}') && !(tpl.useCustomHtml && tpl.customHtml.includes('{{code}}'))
      ? buildCodeBoxHtml(sampleCode, tpl.accentColor)
      : undefined;
  const ctaUrl = isCodeTpl
    ? undefined
    : params.templateKey === 'request_status'
      ? `${baseUrl}/demandes`
      : params.templateKey === 'report_status'
        ? `${baseUrl}/film/9524`
        : baseUrl;
  const rendered = await renderTemplateContent(
    params.templateKey,
    sampleVars,
    ctaUrl,
    extraHtml
  );
  return sendMail({
    to: params.to,
    subject: `[TEST] ${rendered.subject}`,
    text: rendered.text,
    html: rendered.html,
    templateKey: params.templateKey,
  });
}

export async function sendTestEmail(to: string): Promise<{ ok: boolean; error?: string }> {
  const siteName = await getActiveSiteName();
  const providerLabel =
    mailConfig.provider === 'resend'
      ? 'Resend API'
      : mailConfig.provider === 'brevo'
        ? 'Brevo API'
        : 'SMTP';
  const html = wrapEmailHtml(
    siteName,
    `Test ${providerLabel} réussi`,
    `<p style="font-size:14px;line-height:1.6;color:#d1d5db;">Cet email confirme que la passerelle <strong>${providerLabel}</strong> configurée dans l’administration ${escapeHtml(siteName)} fonctionne correctement.</p>`
  );
  return sendMail({
    to,
    subject: `Test ${providerLabel} — ${siteName}`,
    text: `Test de configuration ${providerLabel} ${siteName} réussi.`,
    html,
    templateKey: 'test',
  });
}
