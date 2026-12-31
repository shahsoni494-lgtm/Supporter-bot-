export async function initAppTables() {
  if (tablesInitialized) return;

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
      reward_role_id TEXT,
      UNIQUE (guild_id, role_name)
    );
  `);

  // Safely add reward_role_id to existing tables
  await pool.query(`
    ALTER TABLE app_roles
    ADD COLUMN IF NOT EXISTS reward_role_id TEXT;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_submissions (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      role_name TEXT NOT NULL,
      applicant_id TEXT NOT NULL,
      applicant_tag TEXT NOT NULL,
      applicant_avatar TEXT,
      mode TEXT NOT NULL DEFAULT 'channel',
      channel_id TEXT,
      questions JSONB NOT NULL DEFAULT '[]'::jsonb,
      answers JSONB NOT NULL DEFAULT '[]'::jsonb,
      duration_sec INTEGER NOT NULL DEFAULT 0,
      joined_at BIGINT,
      status TEXT NOT NULL DEFAULT 'pending',
      reason TEXT,
      reviewed_by TEXT,
      reviewed_at TIMESTAMPTZ,
      log_message_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  tablesInitialized = true;
}

export async function upsertAppRole(guildId, roleName, description, emoji, questions, rewardRoleId = null) {
  await initAppTables();
  await pool.query(
    `
      INSERT INTO app_roles (guild_id, role_name, description, emoji, questions, reward_role_id)
      VALUES ($1, $2, $3, $4, $5::jsonb, $6)
      ON CONFLICT (guild_id, role_name)
      DO UPDATE SET
        description = EXCLUDED.description,
        emoji = EXCLUDED.emoji,
        questions = EXCLUDED.questions,
        reward_role_id = EXCLUDED.reward_role_id
    `,
    [guildId, roleName, description, emoji, JSON.stringify(questions), rewardRoleId]
  );
}

export async function getAppRoles(guildId) {
  await initAppTables();
  const res = await pool.query(
    `SELECT id, role_name, description, emoji, questions, reward_role_id FROM app_roles WHERE guild_id = $1 ORDER BY id ASC`,
    [guildId]
  );
  return res.rows;
}
