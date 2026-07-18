import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Dashboard } from './dashboard';

describe('Dashboard', () => {

  let component: Dashboard;
  let fixture: ComponentFixture<Dashboard>;

  beforeEach(async () => {

    localStorage.clear();

    await TestBed.configureTestingModule({
      imports: [Dashboard],
      providers: [
        provideRouter([])
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(Dashboard);
    component = fixture.componentInstance;

    fixture.detectChanges();
  });


  afterEach(() => {
    localStorage.clear();
  });


  it('should create the dashboard', () => {
    expect(component).toBeTruthy();
  });


  it('should start with zero dashboard data', () => {
    expect(component.totalUploads).toBe(0);
    expect(component.pendingRequests).toBe(0);
    expect(component.completedToday).toBe(0);
    expect(component.todaysPrints).toBe(0);
    expect(component.storageUsed).toBe(0);
  });


  it('should toggle the sidebar', () => {

    const initialState = component.sidebarOpen;

    component.toggleSidebar();

    expect(component.sidebarOpen).toBe(!initialState);
  });

});