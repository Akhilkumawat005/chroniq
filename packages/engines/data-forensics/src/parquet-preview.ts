import { parquetMetadata, parquetReadObjects } from 'hyparquet';
import { parquetWriteBuffer } from 'hyparquet-writer';

export interface ParquetColumnProfile {
  readonly name: string;
  readonly nonNullCount: number;
  readonly nullCount: number;
  readonly sampleValues: readonly string[];
}

export interface ParquetPreviewResult {
  readonly numRows: number;
  readonly columns: readonly ParquetColumnProfile[];
  readonly rows: readonly Record<string, unknown>[];
}

/**
 * Instant <70 KB Hyparquet preview & column profiling without spinning up DuckDB-WASM.
 */
export async function previewParquetBuffer(
  buffer: ArrayBuffer,
  rowLimit = 100
): Promise<ParquetPreviewResult> {
  const metadata = parquetMetadata(buffer);
  const numRows = Number(metadata.num_rows ?? 0);
  const rows = (await parquetReadObjects({
    file: buffer,
    rowStart: 0,
    rowEnd: Math.min(numRows, rowLimit)
  })) as Record<string, unknown>[];

  const colNames = metadata.schema
    .filter((s) => s.num_children === undefined && s.name !== 'schema')
    .map((s) => s.name);

  const columns: ParquetColumnProfile[] = colNames.map((name) => {
    let nonNullCount = 0;
    let nullCount = 0;
    const samples: string[] = [];
    for (const row of rows) {
      const v = row[name];
      if (v === null || v === undefined) {
        nullCount += 1;
      } else {
        nonNullCount += 1;
        if (samples.length < 3) samples.push(String(v));
      }
    }
    return { name, nonNullCount, nullCount, sampleValues: samples };
  });

  return { numRows, columns, rows };
}

/**
 * Writes columnar row objects into an Apache Parquet ArrayBuffer via hyparquet-writer.
 */
export function writeRowsToParquetBuffer(
  rows: readonly Record<string, string | number | boolean | null>[]
): ArrayBuffer {
  if (rows.length === 0) {
    throw new Error('Cannot write empty row array to Parquet.');
  }
  const colNames = Object.keys(rows[0] ?? {});
  const columnData = colNames.map((name) => ({
    name,
    data: rows.map((r) => r[name] ?? null)
  }));
  return parquetWriteBuffer({ columnData });
}
