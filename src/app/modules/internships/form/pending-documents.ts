import { acceptedDocument, DOCUMENT_MAX_BYTES, FormError } from '../internship-display';

/** A file picked in the creation form, uploaded AFTER the dossier is created (design V1.1 §2). */
export interface PendingDocument { key: number; file: File; typeId: number | null; }

/**
 * Checks before the creation (same rules as the server): a type per file, accepted extension,
 * 10 Mo at most. The file name travels as `params.file` (not `field`: `translateErrors` would
 * look it up under `INTERNSHIPS.FORM`).
 */
export function pendingDocErrors(rows: { name: string; size: number; typeId: number | null }[]): FormError[] {
  const errors: FormError[] = [];
  rows.forEach(r => {
    if (!r.typeId) errors.push({ key: 'INTERNSHIPS.NEW.DOC_TYPE_REQUIRED', params: { file: r.name } });
    if (!acceptedDocument(r.name)) errors.push({ key: 'INTERNSHIPS.NEW.DOC_FORMAT', params: { file: r.name } });
    if (r.size > DOCUMENT_MAX_BYTES) errors.push({ key: 'INTERNSHIPS.NEW.DOC_TOO_BIG', params: { file: r.name } });
  });
  return errors;
}
