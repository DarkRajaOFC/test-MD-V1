'use strict';

module.exports = {
  commands: ['pluginping'],
  description: 'Check whether the plugin system is working',
  run: async ({ reply }) => {
    await reply('✅ Plugin system is working correctly.');
  }
};
