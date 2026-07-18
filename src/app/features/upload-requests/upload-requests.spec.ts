import {
  ComponentFixture,
  TestBed
} from '@angular/core/testing';

import { provideRouter } from '@angular/router';

import { UploadRequests } from './upload-requests';

describe('UploadRequests', () => {

  let component: UploadRequests;
  let fixture: ComponentFixture<UploadRequests>;

  beforeEach(async () => {

    await TestBed.configureTestingModule({
      imports: [UploadRequests],
      providers: [provideRouter([])]
    }).compileComponents();

    fixture =
      TestBed.createComponent(UploadRequests);

    component = fixture.componentInstance;

    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

});