import pg from 'pg';

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost') ? false : { rejectUnauthorized: false }
});

export const activeSessions = new Map();

export async function initAppTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_guild_config (
      guild_id TEXT PRIMARY KEY,
      staff_role_id TEXT,
      log_channel_id TEXT
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_roles (
      id SERIAL PRIMARY KEY,
      guild_id TEXT NOT NULL,
      role_name TEXT NOT NULL,
      description TEXT DEFAULT 'Apply for this role',
      emoji TEXT DEFAULT '📝',
      questions JSONB NOT NULL DEFAULT '[]'::jsonb,
      UNIQUE(guild_id, role_name)
    );
  `);
}

export async function setGuildConfig(guildId, staffRoleId, logChannelId) {
  await pool.query(
    `INSERT INTO app_guild_config (guild_id, staff_role_id, log_channel_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (guild_id)
     DO UPDATE SET
       staff_role_id = COALESCE($2, app_guild_config.staff_role_id),
       log_channel_id = COALESCE($3, app_guild_config.log_channel_id);`,
    [guildId, staffRoleId, logChannelId]
  );
}

export async function getGuildConfig(guildId) {
  const res = await pool.query('SELECT * FROM app_guild_config WHERE guild_id = $1;', [guildId]);
  return res.rows[0] || null;
}

export async function upsertAppRole(guildId, roleName, description, emoji, questions) {
  await pool.query(
    `INSERT INTO app_roles (guild_id, role_name, description, emoji, questions)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (guild_id, role_name)
     DO UPDATE SET
       description = $3,
       emoji = $4,
       questions = $5::jsonb;`,
    [guildId, roleName, description, emoji, JSON.stringify(questions)]
  );
}

export async function getAppRoles(guildId) {
  const res = await pool.query('SELECT * FROM app_roles WHERE guild_id = $1 ORDER BY id ASC;', [guildId]);
  return res.rows;
}

export async function deleteAppRole(guildId, roleName) {
  const res = await pool.query(
    'DELETE FROM app_roles WHERE guild_id = $1 AND LOWER(role_name) = LOWER($2);',
    [guildId, roleName]
  );
  return res.rowCount > 0;
}
