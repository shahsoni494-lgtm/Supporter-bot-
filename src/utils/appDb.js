import pg from 'pg';

const { Pool } = pg;

const connectionString =
  process.env.DATABASE_URL ||
  process.env.DATABASE_PUBLIC_URL ||
  process.env.POSTGRES_URL;

if (!connectionString) {
  console.error('[appDb] Missing Postgres connection URL (DATABASE_URL / DATABASE_PUBLIC_URL / POSTGRES_URL).');
}

const isLocal =
  !connectionString ||
  connectionString.includes('localhost') ||
  connectionString.includes('127.0.0.1') ||
  connectionString.includes('.railway.internal');

const pool = new Pool({
  connectionString,
  ssl: isLocal ? false : { rejectUnauthorized: false },
});

pool.on('error', (err) => {
  console.error('[appDb] Unexpected Postgres pool error:', err.code || err.message);
});

export async function initAppTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_guild_config (
      guild_id TEXT PRIMARY KEY,
      staff_role_id TEXT NOT NULL,
      log_channel_id TEXT
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_roles (
      id SERIAL PRIMARY KEY,
      guild_id TEXT NOT NULL,
      role_name TEXT NOT NULL,
      description TEXT,
      emoji TEXT,
      questions JSONB NOT NULL DEFAULT '[]'::jsonb,
      UNIQUE (guild_id, role_name)
    );
  `);
}

export async function setGuildConfig(guildId, staffRoleId, logChannelId) {
  await initAppTables();
  await pool.query(
    `
      INSERT INTO app_guild_config (guild_id, staff_role_id, log_channel_id)
      VALUES ($1, $2, $3)
      ON CONFLICT (guild_id)
      DO UPDATE SET
        staff_role_id = EXCLUDED.staff_role_id,
        log_channel_id = EXCLUDED.log_channel_id
    `,
    [guildId, staffRoleId, logChannelId]
  );
}

export async function getGuildConfig(guildId) {
  await initAppTables();
  const res = await pool.query(
    `SELECT staff_role_id, log_channel_id FROM app_guild_config WHERE guild_id = $1`,
    [guildId]
  );
  return res.rows[0] || null;
}

export async function upsertAppRole(guildId, roleName, description, emoji, questions) {
  await initAppTables();
  await pool.query(
    `
      INSERT INTO app_roles (guild_id, role_name, description, emoji, questions)
      VALUES ($1, $2, $3, $4, $5::jsonb)
      ON CONFLICT (guild_id, role_name)
      DO UPDATE SET
        description = EXCLUDED.description,
        emoji = EXCLUDED.emoji,
        questions = EXCLUDED.questions
    `,
    [guildId, roleName, description, emoji, JSON.stringify(questions)]
  );
}

export async function getAppRoles(guildId) {
  await initAppTables();
  const res = await pool.query(
    `SELECT id, role_name, description, emoji, questions FROM app_roles WHERE guild_id = $1 ORDER BY id ASC`,
    [guildId]
  );
  return res.rows;
}

export async function deleteAppRole(guildId, roleName) {
  await initAppTables();
  const res = await pool.query(
    `DELETE FROM app_roles WHERE guild_id = $1 AND role_name = $2`,
    [guildId, roleName]
  );
  return res.rowCount > 0;
}
