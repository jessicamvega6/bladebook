import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { importProblems } from '../seed/import-problems.ts';

const good = { TableId: 'live', ImportStatus: 'COMPLETED', ErrorCount: 0, ProcessedItemCount: 10, ImportedItemCount: 10 };
const deleted = { ...good, TableId: 'deleted', ProcessedItemCount: 12, ImportedItemCount: 12 };

describe('importProblems', () => {
  it('finds nothing wrong with a complete import', () => {
    assert.deepEqual(importProblems('live', [good], 10), []);
  });
  it('ignores the import of a deleted table with the same name', () => {
    assert.deepEqual(importProblems('live', [good, deleted], 10), []);
    assert.deepEqual(importProblems('live', [deleted, good], 10), []);
  });
  it('refuses when only a deleted table was imported, even with the right count', () => {
    assert.match(importProblems('live', [{ ...good, TableId: 'deleted' }], 10).join(), /found 0/);
  });
  it('refuses two imports for the live table', () => {
    assert.match(importProblems('live', [good, good], 10).join(), /found 2/);
  });
  it('reports an unfinished import, failed items and each wrong count', () => {
    assert.match(importProblems('live', [{ ...good, ImportStatus: 'FAILED' }], 10).join(), /import is FAILED/);
    assert.match(importProblems('live', [{ ...good, ErrorCount: 1 }], 10).join(), /1 items failed/);
    assert.match(importProblems('live', [{ ...good, ProcessedItemCount: 9 }], 10).join(), /9 items read/);
    assert.match(importProblems('live', [{ ...good, ImportedItemCount: 9 }], 10).join(), /9 items imported/);
  });
});
