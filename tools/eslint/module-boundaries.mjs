import path from 'node:path';

const MODULES_DIR = '/src/modules/';

/** Dosyanın ait olduğu API modülünü ve modül içindeki yolunu döner. */
function locate(file) {
  const normalized = file.replaceAll('\\', '/');
  const start = normalized.lastIndexOf(MODULES_DIR);
  if (start === -1) return null;
  const [name, ...rest] = normalized.slice(start + MODULES_DIR.length).split('/');
  return { name, inner: rest.join('/').replace(/\.(ts|js)$/, '') };
}

/** ADR-001: bir modülün iç dosyalarına dışarıdan erişilemez; yalnızca index.ts dışa açıktır. */
export const moduleBoundaries = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      internal:
        '"{{name}}" modülünün iç dosyası içe aktarılamaz; yalnızca index.ts üzerinden erişin (ADR-001).',
    },
  },
  create(context) {
    function check(source) {
      if (typeof source?.value !== 'string' || !source.value.startsWith('.')) return;
      const target = locate(path.resolve(path.dirname(context.filename), source.value));
      if (!target || target.inner === '' || target.inner === 'index') return;
      if (locate(context.filename)?.name === target.name) return;
      context.report({ node: source, messageId: 'internal', data: { name: target.name } });
    }
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
    };
  },
};
