import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { config } from '../config.js';
import * as schema from './schema.js';

export type Database = ReturnType<typeof drizzlePostgres<typeof schema>>;

let instance: { db: Database; migrate: () => Promise<void>; close: () => Promise<void> } | undefined;

const migrationsFolder = process.env.WPE_MIGRATIONS_DIR || 'drizzle';

export function createDatabase(url: string) {
	if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
		const client = postgres(url, { max: 10 });
		const db = drizzlePostgres(client, { schema });
		return {
			db,
			migrate: () => migratePostgres(db, { migrationsFolder }),
			close: () => client.end()
		};
	}

	let dataDir: string | undefined;
	if (url.startsWith('pglite://')) {
		dataDir = url.slice('pglite://'.length);
		mkdirSync(dataDir, { recursive: true });
	} else if (url !== 'memory://') {
		throw new Error(`Unsupported DATABASE_URL: ${url}`);
	}
	const client = new PGlite(dataDir);
	// The PGlite and postgres-js drivers expose the same query builder API.
	const db = drizzlePglite(client, { schema }) as unknown as Database;
	return {
		db,
		migrate: () => migratePglite(db as never, { migrationsFolder }),
		close: () => client.close()
	};
}

function getInstance() {
	instance ??= createDatabase(config.databaseUrl);
	return instance;
}

/** Lazily-initialised shared database connection. */
export const db: Database = new Proxy({} as Database, {
	get(_target, prop) {
		const target = getInstance().db as unknown as Record<string | symbol, unknown>;
		const value = target[prop];
		return typeof value === 'function' ? value.bind(target) : value;
	}
});

export const runMigrations = () => getInstance().migrate();
export const closeDatabase = async () => {
	if (instance) await instance.close();
	instance = undefined;
};

/** Swap the shared connection (used by tests). */
export function useDatabase(next: ReturnType<typeof createDatabase>) {
	instance = next;
}

export { schema };
