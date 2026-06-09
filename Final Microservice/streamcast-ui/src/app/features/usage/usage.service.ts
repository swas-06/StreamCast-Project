import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ScheduleApiResponse } from '../../core/models/schedule';
import { CreateUsage, UsageBreakdown, UsageDetails, UsageSummary } from '../../core/models/usage';

@Injectable({ providedIn: 'root' })
export class UsageService {
  private http = inject(HttpClient);
  private base = `${environment.apiBase}/api/usage`;

  summary(start: string, end: string): Observable<UsageSummary> {
    const params = new HttpParams().set('start', start).set('end', end);
    return this.http.get<ScheduleApiResponse<UsageSummary>>(`${this.base}/summary`, { params })
      .pipe(map(r => r.data));
  }
  details(start: string, end: string): Observable<UsageDetails[]> {
    const params = new HttpParams().set('start', start).set('end', end);
    return this.http.get<ScheduleApiResponse<UsageDetails[]>>(`${this.base}/details`, { params })
      .pipe(map(r => r.data));
  }
  breakdown(start: string, end: string, groupBy: string): Observable<UsageBreakdown[]> {
    const params = new HttpParams().set('start', start).set('end', end).set('groupBy', groupBy);
    return this.http.get<ScheduleApiResponse<UsageBreakdown[]>>(`${this.base}/breakdown`, { params })
      .pipe(map(r => r.data));
  }

  byTitle(titleId: number): Observable<UsageDetails[]> {
    return this.http.get<ScheduleApiResponse<UsageDetails[]>>(`${this.base}/title/${titleId}`)
      .pipe(map(r => r.data));
  }

  create(u: CreateUsage): Observable<UsageDetails> {
    return this.http.post<ScheduleApiResponse<UsageDetails>>(`${this.base}`, u)
      .pipe(map(r => r.data));
  }

  update(id: number, u: CreateUsage): Observable<UsageDetails> {
    return this.http.put<ScheduleApiResponse<UsageDetails>>(`${this.base}/${id}`, u)
      .pipe(map(r => r.data));
  }

  delete(id: number): Observable<void> {
    return this.http.delete<ScheduleApiResponse<void>>(`${this.base}/${id}`)
      .pipe(map(() => void 0));
  }
}
