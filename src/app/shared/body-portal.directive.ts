import { AfterViewInit, Directive, ElementRef, OnDestroy, inject } from '@angular/core';

/**
 * Moves its host to the end of `document.body` (and removes it on destroy).
 *
 * For a `daf-drawer` that has to live inside a page: the panel is `position: fixed`, and any
 * ancestor with a transform / filter / backdrop-filter (daf-page's animation, a glass card)
 * becomes its containing block — the backdrop then covers only that block and the panel
 * starts under its breadcrumb instead of covering the screen. Bindings keep working: Angular
 * tracks the nodes, not their place in the DOM.
 */
@Directive({ selector: '[rhBodyPortal]', standalone: true })
export class BodyPortalDirective implements AfterViewInit, OnDestroy {
  private readonly host = inject(ElementRef<HTMLElement>);

  ngAfterViewInit(): void {
    document.body.appendChild(this.host.nativeElement);
  }

  ngOnDestroy(): void {
    this.host.nativeElement.remove();
  }
}
