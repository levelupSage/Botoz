import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { DataService } from '../data/data.service';
import { PictureOrderRequest } from '../models';
import { AdminPhotoOrderService } from './admin-photo-order.service';

describe('AdminPhotoOrderService request cache', () => {
  let service: AdminPhotoOrderService;
  let data: jasmine.SpyObj<DataService>;

  beforeEach(() => {
    data = jasmine.createSpyObj<DataService>('DataService', [
      'getPictureOrders', 'getPictureOrderCounts', 'reviewPictureOrder', 'assignPictureOrder',
      'createPictureOrder',
    ]);
    TestBed.configureTestingModule({ providers: [AdminPhotoOrderService, { provide: DataService, useValue: data }] });
    service = TestBed.inject(AdminPhotoOrderService);
  });

  it('reuses a recent list response instead of requesting it twice', () => {
    data.getPictureOrders.and.returnValue(of([]));

    service.list('INCOMING').subscribe();
    service.list('INCOMING').subscribe();

    expect(data.getPictureOrders).toHaveBeenCalledTimes(1);
  });

  it('reuses a recent counts response instead of requesting it twice', () => {
    data.getPictureOrderCounts.and.returnValue(of({ incoming: 1, pending: 2, processed: 3 }));

    service.counts().subscribe();
    service.counts().subscribe();

    expect(data.getPictureOrderCounts).toHaveBeenCalledTimes(1);
  });

  it('shares one in-flight list request between callers', () => {
    const response = new Subject<PictureOrderRequest[]>();
    data.getPictureOrders.and.returnValue(response);

    service.list('INCOMING').subscribe();
    service.list('INCOMING').subscribe();

    expect(data.getPictureOrders).toHaveBeenCalledTimes(1);
    response.next([]);
    response.complete();
  });

  it('clears cached requests after a review changes picture-order data', () => {
    data.getPictureOrders.and.returnValue(of([]));
    const reviewed: PictureOrderRequest = {
      id: 1, customerId: 1, customerName: 'Customer', customerCode: 'C001',
      status: 'PENDING', createdAt: '2026-01-01T00:00:00.000Z', photos: [],
    };
    data.reviewPictureOrder.and.returnValue(of(reviewed));

    service.list('INCOMING').subscribe();
    service.review(1, []).subscribe();
    service.list('INCOMING').subscribe();

    expect(data.getPictureOrders).toHaveBeenCalledTimes(2);
  });
});
