import { Component, OnInit, computed, signal, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import { UserStore } from '../../core/user.store';
import { PROFILE_ACCESS } from '../profiles/profile-access';

/** Steps of the page guide, started from « Aide & guides »; `target` = a `data-guide` anchor. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'celebration', titleKey: 'ONB_SUCCESS_GUIDE.WELCOME.TITLE', textKey: 'ONB_SUCCESS_GUIDE.WELCOME.TEXT' },
  { icon: 'arrow_forward', titleKey: 'ONB_SUCCESS_GUIDE.CARD.TITLE', textKey: 'ONB_SUCCESS_GUIDE.CARD.TEXT', target: 'card' },
  { icon: 'help', titleKey: 'ONB_SUCCESS_GUIDE.END.TITLE', textKey: 'ONB_SUCCESS_GUIDE.END.TEXT' },
];

@Component({
  selector: 'app-onboarding-success',
  standalone: true,
  imports: [TranslatePipe, PageGuideComponent],
  templateUrl: './onboarding-success.component.html',
  styleUrls: ['./onboarding-success.component.scss'],
})
export class OnboardingSuccessComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly userStore = inject(UserStore);

  /**
   * Review RH-016: « Voir le profil » leads to /rh/profiles/:id, guarded by PROFILE_ACCESS.DETAIL —
   * HR_ONBOARDING alone is not in it, so the button only shows to a holder of one of those codes.
   */
  readonly canOpenProfile = computed(() =>
    PROFILE_ACCESS.DETAIL.some(p => this.userStore.hasPermission(p)));

  profileId  = signal(0);
  userId     = signal(0);
  ms365Email = signal('');
  fullName   = signal('');
  employeeId = signal('');
  contractId     = signal(0);
  contractStatus = signal('');
  /** Start date of a contract that starts later (« Recrutement » until then); '' otherwise. */
  contractStart  = signal('');
  /** SAVED | TO_CONFIRM | FAILED — the agreed salary in payroll; '' when none was agreed. */
  salaryStatus   = signal('');
  /** The contract waits for its signed file: it will not start on its date. */
  awaitingSignature = signal(false);

  ngOnInit(): void {
    const params = this.route.snapshot.queryParams;
    this.profileId.set(+(params['profileId'] ?? 0));
    this.userId.set(+(params['userId'] ?? 0));
    this.ms365Email.set(params['ms365Email'] ?? '');
    this.fullName.set(params['fullName'] ?? '');
    this.employeeId.set(String(this.userId()));
    this.contractId.set(+(params['contractId'] ?? 0));
    this.contractStatus.set(params['contractStatus'] ?? '');
    this.awaitingSignature.set(params['awaitingSignature'] === '1');
    const salary: string = params['salaryStatus'] ?? '';
    if (['SAVED', 'TO_CONFIRM', 'FAILED'].includes(salary)) this.salaryStatus.set(salary);
    const start: string = params['contractStart'] ?? '';
    if (start > new Date().toLocaleDateString('sv-SE')) this.contractStart.set(start.split('-').reverse().join('/'));
  }

  goToProfile(): void {
    // Navigate to the newly-created employee's profile detail, not the full list.
    const id = this.profileId();
    // Without a contract, straight to the Contrats tab, where RH creates it.
    this.router.navigate(id ? ['/rh/profiles', id] : ['/rh/profiles'],
      id && !this.contractId() ? { queryParams: { tab: 'historique' } } : {});
  }

  goToList(): void {
    this.router.navigate(['/rh/onboarding']);
  }
}
