import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, debounceTime, of, switchMap } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { StatusBadgeComponent } from '@khalilrebhiitec/daf360';

import { InternshipService } from '../../internships/internship.service';
import { InternProfileRow } from '../../internships/internship.model';
import { dossierLink, fullName, initialsOf, localeDate, localeOf } from '../../internships/internship-display';

/**
 * « Stagiaires en cours (n) » above the employee directory (design V1.1 §5, decision 17):
 * the interns whose internship is En cours, from `GET /api/hr/internships/active-profiles`
 * (any read code of the internships module) — never mixed into `/profiles/employees`, which
 * also feeds pickers. Search, department (label) and navbar countries apply; a failure just
 * hides the section. Click (or Enter) opens the intern dossier. No account, no employee file.
 */
@Component({
  selector: 'rh-profiles-interns-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StatusBadgeComponent, TranslatePipe],
  template: `
    @if (rows().length) {
      <section class="flex flex-col gap-3">
        <button type="button" class="flex items-center gap-2 self-start text-title-sm font-semibold text-on-surface"
          [attr.aria-expanded]="open()" (click)="open.set(!open())">
          <span class="material-symbols-outlined text-[20px] text-outline">{{ open() ? 'expand_less' : 'expand_more' }}</span>
          <span class="material-symbols-outlined text-[20px] text-primary">school</span>
          {{ 'PROFILES.INTERNS.TITLE' | translate:{ n: rows().length } }}
        </button>
        @if (open()) {
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            @for (r of rows(); track r.internshipId) {
              <div role="link" tabindex="0"
                class="flex cursor-pointer flex-col gap-3 rounded-xl border border-outline-variant/40 bg-surface p-4 transition-shadow
                       hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                [attr.aria-label]="('PROFILES.INTERNS.OPEN' | translate) + ' ' + name(r)"
                (click)="openDossier(r)" (keydown.enter)="openDossier(r)">
                <div class="flex items-center gap-3">
                  <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-body-md font-bold text-primary">
                    {{ initials(r) }}
                  </div>
                  <div class="flex min-w-0 flex-col">
                    <span class="truncate text-body-md font-semibold text-on-surface">{{ name(r) }}</span>
                    <span class="text-body-sm text-outline">{{ r.matricule }}</span>
                  </div>
                  <daf-badge class="ml-auto" [label]="'PROFILES.INTERNS.BADGE' | translate" [options]="{ variant: 'info', size: 'sm', icon: 'school' }" />
                </div>
                <div class="flex flex-col gap-1 text-body-sm text-on-surface-variant">
                  <span class="flex items-center gap-1"><span class="material-symbols-outlined text-[16px] text-outline">apartment</span>
                    {{ r.departmentLabel ?? '—' }}@if (severalPays() && r.paysLabel) { · {{ r.paysLabel }} }</span>
                  <span class="flex items-center gap-1"><span class="material-symbols-outlined text-[16px] text-outline">supervisor_account</span>
                    {{ 'PROFILES.INTERNS.SUPERVISOR' | translate:{ name: r.supervisorName ?? '—' } }}</span>
                  <span class="flex items-center gap-1"><span class="material-symbols-outlined text-[16px] text-outline">date_range</span>
                    {{ 'PROFILES.INTERNS.PERIOD' | translate:{ from: date(r.startDate), to: date(r.effectiveEndDate) } }}</span>
                </div>
              </div>
            }
          </div>
        }
      </section>
    }
  `,
})
export class ProfilesInternsSectionComponent {
  private svc = inject(InternshipService);
  private router = inject(Router);
  private translate = inject(TranslateService);

  readonly search = input('');
  /** Department labels (multi-select filter). One → sent to the API; several → filtered here. */
  readonly department = input<string[] | undefined>(undefined);
  readonly pays = input<string | undefined>(undefined);

  protected readonly open = signal(true);

  private readonly departments = computed(() => (this.department() ?? []).map(d => d.trim()).filter(Boolean));

  private readonly query = computed(() => {
    const deps = this.departments();
    return { search: this.search(), department: deps.length === 1 ? deps[0] : undefined, pays: this.pays() };
  });

  private readonly fetched = toSignal(
    toObservable(this.query).pipe(
      debounceTime(300),
      switchMap(q => this.svc.activeProfiles(q).pipe(catchError(() => of([] as InternProfileRow[]))))),
    { initialValue: [] as InternProfileRow[] });

  protected readonly rows = computed(() => {
    const deps = this.departments();
    if (deps.length < 2) return this.fetched();
    const wanted = new Set(deps.map(d => d.toLowerCase()));
    return this.fetched().filter(r => !!r.departmentLabel && wanted.has(r.departmentLabel.trim().toLowerCase()));
  });

  protected readonly severalPays = computed(() => new Set(this.rows().map(r => r.paysId)).size > 1);
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected name(r: InternProfileRow): string { return fullName(r.firstName, r.lastName); }
  protected initials(r: InternProfileRow): string { return initialsOf(this.name(r)); }
  protected date(iso: string | null): string { return localeDate(iso, this.locale()); }

  protected openDossier(r: InternProfileRow): void {
    void this.router.navigate(dossierLink(r.internId));
  }
}
