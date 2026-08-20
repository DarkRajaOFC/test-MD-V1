'use strict';

const fs = require('fs');
const path = require('path');

const SETTINGS_PATH = path.join(__dirname, 'setting.json');

function loadSettings() {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) {
      fs.writeFileSync(SETTINGS_PATH, '{}\n', 'utf8');
      return {};
    }

    const raw = fs.readFileSync(SETTINGS_PATH, 'utf8').trim();
    if (!raw) return {};

    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (error) {
    console.error('❌ Failed to load setting.json:', error.message);
    return {};
  }
}

let settings = loadSettings();

function saveSettings() {
  const temporaryPath = `${SETTINGS_PATH}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  fs.renameSync(temporaryPath, SETTINGS_PATH);
}

/**
 * Get a setting for a user, group, or bot.
 * @param {string} jid - User JID, group JID, or 'bot' for global bot settings
 * @param {string} key - Setting key
 * @param {*} defaultValue - Default value if the key does not exist
 */
function getSetting(jid, key, defaultValue = false) {
  if (!jid || !key) return defaultValue;

  const scope = settings[jid];
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return defaultValue;

  return Object.prototype.hasOwnProperty.call(scope, key) ? scope[key] : defaultValue;
}

/**
 * Set a setting for a user, group, or bot.
 * @param {string} jid - User JID, group JID, or 'bot' for global bot settings
 * @param {string} key - Setting key
 * @param {*} value - Value to save
 * @returns {boolean} Whether the setting was saved successfully
 */
function setSetting(jid, key, value) {
  if (!jid || !key) return false;

  const previousScope = settings[jid];
  const scope = previousScope && typeof previousScope === 'object' && !Array.isArray(previousScope)
    ? { ...previousScope }
    : {};

  scope[key] = value;
  settings[jid] = scope;

  try {
    saveSettings();
    return true;
  } catch (error) {
    if (previousScope === undefined) delete settings[jid];
    else settings[jid] = previousScope;

    console.error('❌ Failed to save setting.json:', error.message);
    return false;
  }
}

module.exports = { getSetting, setSetting, SETTINGS_PATH };

