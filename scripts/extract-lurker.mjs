import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
const root = new URL('../', import.meta.url);
const files = ['services/dccReceiver', 'services/dcc', 'services/dccPaths', 'utils/ipGuard', 'utils/capUtf8', 'utils/diskSpace'];
for (const name of files) {
  const source = fs.readFileSync(new URL(`research/lurker/server/${name}.ts`, root), 'utf8');
  const dest = new URL(`src/vendor/lurker/${name}.js`, root);
  fs.mkdirSync(path.dirname(dest.pathname.replace(/^\/(\w:)/, '$1')), {recursive:true});
  fs.writeFileSync(dest, '// Copyright (c) 2026 Brad Root\n// SPDX-License-Identifier: MPL-2.0\n' + stripTypeScriptTypes(source, {mode:'transform'}));
}
fs.mkdirSync(new URL('licenses/',root), {recursive:true});
fs.copyFileSync(new URL('research/lurker/LICENSE',root), new URL('LICENSE',root));
fs.copyFileSync(new URL('research/lurker/LICENSE',root), new URL('licenses/Lurker-MPL-2.0.txt',root));
