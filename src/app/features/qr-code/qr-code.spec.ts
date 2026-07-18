import {
  ComponentFixture,
  TestBed
} from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { QrCode } from './qr-code';

describe('QrCode', () => {

  let component: QrCode;
  let fixture: ComponentFixture<QrCode>;

  beforeEach(async () => {

    await TestBed.configureTestingModule({
      imports: [QrCode],
      providers: [provideRouter([])]
    }).compileComponents();

    fixture =
      TestBed.createComponent(QrCode);

    component =
      fixture.componentInstance;

    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

});
