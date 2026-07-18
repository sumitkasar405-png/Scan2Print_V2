import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { CompletedQueue } from './completed-queue';

describe('CompletedQueue', () => {

  let component: CompletedQueue;
  let fixture: ComponentFixture<CompletedQueue>;

  beforeEach(async () => {

    await TestBed.configureTestingModule({
      imports: [CompletedQueue],
      providers: [provideRouter([])]
    }).compileComponents();

    fixture = TestBed.createComponent(CompletedQueue);
    component = fixture.componentInstance;
    fixture.detectChanges();

  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

});