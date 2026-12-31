import { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } from 'discord.js';
import { initAppTables, upsertAppRole, getAppRoles, deleteAppRole } from '../../utils/appDb.js';

export default {
  data: new SlashCommandBuilder()
    .setName('config-apply')
    .setDescription('Add, edit, list, or remove application roles and questions')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(sub =>
      sub.setName('add')
        .setDescription('Add a new role or update its questions')
        .addStringOption(opt =>
          opt.setName('role_name')
            .setDescription('Example: Staff Application')
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName('questions')
            .setDescription('Separate each question with | (Example: Age? | Timezone? | Experience?)')
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName('description')
            .setDescription('Short description shown in the dropdown menu')
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt.setName('emoji')
            .setDescription('Emoji for the dropdown menu (Example: 🛡️)')
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('remove')
        .setDescription('Remove an application role')
        .addStringOption(opt =>
          opt.setName('role_name')
            .setDescription('Exact role name to remove')
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('list')
        .setDescription('View all configured application roles and questions')
    ),

  async execute(interaction) {
    await interaction.deferReply({ ephemeral: true });
    await initAppTables();

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'add') {
      const roleName = interaction.options.getString('role_name').trim();
      const rawQuestions = interaction.options.getString('questions');
      const description = interaction.options.getString('description') || `Apply for ${roleName}`;
      const emoji = interaction.options.getString('emoji') || '📝';

      const questions = rawQuestions
        .split('|')
        .map(q => q.trim())
        .filter(Boolean);

      if (questions.length === 0) {
        return interaction.editReply({ content: 'Please include at least one question.' });
      }

      await upsertAppRole(guildId, roleName, description, emoji, questions);

      return interaction.editReply({
        content: `Saved **${roleName}** with **${questions.length}** question(s):\n${questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}`
      });
    }

    if (sub === 'remove') {
      const roleName = interaction.options.getString('role_name').trim();
      const deleted = await deleteAppRole(guildId, roleName);

      return interaction.editReply({
        content: deleted
          ? `Removed **${roleName}** from this server's applications.`
          : `Could not find a role named **${roleName}**. Use \`/config-apply list\` to check names.`
      });
    }

    if (sub === 'list') {
      const roles = await getAppRoles(guildId);
      if (roles.length === 0) {
        return interaction.editReply({
          content: 'No application roles set up yet. Use `/config-apply add` to create your first one!'
        });
      }

      const embed = new EmbedBuilder()
        .setColor(0x9B59B6)
        .setTitle('Configured Application Roles')
        .addFields(
          roles.map(r => ({
            name: `${r.emoji} ${r.role_name}`,
            value: r.questions.map((q, i) => `${i + 1}. ${q}`).join('\n').slice(0, 1024)
          }))
        );

      return interaction.editReply({ embeds: [embed] });
    }
  }
};
