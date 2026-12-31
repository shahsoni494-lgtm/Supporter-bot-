import { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

const BOT_INVITE_URL = "https://discord.com/oauth2/authorize?client_id=1585204827254685728&permissions=8&integration_type=0&scope=bot";

export default {
  data: new SlashCommandBuilder()
    .setName("invite")
    .setDescription("Get the invite link for Supporter Bot"),

  async execute(interaction) {
    const inviteButton = new ButtonBuilder()
      .setLabel("Invite Supporter Bot")
      .setURL(BOT_INVITE_URL)
      .setStyle(ButtonStyle.Link);

    const row = new ActionRowBuilder().addComponents(inviteButton);

    await interaction.reply({
      content: `Invite **Supporter Bot** to your server: ${BOT_INVITE_URL}`,
      components: [row]
    });
  }
};
