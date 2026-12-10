/**
 * Reader for TZif files (RFC 8536), the binary format zic writes.
 *
 * Only the version 2+ data block (64-bit times) and the footer are used;
 * the version 1 block is skipped. Leap second records are skipped too:
 * the data is compiled without leap seconds.
 */

const HEADER_SIZE = 44;

interface Header {
  version: number;
  isutcnt: number;
  isstdcnt: number;
  leapcnt: number;
  timecnt: number;
  typecnt: number;
  charcnt: number;
}

export interface Tzif {
  /** [UTC epoch seconds, type index] */
  transitions: [number, number][];
  /** [UT offset seconds, is DST, abbreviation] */
  types: [number, boolean, string][];
  /** POSIX TZ string; empty when absent */
  footer: string;
}

function readHeader(view: DataView, offset: number): Header {
  const magic = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));
  if (magic !== 'TZif') throw new Error('Not a TZif file');
  return {
    version: view.getUint8(offset + 4),
    isutcnt: view.getUint32(offset + 20),
    isstdcnt: view.getUint32(offset + 24),
    leapcnt: view.getUint32(offset + 28),
    timecnt: view.getUint32(offset + 32),
    typecnt: view.getUint32(offset + 36),
    charcnt: view.getUint32(offset + 40),
  };
}

function blockSize(header: Header, timeSize: number): number {
  return header.timecnt * timeSize
    + header.timecnt
    + header.typecnt * 6
    + header.charcnt
    + header.leapcnt * (timeSize + 4)
    + header.isstdcnt
    + header.isutcnt;
}

export function parseTzif(bytes: Uint8Array): Tzif {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const v1 = readHeader(view, 0);
  if (v1.version < 0x32) throw new Error('TZif version 2 or later required');

  let offset = HEADER_SIZE + blockSize(v1, 4);
  const header = readHeader(view, offset);
  offset += HEADER_SIZE;

  const times: number[] = [];
  for (let i = 0; i < header.timecnt; i++) {
    times.push(Number(view.getBigInt64(offset)));
    offset += 8;
  }
  const indices: number[] = [];
  for (let i = 0; i < header.timecnt; i++) {
    indices.push(view.getUint8(offset));
    offset += 1;
  }
  const rawTypes: { utoff: number; isdst: boolean; abbrIndex: number }[] = [];
  for (let i = 0; i < header.typecnt; i++) {
    rawTypes.push({
      utoff: view.getInt32(offset),
      isdst: view.getUint8(offset + 4) === 1,
      abbrIndex: view.getUint8(offset + 5),
    });
    offset += 6;
  }
  const chars = new Uint8Array(bytes.buffer, bytes.byteOffset + offset, header.charcnt);
  offset += header.charcnt + header.leapcnt * 12 + header.isstdcnt + header.isutcnt;

  const abbreviation = (index: number): string => {
    let end = index;
    while (end < chars.length && chars[end] !== 0) end++;
    return String.fromCharCode(...chars.subarray(index, end));
  };

  // Footer: "\n<POSIX TZ string>\n"
  let footer = '';
  if (bytes[offset] === 0x0a) {
    const end = bytes.indexOf(0x0a, offset + 1);
    footer = String.fromCharCode(...bytes.subarray(offset + 1, end));
  }

  return {
    transitions: times.map((time, i): [number, number] => [time, indices[i] ?? 0]),
    types: rawTypes.map((type): [number, boolean, string] => [type.utoff, type.isdst, abbreviation(type.abbrIndex)]),
    footer,
  };
}
