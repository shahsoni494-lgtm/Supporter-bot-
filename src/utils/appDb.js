import crypto from 'crypto';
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

let tablesInitialized = false;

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

export async function deleteAppRole(guildId, roleName) {
  await initAppTables();
  const res = await pool.query(
    `DELETE FROM app_roles WHERE guild_id = $1 AND role_name = $2`,
    [guildId, roleName]
  );
  return res.rowCount > 0;
}

export async function createSubmission(data) {
  await initAppTables();
  const id = data.id || crypto.randomBytes(12).toString('hex');
  const res = await pool.query(
    `
      INSERT INTO app_submissions (
        id, guild_id, role_id, role_name, applicant_id, applicant_tag, applicant_avatar,
        mode, channel_id, questions, answers, duration_sec, joined_at, status
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,'pending')
      RETURNING *
    `,
    [
      id,
      data.guildId,
      String(data.roleId),
      data.roleName,
      data.applicantId,
      data.applicantTag,
      data.applicantAvatar || null,
      data.mode,
      data.channelId || null,
      JSON.stringify(data.questions || []),
      JSON.stringify(data.answers || []),
      Number(data.durationSec || 0),
      data.joinedAt || null,
    ]
  );
  return res.rows[0];
}

export async function setSubmissionLogMessage(id, logMessageId) {
  await initAppTables();
  await pool.query(
    `UPDATE app_submissions SET log_message_id = $2 WHERE id = $1`,
    [id, logMessageId]
  );
}

export async function getSubmissionById(id) {
  await initAppTables();
  const res = await pool.query(`SELECT * FROM app_submissions WHERE id = $1`, [id]);
  return res.rows[0] || null;
}

export async function updateSubmissionStatus(id, status, reviewedBy, reason = null) {
  await initAppTables();
  const res = await pool.query(
    `
      UPDATE app_submissions
      SET status = $2, reviewed_by = $3, reason = $4, reviewed_at = NOW()
      WHERE id = $1
      RETURNING *
    `,
    [id, status, reviewedBy, reason]
  );
  return res.rows[0] || null;
}

export async function getSubmissionsByStatus(guildId, status, limit = 10) {
  await initAppTables();
  const res = await pool.query(
    `
      SELECT * FROM app_submissions
      WHERE guild_id = $1 AND status = $2
      ORDER BY created_at DESC
      LIMIT $3
    `,
    [guildId, status, limit]
  );
  return res.rows;
}

export async function getUserSubmissionHistory(guildId, applicantId, limit = 10) {
  await initAppTables();
  const res = await pool.query(
    `
      SELECT * FROM app_submissions
      WHERE guild_id = $1 AND applicant_id = $2
      ORDER BY created_at DESC
      LIMIT $3
    `,
    [guildId, applicantId, limit]
  );
  return res.rows;
}
