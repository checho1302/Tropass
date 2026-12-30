import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default(''),
  role: text('role').notNull().default('user'), // 'user' | 'fleet_manager' | 'admin'
  documentType: text('document_type').notNull().default('CC'),
  documentNumber: text('document_number').notNull().default(''),
  phone: text('phone').notNull().default(''),
  city: text('city').notNull().default('Bogotá'),
  walletBalanceCop: bigint('wallet_balance_cop', { mode: 'number' }).notNull().default(0),
  autoPayEnabled: boolean('auto_pay_enabled').notNull().default(true),
  autoRechargeEnabled: boolean('auto_recharge_enabled').notNull().default(false),
  autoRechargeThresholdCop: integer('auto_recharge_threshold_cop').notNull().default(30000),
  autoRechargeAmountCop: integer('auto_recharge_amount_cop').notNull().default(100000),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const vehicles = pgTable(
  'vehicles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    plate: text('plate').notNull(),
    brand: text('brand').notNull(),
    model: text('model').notNull(),
    year: integer('year').notNull().default(2024),
    color: text('color').notNull().default('Blanco'),
    category: text('category').notNull().default('I'),
    serviceType: text('service_type').notNull().default('particular'),
    status: text('status').notNull().default('ACTIVE'),
    dailyLimitCop: integer('daily_limit_cop').notNull().default(0),
    monthlyLimitCop: integer('monthly_limit_cop').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('vehicles_user_plate_uidx').on(table.userId, table.plate),
    index('vehicles_user_id_idx').on(table.userId),
  ]
);

export const tropassCredentials = pgTable(
  'tropass_credentials',
  {
    id: serial('id').primaryKey(),
    credentialCode: text('credential_code').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    vehicleId: integer('vehicle_id')
      .references(() => vehicles.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    plate: text('plate').notNull(),
    category: text('category').notNull().default('I'),
    status: text('status').notNull().default('ACTIVE'),
    tagReference: text('tag_reference'),
    tagProviderStatus: text('tag_provider_status').notNull().default('NOT_REQUESTED'),
    alprOptIn: boolean('alpr_opt_in').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('credentials_user_id_idx').on(table.userId)]
);

export const tolls = pgTable('tolls', {
  id: serial('id').primaryKey(),
  stationCode: text('station_code').notNull().unique(),
  name: text('name').notNull(),
  corridor: text('corridor').notNull(),
  department: text('department').notNull(),
  operatorCode: text('operator_code').notNull(),
  latitude: text('latitude').notNull(),
  longitude: text('longitude').notNull(),
  tariffsCop: jsonb('tariffs_cop').$type<Record<string, number>>().notNull(),
  electronicLane: boolean('electronic_lane').notNull().default(true),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const recharges = pgTable(
  'recharges',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    amountCop: integer('amount_cop').notNull(),
    method: text('method').notNull(),
    provider: text('provider').notNull().default('ONEPAY'),
    referenceCode: text('reference_code').notNull().unique(),
    idempotencyKey: text('idempotency_key').unique(),
    status: text('status').notNull().default('COMPLETED'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('recharges_user_id_idx').on(table.userId)]
);

export const transactions = pgTable(
  'transactions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    vehicleId: integer('vehicle_id').references(() => vehicles.id, { onDelete: 'set null' }),
    tollId: integer('toll_id').references(() => tolls.id, { onDelete: 'set null' }),
    type: text('type').notNull(), // 'TOLL_CHARGE' | 'RECHARGE' | 'REFUND' | 'PARTNER_BENEFIT' | 'ADJUSTMENT'
    direction: text('direction').notNull(), // 'DEBIT' | 'CREDIT'
    amountCop: integer('amount_cop').notNull(),
    balanceAfterCop: bigint('balance_after_cop', { mode: 'number' }).notNull(),
    description: text('description').notNull(),
    referenceCode: text('reference_code').notNull().unique(),
    idempotencyKey: text('idempotency_key').unique(),
    channel: text('channel').notNull().default('API_V1'),
    status: text('status').notNull().default('POSTED'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('transactions_user_id_idx').on(table.userId)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull().default('SYSTEM'),
    title: text('title').notNull(),
    message: text('message').notNull(),
    read: boolean('read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_id_idx').on(table.userId)]
);

export const apiKeys = pgTable(
  'api_keys',
  {
    id: serial('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    partnerSlug: text('partner_slug'),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    status: text('status').notNull().default('ACTIVE'),
    lastUsedAt: timestamp('last_used_at'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('api_keys_owner_user_id_idx').on(table.ownerUserId)]
);

export const webhookSubscriptions = pgTable(
  'webhook_subscriptions',
  {
    id: serial('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    partnerSlug: text('partner_slug'),
    targetUrl: text('target_url').notNull(),
    events: jsonb('events').$type<string[]>().notNull(),
    signingSecretHint: text('signing_secret_hint').notNull(),
    signingSecretHash: text('signing_secret_hash').notNull(),
    signingSecretEnc: text('signing_secret_enc').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('webhook_subs_owner_user_id_idx').on(table.ownerUserId)]
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: serial('id').primaryKey(),
    subscriptionId: integer('subscription_id')
      .references(() => webhookSubscriptions.id, { onDelete: 'cascade' })
      .notNull(),
    eventId: text('event_id').notNull(),
    eventType: text('event_type').notNull(),
    signatureHeader: text('signature_header').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    httpStatus: integer('http_status'),
    delivered: boolean('delivered').notNull().default(false),
    responseExcerpt: text('response_excerpt').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('webhook_deliveries_sub_id_idx').on(table.subscriptionId)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorUid: text('actor_uid').notNull(),
    actorType: text('actor_type').notNull(), // 'FIREBASE_ID_TOKEN' | 'TROPASS_JWT' | 'API_KEY' | 'WEBHOOK_INBOUND'
    actorLabel: text('actor_label').notNull(),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull().default(''),
    httpMethod: text('http_method').notNull(),
    path: text('path').notNull(),
    statusCode: integer('status_code').notNull(),
    ipAddress: text('ip_address').notNull().default(''),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_actor_user_id_idx').on(table.actorUserId),
    index('audit_logs_created_at_idx').on(table.createdAt),
  ]
);

export const externalPartnerLinks = pgTable(
  'external_partner_links',
  {
    id: serial('id').primaryKey(),
    partnerSlug: text('partner_slug').notNull(), // e.g., 'no-me-lavo'
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    vehicleId: integer('vehicle_id').references(() => vehicles.id, { onDelete: 'set null' }),
    externalCustomerRef: text('external_customer_ref').notNull(),
    externalVehicleRef: text('external_vehicle_ref'),
    plate: text('plate').notNull(),
    consentScopes: jsonb('consent_scopes').$type<string[]>().notNull(),
    status: text('status').notNull().default('ACTIVE'),
    lastSyncedAt: timestamp('last_synced_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('partner_links_unique_uidx').on(
      table.partnerSlug,
      table.ownerUserId,
      table.externalCustomerRef,
      table.plate
    ),
    index('partner_links_owner_idx').on(table.ownerUserId),
  ]
);

export const adminProviders = pgTable('admin_providers', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(), // 'TOLL_OPERATOR' | 'TAG_SUPPLIER' | 'PAYMENT_GATEWAY' | 'PARTNER_MOBILITY'
  nit: text('nit').notNull().default(''),
  contactEmail: text('contact_email').notNull().default(''),
  commissionRateBps: integer('commission_rate_bps').notNull().default(250), // 250 = 2.50%
  settlementCycleDays: integer('settlement_cycle_days').notNull().default(3),
  monthlyFixedCostCop: bigint('monthly_fixed_cost_cop', { mode: 'number' }).notNull().default(0),
  status: text('status').notNull().default('ACTIVE'), // 'ACTIVE' | 'PAUSED' | 'ONBOARDING'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminFinancialRecords = pgTable(
  'admin_financial_records',
  {
    id: serial('id').primaryKey(),
    entryDate: text('entry_date').notNull(), // YYYY-MM-DD
    category: text('category').notNull(), // 'TOLL_COMMISSION' | 'RECHARGE_FEE' | 'TAG_MARGIN' | 'SUBSCRIPTION' | 'GATEWAY_COST' | 'IPREV_CLEARING_COST' | 'TAG_PROCUREMENT_COST' | 'INFRA_COST' | 'SUPPORT_OPS_COST'
    direction: text('direction').notNull(), // 'REVENUE' | 'COST'
    providerId: integer('provider_id').references(() => adminProviders.id, { onDelete: 'set null' }),
    grossVolumeCop: bigint('gross_volume_cop', { mode: 'number' }).notNull().default(0),
    amountCop: bigint('amount_cop', { mode: 'number' }).notNull(),
    activeUsersSnapshot: integer('active_users_snapshot').notNull().default(0),
    txCountSnapshot: integer('tx_count_snapshot').notNull().default(0),
    description: text('description').notNull(),
    referenceCode: text('reference_code').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('admin_fin_entry_date_idx').on(table.entryDate),
    index('admin_fin_direction_idx').on(table.direction),
  ]
);

export const adminReconciliations = pgTable(
  'admin_reconciliations',
  {
    id: serial('id').primaryKey(),
    batchCode: text('batch_code').notNull().unique(),
    providerId: integer('provider_id')
      .references(() => adminProviders.id, { onDelete: 'restrict' })
      .notNull(),
    periodStart: text('period_start').notNull(), // YYYY-MM-DD
    periodEnd: text('period_end').notNull(), // YYYY-MM-DD
    expectedVolumeCop: bigint('expected_volume_cop', { mode: 'number' }).notNull(),
    reportedVolumeCop: bigint('reported_volume_cop', { mode: 'number' }).notNull(),
    discrepancyCop: bigint('discrepancy_cop', { mode: 'number' }).notNull().default(0),
    commissionCop: bigint('commission_cop', { mode: 'number' }).notNull().default(0),
    netSettlementCop: bigint('net_settlement_cop', { mode: 'number' }).notNull().default(0),
    transactionCount: integer('transaction_count').notNull().default(0),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'MATCHED' | 'DISCREPANCY' | 'SETTLED'
    notes: text('notes').notNull().default(''),
    reviewedByUid: text('reviewed_by_uid'),
    settledAt: timestamp('settled_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('admin_recon_provider_idx').on(table.providerId)]
);

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: serial('id').primaryKey(),
    ticketCode: text('ticket_code').notNull().unique(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    userEmail: text('user_email').notNull(),
    plate: text('plate').notNull().default(''),
    category: text('category').notNull().default('OTHER'), // 'TAG_ACTIVATION' | 'DISPUTED_TOLL' | 'RECHARGE_ISSUE' | 'ACCOUNT_ACCESS' | 'PARTNER_BENEFIT' | 'OTHER'
    priority: text('priority').notNull().default('MEDIUM'), // 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'
    status: text('status').notNull().default('OPEN'), // 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED'
    subject: text('subject').notNull(),
    description: text('description').notNull(),
    assignedToEmail: text('assigned_to_email').notNull().default(''),
    resolutionNotes: text('resolution_notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('support_tickets_status_idx').on(table.status),
    index('support_tickets_user_idx').on(table.userId),
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  vehicles: many(vehicles),
  credentials: many(tropassCredentials),
  recharges: many(recharges),
  transactions: many(transactions),
  notifications: many(notifications),
  apiKeys: many(apiKeys),
  webhookSubscriptions: many(webhookSubscriptions),
  auditLogs: many(auditLogs),
  partnerLinks: many(externalPartnerLinks),
  supportTickets: many(supportTickets),
}));

export const vehiclesRelations = relations(vehicles, ({ one, many }) => ({
  owner: one(users, {
    fields: [vehicles.userId],
    references: [users.id],
  }),
  credential: one(tropassCredentials, {
    fields: [vehicles.id],
    references: [tropassCredentials.vehicleId],
  }),
  transactions: many(transactions),
}));

export const webhookSubscriptionsRelations = relations(webhookSubscriptions, ({ one, many }) => ({
  owner: one(users, {
    fields: [webhookSubscriptions.ownerUserId],
    references: [users.id],
  }),
  deliveries: many(webhookDeliveries),
}));

export const adminProvidersRelations = relations(adminProviders, ({ many }) => ({
  reconciliations: many(adminReconciliations),
  financialRecords: many(adminFinancialRecords),
}));

export const adminReconciliationsRelations = relations(adminReconciliations, ({ one }) => ({
  provider: one(adminProviders, {
    fields: [adminReconciliations.providerId],
    references: [adminProviders.id],
  }),
}));

