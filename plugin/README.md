# Plugin system

Place one JavaScript plugin file in this folder. The bot loads every `*.js` file when it starts and automatically reloads the folder when a plugin file is added, removed, or edited.

A plugin can export a command name or multiple command names and a `run` function:

```js
'use strict';

module.exports = {
  commands: ['hello'],
  description: 'Example plugin command',
  run: async ({ reply, args, text, context }) => {
    await reply(`Hello ${text || 'there'}!`);
  }
};
```

The plugin context includes `sock`, `message`, `args`, `text`, `reply`, and the normal command context. A legacy plugin using `run(sock, message, args, ctx)` is also supported.

Use these admin/owner commands in a group or private chat:

```text
.addplugin filename.js
```

Reply to a JavaScript document with `.addplugin filename.js` to install the file, or send a JavaScript document with the caption `.addplugin filename.js`. The source is syntax-checked before it is saved, and a failed plugin does not replace a working one.

```text
.delplugin filename.js
```

Use `.plugins` to list loaded plugins and their commands. Plugin filenames may contain only letters, numbers, `_`, and `-`, and must end in `.js`.

Plugins are JavaScript code and therefore should only be installed from trusted sources.
