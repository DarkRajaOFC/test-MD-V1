'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PLUGIN_DIR = path.join(__dirname, 'plugin');
const MAX_PLUGIN_SIZE = 100 * 1024;
const RESERVED_NAMES = new Set(['loader.js', 'index.js', 'package.json']);
const pluginCommands = new Map();
const loadedPlugins = new Map();
let pluginSignature = '';

function ensurePluginDirectory() {
  fs.mkdirSync(PLUGIN_DIR, { recursive: true });
}

function validatePluginName(filename) {
  const name = String(filename || '').trim();
  if (!/^[a-zA-Z0-9_-]+\.js$/i.test(name)) {
    throw new Error('Filename must use letters, numbers, _ or - and end with .js');
  }
  if (RESERVED_NAMES.has(name.toLowerCase())) {
    throw new Error('This plugin filename is reserved');
  }
  return name;
}

function normalizeCommands(value, fallbackName) {
  const values = Array.isArray(value) ? value : [value || fallbackName];
  return [...new Set(values
    .map(command => String(command || '').trim().toLowerCase().replace(/^\./, ''))
    .filter(command => /^[a-z0-9_-]+$/.test(command)))];
}

function getPluginFiles() {
  ensurePluginDirectory();
  return fs.readdirSync(PLUGIN_DIR, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.js') && !entry.name.startsWith('_'))
    .map(entry => entry.name)
    .sort();
}

function getPluginSignature() {
  return getPluginFiles().map(filename => {
    const filePath = path.join(PLUGIN_DIR, filename);
    const stat = fs.statSync(filePath);
    return `${filename}:${stat.size}:${stat.mtimeMs}`;
  }).join('|');
}

function clearPluginCache(filePath) {
  try {
    delete require.cache[require.resolve(filePath)];
  } catch (_) {
    // The file may not have been required yet.
  }
}

function loadOnePlugin(filename) {
  const filePath = path.join(PLUGIN_DIR, filename);
  const fallbackName = path.basename(filename, '.js');

  if (fs.statSync(filePath).size > MAX_PLUGIN_SIZE) {
    throw new Error(`Plugin is larger than ${MAX_PLUGIN_SIZE} bytes`);
  }

  execFileSync(process.execPath, ['--check', filePath], { stdio: 'pipe' });
  clearPluginCache(filePath);

  const exported = require(filePath);
  const plugin = typeof exported === 'function'
    ? { commands: [fallbackName], run: exported }
    : exported;

  if (!plugin || typeof plugin.run !== 'function') {
    throw new Error('Plugin must export a run function');
  }

  const commands = normalizeCommands(plugin.commands || plugin.command, fallbackName);
  if (commands.length === 0) {
    throw new Error('Plugin must define at least one valid command');
  }

  const normalizedPlugin = {
    ...plugin,
    filename,
    filePath,
    commands
  };

  for (const command of commands) {
    if (pluginCommands.has(command)) {
      throw new Error(`Command .${command} is already registered by another plugin`);
    }
  }

  for (const command of commands) pluginCommands.set(command, normalizedPlugin);
  loadedPlugins.set(filename, normalizedPlugin);
  return normalizedPlugin;
}

function loadPlugins() {
  ensurePluginDirectory();
  pluginCommands.clear();
  loadedPlugins.clear();

  const errors = [];
  for (const filename of getPluginFiles()) {
    try {
      loadOnePlugin(filename);
    } catch (error) {
      errors.push({ filename, error: error.message });
      console.error(`❌ Plugin load failed (${filename}):`, error.message);
    }
  }

  pluginSignature = getPluginSignature();
  return {
    loaded: [...loadedPlugins.keys()],
    commands: [...pluginCommands.keys()],
    errors
  };
}

function refreshPluginsIfChanged() {
  const currentSignature = getPluginSignature();
  if (currentSignature !== pluginSignature) return loadPlugins();
  return null;
}

function getPlugin(command) {
  refreshPluginsIfChanged();
  return pluginCommands.get(String(command || '').toLowerCase()) || null;
}

function getPluginList() {
  refreshPluginsIfChanged();
  return [...loadedPlugins.values()].map(plugin => ({
    filename: plugin.filename,
    commands: plugin.commands,
    description: plugin.description || ''
  }));
}

function getPluginPath(filename) {
  return path.join(PLUGIN_DIR, validatePluginName(filename));
}

function validatePluginSource(filename, source) {
  const safeName = validatePluginName(filename);
  const code = Buffer.isBuffer(source) ? source : Buffer.from(String(source ?? ''), 'utf8');
  if (code.length === 0) throw new Error('Plugin file is empty');
  if (code.length > MAX_PLUGIN_SIZE) throw new Error(`Plugin is larger than ${MAX_PLUGIN_SIZE} bytes`);

  const temporaryPath = path.join(PLUGIN_DIR, `.${safeName}.check-${process.pid}-${Date.now()}.js`);
  try {
    fs.writeFileSync(temporaryPath, code, { mode: 0o600 });
    execFileSync(process.execPath, ['--check', temporaryPath], { stdio: 'pipe' });
  } finally {
    fs.rmSync(temporaryPath, { force: true });
  }

  return { filename: safeName, code };
}

function installPlugin(filename, source) {
  const { filename: safeName, code } = validatePluginSource(filename, source);
  const targetPath = path.join(PLUGIN_DIR, safeName);
  const backup = fs.existsSync(targetPath) ? fs.readFileSync(targetPath) : null;
  const temporaryPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;

  try {
    fs.writeFileSync(temporaryPath, code, { mode: 0o600 });
    fs.renameSync(temporaryPath, targetPath);

    const result = loadPlugins();
    const loaded = loadedPlugins.get(safeName);
    if (!loaded) {
      const error = result.errors.find(item => item.filename === safeName)?.error || 'Plugin could not be loaded';
      throw new Error(error);
    }

    return loaded;
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true });
    if (backup) fs.writeFileSync(targetPath, backup, { mode: 0o600 });
    else fs.rmSync(targetPath, { force: true });
    loadPlugins();
    throw error;
  }
}

function removePlugin(filename) {
  const safeName = validatePluginName(filename);
  const targetPath = path.join(PLUGIN_DIR, safeName);
  if (!fs.existsSync(targetPath)) throw new Error('Plugin file was not found');
  fs.rmSync(targetPath);
  loadPlugins();
  return safeName;
}

async function executePlugin(command, payload) {
  const plugin = getPlugin(command);
  if (!plugin) return false;

  try {
    const pluginContext = {
      ...payload.context,
      sock: payload.sock,
      message: payload.message,
      args: payload.args,
      text: payload.text,
      reply: payload.reply,
      plugin
    };

    if (plugin.run.length >= 3) {
      await plugin.run(payload.sock, payload.message, payload.args, pluginContext);
    } else {
      await plugin.run(pluginContext);
    }
    return true;
  } catch (error) {
    console.error(`❌ Plugin command error (.${command}):`, error);
    await payload.reply(`⚠️ Plugin command failed: ${error.message}`);
    return true;
  }
}

const initialPluginState = loadPlugins();
console.log(`🔌 Plugins loaded: ${initialPluginState.loaded.length}, commands: ${initialPluginState.commands.length}`);

module.exports = {
  PLUGIN_DIR,
  MAX_PLUGIN_SIZE,
  executePlugin,
  getPlugin,
  getPluginList,
  getPluginPath,
  installPlugin,
  loadPlugins,
  removePlugin,
  validatePluginName
};
