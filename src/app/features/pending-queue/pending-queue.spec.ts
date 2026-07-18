import {
  ComponentFixture,
  TestBed
} from '@angular/core/testing';

import {
  provideRouter
} from '@angular/router';

import {
  PendingQueue
} from './pending-queue';

describe('PendingQueue', () => {

  let component: PendingQueue;

  let fixture:
    ComponentFixture<PendingQueue>;

  beforeEach(async () => {

    await TestBed
      .configureTestingModule({

        imports: [
          PendingQueue
        ],

        providers: [
          provideRouter([])
        ]

      })
      .compileComponents();

    fixture =
      TestBed.createComponent(
        PendingQueue
      );

    component =
      fixture.componentInstance;

    fixture.detectChanges();

  });

  it('should create', () => {

    expect(component)
      .toBeTruthy();

  });

});