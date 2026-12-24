/** What DynamoDB says about one import (describe-import's ImportTableDescription, the fields used). */
export interface ImportRecord {
  readonly TableId?: string;
  readonly ImportStatus?: string;
  readonly ErrorCount?: number;
  readonly ProcessedItemCount?: number;
  readonly ImportedItemCount?: number;
}

/**
 * What's wrong with the import that made the live table; empty if nothing is. DynamoDB keeps import records for 90 days
 * and lists them by table name, so a rebuilt table's list still holds the deleted tables' imports. Only the table ID
 * tells them apart.
 */
export function importProblems(tableId: string, imports: readonly ImportRecord[], itemCount: number): string[] {
  const own = imports.filter((record) => record.TableId === tableId);
  if (own.length !== 1) return [`expected one import for the live table, found ${own.length}`];
  const [record] = own;
  const problems: string[] = [];
  if (record.ImportStatus !== 'COMPLETED') problems.push(`the import is ${record.ImportStatus}`);
  if ((record.ErrorCount ?? 0) !== 0) problems.push(`${record.ErrorCount} items failed (see the import's CloudWatch log group)`);
  if (record.ProcessedItemCount !== itemCount) problems.push(`${record.ProcessedItemCount} items read, the file has ${itemCount}`);
  if (record.ImportedItemCount !== itemCount) problems.push(`${record.ImportedItemCount} items imported, the file has ${itemCount}`);
  return problems;
}
