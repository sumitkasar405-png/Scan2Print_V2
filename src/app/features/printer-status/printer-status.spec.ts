import {
  ComponentFixture,
  TestBed
} from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PrinterStatus } from './printer-status';

describe('PrinterStatus', () => {

  let component: PrinterStatus;
  let fixture: ComponentFixture<PrinterStatus>;

  beforeEach(async () => {

    await TestBed.configureTestingModule({
      imports: [PrinterStatus],
      providers: [provideRouter([])]
    }).compileComponents();

    fixture =
      TestBed.createComponent(PrinterStatus);

    component =
      fixture.componentInstance;

    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

});
