import { pendingDocErrors } from './pending-documents';

describe('pendingDocErrors', () => {
  const KB = 1024;

  it('accepts a typed pdf of 1 Ko', () => {
    expect(pendingDocErrors([{ name: 'cv.pdf', size: KB, typeId: 3 }])).toEqual([]);
  });

  it('requires a type per file', () => {
    expect(pendingDocErrors([{ name: 'cv.pdf', size: KB, typeId: null }]))
      .toEqual([{ key: 'INTERNSHIPS.NEW.DOC_TYPE_REQUIRED', params: { file: 'cv.pdf' } }]);
  });

  it('refuses an unaccepted extension', () => {
    expect(pendingDocErrors([{ name: 'setup.exe', size: KB, typeId: 3 }]))
      .toEqual([{ key: 'INTERNSHIPS.NEW.DOC_FORMAT', params: { file: 'setup.exe' } }]);
  });

  it('refuses a file over 10 Mo', () => {
    expect(pendingDocErrors([{ name: 'scan.png', size: 11 * KB * KB, typeId: 3 }]))
      .toEqual([{ key: 'INTERNSHIPS.NEW.DOC_TOO_BIG', params: { file: 'scan.png' } }]);
  });

  it('reports one error per faulty row, each with its file name', () => {
    const errors = pendingDocErrors([
      { name: 'a.pdf', size: KB, typeId: null },
      { name: 'ok.docx', size: KB, typeId: 2 },
      { name: 'b.zip', size: KB, typeId: 2 },
    ]);
    expect(errors.map(e => [e.key, e.params?.['file']])).toEqual([
      ['INTERNSHIPS.NEW.DOC_TYPE_REQUIRED', 'a.pdf'],
      ['INTERNSHIPS.NEW.DOC_FORMAT', 'b.zip'],
    ]);
  });
});
