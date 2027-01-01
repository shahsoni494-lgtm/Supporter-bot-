import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { upsertAppRole, deleteAppRole, getAppRoles } from '../../utils/appDb.js';

export default {
  data: new SlashCommandBuilder()
    .setName('config-apply')
    .setDescription('Manage application roles and questions')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add or update an application role')
        .addStringOption((opt) =>
          opt
            .setName('role_name')
            .setDescription('Name of the application shown in the dropdown')
            .setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('description')
            .setDescription('Short description shown under the role name')
            .setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('emoji')
            .setDescription('Emoji shown next to the role')
            .setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('questions')
            .setDescription('Questions separated by | (e.g. Q1 | Q2 | Q3)')
            .setRequired(true)
        )
        .addRoleOption((opt) =>
          opt
            .setName('reward_role')
            .setDescription('Role to automatically give when accepted')
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove an application role')
        .addStringOption((opt) =>
          opt
            .setName('role_name')
            .setDescription('Name of the application role to remove')
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('list')
        .setDescription('List all configured application roles')
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'add') {
      const roleName = interaction.options.getString('role_name').trim();
      const description = interaction.options.getString('description').trim();
      const emoji = interaction.options.getString('emoji').trim();
      const rawQuestions = interaction.options.getString('questions');
      const rewardRole = interaction.options.getRole('reward_role');

      const questions = rawQuestions
        .split('|')
        .map((q) => q.trim())
        .filter(Boolean);

      if (!questions.length) {
        return interaction.editReply('Please provide at least one question separated by `|`.');
      }

      await upsertAppRole(
        guildId,
        roleName,
        description,
        emoji,
        questions,
        rewardRole ? rewardRole.id : null
      );

      const rewardText = rewardRole ? `\nReward role: ${rewardRole}` : '\nReward role: *None*';
      return interaction.editReply(
        `Saved application role **${emoji} ${roleName}** with **${questions.length}** question(s).${rewardText}`
      );
    }

    if (sub === 'remove') {
      const roleName = interaction.options.getString('role_name').trim();
      const deleted = await deleteAppRole(guildId, roleName);
      if (!deleted) {
        return interaction.editReply(`No application role named **${roleName}** was found.`);
      }
      return interaction.editReply(`Removed application role **${roleName}**.`);
    }

    if (sub === 'list') {
      const roles = await getAppRoles(guildId);
      if (!roles.length) {
        return interaction.editReply('No application roles configured yet. Use `/config-apply add`.');
      }
      const lines = roles.map((r, i) => {
        const reward = r.reward_role_id ? `<@&${r.reward_role_id}>` : '*None*';
        return `**${i + 1}.** ${r.emoji || '📝'} **${r.role_name}** — ${r.questions?.length || 0} Q(s) • Reward: ${reward}`;
      });
      return interaction.editReply(lines.join('\n'));
    }
  },
};
