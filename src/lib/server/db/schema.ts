import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

const id = () =>
	text('id')
		.primaryKey()
		.$defaultFn(() => nanoid());

const createdAt = () =>
	integer('created_at', { mode: 'timestamp_ms' })
		.notNull()
		.default(sql`(unixepoch() * 1000)`);

const updatedAt = () =>
	integer('updated_at', { mode: 'timestamp_ms' })
		.notNull()
		.default(sql`(unixepoch() * 1000)`)
		.$onUpdateFn(() => new Date());

export type ProviderStatus = 'valid' | 'invalid';
export type ImportScope = 'all' | 'free' | 'selected';
export type CircuitState = 'closed' | 'open' | 'half_open';

export const providers = sqliteTable('providers', {
	id: id(),
	slug: text('slug').notNull().unique(),
	name: text('name').notNull(),
	baseUrl: text('base_url').notNull(),
	status: text('status').$type<ProviderStatus>().notNull().default('valid'),
	importScope: text('import_scope').$type<ImportScope>().notNull().default('all'),
	circuitState: text('circuit_state').$type<CircuitState>().notNull().default('closed'),
	circuitFailures: integer('circuit_failures').notNull().default(0),
	circuitOpenedAt: integer('circuit_opened_at', { mode: 'timestamp_ms' }),
	compat: text('compat', { mode: 'json' }).$type<Record<string, unknown> | null>(),
	lastValidatedAt: integer('last_validated_at', { mode: 'timestamp_ms' }),
	lastSyncedAt: integer('last_synced_at', { mode: 'timestamp_ms' }),
	createdAt: createdAt(),
	updatedAt: updatedAt()
});

export const AUTH_FAILURE_LIMIT = 3;

export const connections = sqliteTable(
	'connections',
	{
		id: id(),
		providerId: text('provider_id')
			.notNull()
			.references(() => providers.id, { onDelete: 'cascade' }),
		keyCiphertext: text('key_ciphertext').notNull(),
		keyIv: text('key_iv').notNull(),
		keyAuthTag: text('key_auth_tag').notNull(),
		keyLast4: text('key_last4').notNull(),
		isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
		rateLimitedUntil: integer('rate_limited_until', { mode: 'timestamp_ms' }),
		authFailures: integer('auth_failures').notNull().default(0),
		lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
		createdAt: createdAt()
	},
	(t) => [index('connections_provider_idx').on(t.providerId)]
);

export type Connection = typeof connections.$inferSelect;
export type NewConnection = typeof connections.$inferInsert;

export type Provider = typeof providers.$inferSelect;
export type NewProvider = typeof providers.$inferInsert;

export type ModelHealth = 'untested' | 'alive' | 'rate_limited' | 'dead';

export interface ModelModalities {
	input: string[];
	output: string[];
}

export interface ModelCapabilities {
	reasoning?: boolean;
	toolCall?: boolean;
	vision?: boolean;
	attachment?: boolean;
	jsonMode?: boolean;
}

export const models = sqliteTable(
	'models',
	{
		id: id(),
		providerId: text('provider_id')
			.notNull()
			.references(() => providers.id, { onDelete: 'cascade' }),
		modelId: text('model_id').notNull(),
		displayName: text('display_name').notNull(),
		contextLength: integer('context_length'),
		maxOutput: integer('max_output'),
		modalities: text('modalities', { mode: 'json' }).$type<ModelModalities>(),
		capabilities: text('capabilities', { mode: 'json' }).$type<ModelCapabilities>(),
		isFree: integer('is_free', { mode: 'boolean' }).notNull().default(false),
		excluded: integer('excluded', { mode: 'boolean' }).notNull().default(false),
		health: text('health').$type<ModelHealth>().notNull().default('untested'),
		lockedUntil: integer('locked_until', { mode: 'timestamp_ms' }),
		lastLatencyMs: integer('last_latency_ms'),
		lastCheckedAt: integer('last_checked_at', { mode: 'timestamp_ms' }),
		lastSyncedAt: integer('last_synced_at', { mode: 'timestamp_ms' }),
		missing: integer('missing', { mode: 'boolean' }).notNull().default(false),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [uniqueIndex('models_provider_model_uq').on(t.providerId, t.modelId)]
);

export type Model = typeof models.$inferSelect;
export type NewModel = typeof models.$inferInsert;

export const virtualKeys = sqliteTable('virtual_keys', {
	id: id(),
	name: text('name').notNull(),
	keyHash: text('key_hash').notNull().unique(),
	keyLast4: text('key_last4').notNull(),
	allowedProviders: text('allowed_providers', { mode: 'json' }).$type<string[] | null>(),
	allowedModels: text('allowed_models', { mode: 'json' }).$type<string[] | null>(),
	allowedCombos: text('allowed_combos', { mode: 'json' }).$type<string[] | null>(),
	rpmLimit: integer('rpm_limit'),
	tpmLimit: integer('tpm_limit'),
	disabled: integer('disabled', { mode: 'boolean' }).notNull().default(false),
	internal: integer('internal', { mode: 'boolean' }).notNull().default(false),
	expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
	lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
	createdAt: createdAt()
});

export type VirtualKey = typeof virtualKeys.$inferSelect;
export type NewVirtualKey = typeof virtualKeys.$inferInsert;

export const requestLogs = sqliteTable(
	'request_logs',
	{
		id: id(),
		virtualKeyId: text('virtual_key_id').references(() => virtualKeys.id, { onDelete: 'set null' }),
		providerId: text('provider_id').references(() => providers.id, { onDelete: 'set null' }),
		connectionId: text('connection_id').references(() => connections.id, { onDelete: 'set null' }),
		model: text('model'),
		endpoint: text('endpoint').notNull(),
		statusCode: integer('status_code'),
		ok: integer('ok', { mode: 'boolean' }).notNull().default(false),
		stream: integer('stream', { mode: 'boolean' }).notNull().default(false),
		latencyMs: integer('latency_ms'),
		ttftMs: integer('ttft_ms'),
		promptTokens: integer('prompt_tokens'),
		completionTokens: integer('completion_tokens'),
		totalTokens: integer('total_tokens'),
		sessionId: text('session_id'),
		requestId: text('request_id'),
		error: text('error'),
		strippedFields: text('stripped_fields', { mode: 'json' }).$type<string[] | null>(),
		keptFields: text('kept_fields', { mode: 'json' }).$type<string[] | null>(),
		createdAt: createdAt()
	},
	(t) => [
		index('request_logs_created_at_idx').on(t.createdAt),
		index('request_logs_session_idx').on(t.sessionId),
		index('request_logs_request_id_idx').on(t.requestId)
	]
);

export type RequestLog = typeof requestLogs.$inferSelect;
export type NewRequestLog = typeof requestLogs.$inferInsert;

export const modelAliases = sqliteTable('model_aliases', {
	alias: text('alias').primaryKey(),
	target: text('target').notNull(),
	createdAt: createdAt()
});

export type ModelAlias = typeof modelAliases.$inferSelect;

export const sessions = sqliteTable('sessions', {
	id: text('id').primaryKey(),
	expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
	createdAt: createdAt()
});

export type Session = typeof sessions.$inferSelect;

export const settings = sqliteTable('settings', {
	key: text('key').primaryKey(),
	value: text('value').notNull(),
	updatedAt: updatedAt()
});

export type ComboStrategy = 'priority' | 'round-robin';

export const combos = sqliteTable('combos', {
	id: id(),
	name: text('name').notNull().unique(),
	strategy: text('strategy').$type<ComboStrategy>().notNull().default('priority'),
	createdAt: createdAt(),
	updatedAt: updatedAt()
});

export type Combo = typeof combos.$inferSelect;
export type NewCombo = typeof combos.$inferInsert;

export const comboTargets = sqliteTable(
	'combo_targets',
	{
		id: id(),
		comboId: text('combo_id')
			.notNull()
			.references(() => combos.id, { onDelete: 'cascade' }),
		providerSlug: text('provider_slug').notNull(),
		modelId: text('model_id').notNull(),
		connectionId: text('connection_id').references(() => connections.id, { onDelete: 'set null' }),
		position: integer('position').notNull().default(0),
		createdAt: createdAt()
	},
	(t) => [index('combo_targets_combo_idx').on(t.comboId)]
);

export type ComboTarget = typeof comboTargets.$inferSelect;
export type NewComboTarget = typeof comboTargets.$inferInsert;

export const providerCatalog = sqliteTable('provider_catalog', {
	slug: text('slug').primaryKey(),
	name: text('name').notNull(),
	baseUrl: text('base_url').notNull(),
	envVar: text('env_var'),
	docUrl: text('doc_url'),
	updatedAt: updatedAt()
});

export type ProviderCatalogEntry = typeof providerCatalog.$inferSelect;
