import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { InterviewService } from './interview.service';
import { environment } from '../../../environments/environment';

describe('InterviewService.downloadReportPdf', () => {
  it('GETs the PV pdf as a blob', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const svc = TestBed.inject(InterviewService);
    const http = TestBed.inject(HttpTestingController);

    let got: Blob | undefined;
    svc.downloadReportPdf(7, 70, 701).subscribe(b => (got = b));

    const req = http.expectOne(`${environment.hrApiUrl}/api/hr/candidates/7/interviews/70/reports/701/pdf`);
    expect(req.request.method).toBe('GET');
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['%PDF']));
    expect(got).toBeTruthy();
    http.verify();
  });
});
