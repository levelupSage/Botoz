import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { PaginationComponent, pageItems } from './pagination.component';

describe('scroll pagination', () => {
  it('appends the next group and retains earlier items when scrolling back', () => {
    const items = Array.from({ length: 25 }, (_, index) => index + 1);
    expect(pageItems(items, 0, 10)).toEqual(items.slice(0, 10));
    expect(pageItems(items, 1, 10)).toEqual(items.slice(0, 20));
    expect(pageItems(items, 2, 10)).toEqual(items);
    expect(pageItems(items, 5, 10)).toEqual(items);
  });

  it('advances only when the scroll sentinel is visible and more items remain', fakeAsync(() => {
    const original = window.IntersectionObserver;
    let callback: IntersectionObserverCallback | undefined;
    class ObserverStub {
      constructor(cb: IntersectionObserverCallback) { callback = cb; }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    window.IntersectionObserver = ObserverStub as unknown as typeof IntersectionObserver;
    try {
      TestBed.configureTestingModule({ imports: [PaginationComponent] });
      const fixture = TestBed.createComponent(PaginationComponent);
      fixture.componentRef.setInput('total', 25);
      fixture.detectChanges();
      const notify = (visible: boolean) => callback?.([{ isIntersecting: visible } as IntersectionObserverEntry], {} as IntersectionObserver);
      notify(false);
      expect(fixture.componentInstance.page()).toBe(0);
      notify(true);
      expect(fixture.componentInstance.rendering()).toBeTrue();
      tick(20);
      expect(fixture.componentInstance.page()).toBe(1);
      notify(true);
      notify(true);
      tick(20);
      expect(fixture.componentInstance.page()).toBe(2);
      expect(fixture.nativeElement.querySelector('button')).toBeNull();
      fixture.destroy();
    } finally {
      window.IntersectionObserver = original;
    }
  }));
});
