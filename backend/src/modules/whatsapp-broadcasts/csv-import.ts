/** Parser CSV mínimo (vírgula ou ponto-e-vírgula, campos entre aspas suportados). */

export type ParsedCsv = { headers: string[]; rows: string[][] };

function splitLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      continue;
    }
    if (char === delimiter) {
      fields.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  fields.push(current.trim());
  return fields;
}

export function parseCsv(content: string): ParsedCsv {
  const normalized = content.replace(/^﻿/, '').replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n').filter((l) => l.trim().length > 0);
  if (!lines.length) return { headers: [], rows: [] };

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const headers = splitLine(lines[0], delimiter);
  const rows = lines.slice(1).map((line) => splitLine(line, delimiter));
  return { headers, rows };
}
