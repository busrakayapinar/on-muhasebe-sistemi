import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import tr from '../../messages/tr.json';

function flatten(value: object, prefix = ''): [key: string, text: string][] {
  return Object.entries(value).flatMap(([key, item]) =>
    typeof item === 'string' ? [[`${prefix}${key}`, item]] : flatten(item, `${prefix}${key}.`),
  );
}

describe('sözlükler', () => {
  it('Türkçe ve İngilizce aynı anahtarları taşır', () => {
    const keys = (messages: object) =>
      flatten(messages)
        .map(([key]) => key)
        .sort();
    expect(keys(en)).toEqual(keys(tr));
  });

  it('boş metin içermez', () => {
    expect([...flatten(tr), ...flatten(en)].filter(([, text]) => !text.trim())).toEqual([]);
  });
});
