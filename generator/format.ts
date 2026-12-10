/**
 * Readable serialisation of the generated data, as JSON and as a PHP array
 * literal with the same layout: objects one key per line, except that small
 * flat values (an observance, a coordinate pair) stay on one line.
 */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const WIDTH = 240;

const isFlat = (value: Json): boolean =>
  Array.isArray(value)
    ? value.every(item => item === null || typeof item !== 'object')
    : value === null || typeof value !== 'object' || Object.values(value).every(isFlat);

interface Syntax {
  scalar(value: string | number | boolean | null): string;
  key(key: string): string;
  /** opening and closing brackets of a list and of a map */
  list: [string, string];
  map: [string, string];
  /** between a key and its value */
  pair: string;
}

const jsonSyntax: Syntax = {
  scalar: value => JSON.stringify(value),
  key: key => JSON.stringify(key),
  list: ['[', ']'],
  map: ['{', '}'],
  pair: ': ',
};

const phpString = (value: string): string => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

const phpSyntax: Syntax = {
  scalar: value => (typeof value === 'string' ? phpString(value) : value === null ? 'null' : String(value)),
  key: phpString,
  list: ['[', ']'],
  map: ['[', ']'],
  pair: ' => ',
};

function serialize(value: Json, syntax: Syntax, indent: string): string {
  if (value === null || typeof value !== 'object') return syntax.scalar(value);
  const isList = Array.isArray(value);
  const [open, close] = isList ? syntax.list : syntax.map;
  const items: [string | null, Json][] = isList ? value.map(item => [null, item]) : Object.entries(value);
  if (items.length === 0) return open + close;
  const render = (inner: string): string[] =>
    items.map(([key, item]) => (key === null ? '' : syntax.key(key) + syntax.pair) + serialize(item, syntax, inner));
  if (isFlat(value)) {
    const line = open + render(indent).join(', ') + close;
    if (indent.length + line.length <= WIDTH) return line;
  }
  const inner = indent + '  ';
  return `${open}\n${render(inner).map(item => inner + item).join(',\n')}\n${indent}${close}`;
}

export const toJson = (value: Json): string => serialize(value, jsonSyntax, '') + '\n';

export const toPhp = (value: Json, header: string): string =>
  `<?php\n\n// ${header}\n\nreturn ${serialize(value, phpSyntax, '')};\n`;
