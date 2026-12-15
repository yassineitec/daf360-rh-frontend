import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import {
  DocumentSignatoriesAdminComponent, planSignatoryChanges,
} from '../document-signatories-admin.component';
import { AdminService } from '../admin.service';
import { ParameterSet } from '../models/admin.model';
import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';

function row(id: number, cle: string, valeur: string): ParameterSet {
  return { id, paysId: 179, cle, valeur, description: null, updatedAt: '2026-12-01T00:00:00Z' };
}

const ROWS: ParameterSet[] = [
  row(1, 'DG_NAME', 'Signataire TEST'),
  row(2, 'DG_CIN', '00000000'),
  row(3, 'GERANT_TITLE', 'Gérant'),
  row(4, 'SALAIRE_MIN', '500'),        // unrelated key: never touched
];

function setup(rows: ParameterSet[] = ROWS, canEdit = true) {
  const svc = {
    listParameters:  vi.fn(() => of(rows)),
    createParameter: vi.fn((dto: { cle: string }) => of(row(99, dto.cle, ''))),
    updateParameter: vi.fn((id: number) => of(row(id, '', ''))),
    deleteParameter: vi.fn(() => of(undefined)),
  };
  const notify = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    imports: [DocumentSignatoriesAdminComponent],
    providers: [
      provideTranslateService(),
      { provide: AdminService, useValue: svc },
      { provide: NotificationService, useValue: notify },
      { provide: UserStore, useValue: { hasPermission: (p: string) => canEdit && p === 'HR_ADMIN_ROLES' } },
    ],
  });
  const fixture = TestBed.createComponent(DocumentSignatoriesAdminComponent);
  fixture.componentRef.setInput('paysId', 179);
  fixture.detectChanges();
  return { fixture, cmp: fixture.componentInstance, svc, notify };
}

describe('planSignatoryChanges', () => {
  it('returns nothing when the form matches the rows', () => {
    expect(planSignatoryChanges(ROWS, { DG_NAME: 'Signataire TEST', DG_CIN: '00000000', GERANT_TITLE: 'Gérant' })).toEqual([]);
  });

  it('creates missing keys, patches changed ones, deletes cleared ones', () => {
    const plan = planSignatoryChanges(ROWS, {
      DG_NAME: 'Signataire TEST 2', DG_CIN: '  ', GERANT_TITLE: 'Gérant', DG_CIN_CITY: 'Tunis',
    });
    expect(plan).toEqual([
      { kind: 'patch',  id: 1, cle: 'DG_NAME', valeur: 'Signataire TEST 2' },
      { kind: 'delete', id: 2, cle: 'DG_CIN' },
      { kind: 'create', cle: 'DG_CIN_CITY', valeur: 'Tunis' },
    ]);
  });

  it('ignores whitespace-only edits of an existing value', () => {
    expect(planSignatoryChanges(ROWS, { DG_NAME: ' Signataire TEST ', DG_CIN: '00000000', GERANT_TITLE: 'Gérant' })).toEqual([]);
  });
});

describe('DocumentSignatoriesAdminComponent', () => {
  it('loads the values of the selected pays', () => {
    const { cmp, svc, fixture } = setup();
    expect(svc.listParameters).toHaveBeenCalledWith(179);
    expect(cmp.values()['DG_NAME']).toBe('Signataire TEST');
    expect(cmp.values()['DG_CIN']).toBe('00000000');
    expect(cmp.values()['GERANT_NAME']).toBe('');
    expect(cmp.dirty()).toBe(false);
    const fields = (fixture.nativeElement as HTMLElement).querySelectorAll('daf-form-field');
    expect(fields.length).toBe(11);
  });

  it('saves only the changed keys — create vs patch — then reloads', () => {
    const { cmp, svc, notify } = setup();
    cmp.setValue('DG_NAME', 'Signataire TEST 2');
    cmp.setValue('DG_TITLE', 'Fonction TEST');
    expect(cmp.dirty()).toBe(true);

    cmp.save();

    expect(svc.updateParameter).toHaveBeenCalledTimes(1);
    expect(svc.updateParameter).toHaveBeenCalledWith(1, { paysId: 179, cle: 'DG_NAME', valeur: 'Signataire TEST 2' });
    expect(svc.createParameter).toHaveBeenCalledTimes(1);
    expect(svc.createParameter.mock.calls[0][0]).toMatchObject({ paysId: 179, cle: 'DG_TITLE', valeur: 'Fonction TEST' });
    expect(svc.deleteParameter).not.toHaveBeenCalled();
    expect(svc.listParameters).toHaveBeenCalledTimes(2);
    expect(notify.success).toHaveBeenCalled();
  });

  it('deletes the row when a value is cleared (valeur is @NotBlank server-side)', () => {
    const { cmp, svc } = setup();
    cmp.setValue('DG_CIN', '');
    cmp.save();
    expect(svc.deleteParameter).toHaveBeenCalledWith(2);
    expect(svc.updateParameter).not.toHaveBeenCalled();
    expect(svc.createParameter).not.toHaveBeenCalled();
  });

  it('Annuler restores the loaded values', () => {
    const { cmp } = setup();
    cmp.setValue('DG_NAME', 'Autre');
    cmp.reset();
    expect(cmp.values()['DG_NAME']).toBe('Signataire TEST');
    expect(cmp.dirty()).toBe(false);
  });

  it('previews the gérant line with the attestation signatory as fallback', () => {
    const { cmp } = setup();
    const p = cmp.preview('gerant');
    expect(p['name']).toBe('Signataire TEST');
    expect(p['cin']).toBe('00000000');
    expect(p['city']).toBe('________');
    expect(p['title']).toBe('Gérant');
  });

  it('does not save without HR_ADMIN_ROLES', () => {
    const { cmp, svc } = setup(ROWS, false);
    cmp.setValue('DG_NAME', 'Autre');
    cmp.save();
    expect(svc.updateParameter).not.toHaveBeenCalled();
  });
});
